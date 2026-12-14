//! t1code-nsh-server: the local environment server the NSH app supervises.
//! Slice 1 serves readiness, health and the authenticated RPC envelope, writes
//! its port and token to <data-dir>/run/server.json, and ends itself when the
//! client stops heartbeating or asks it to shut down.

use std::sync::Arc;
use std::time::Duration;

use t1code_nsh_server::{
    app, new_token, parse_args, remove_runtime_file, write_runtime_file, AppState, RuntimeInfo,
    ServerConfig, IDLE_TIMEOUT, PROTOCOL_VERSION,
};

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (data_dir, port, _parent_pid) = match parse_args(&args) {
        Ok(values) => values,
        Err(error) => {
            eprintln!("t1code-nsh-server: {error}");
            std::process::exit(2);
        }
    };
    if !data_dir.is_dir() {
        eprintln!(
            "t1code-nsh-server: data dir does not exist: {}",
            data_dir.display()
        );
        std::process::exit(2);
    }

    let config = ServerConfig::new(data_dir, port);
    let token = new_token();
    let state = AppState::new(config.clone(), token.clone());

    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("t1code-nsh-server: cannot bind 127.0.0.1:{port}: {error}");
            std::process::exit(1);
        }
    };
    let bound = listener
        .local_addr()
        .map(|address| address.port())
        .unwrap_or(port);
    let runtime = RuntimeInfo {
        pid: std::process::id(),
        port: bound,
        token,
        version: config.version.clone(),
        protocol: PROTOCOL_VERSION,
        started_at_ms: state.started_at_ms,
    };
    if let Err(error) = write_runtime_file(&config, &runtime) {
        eprintln!("t1code-nsh-server: cannot write the runtime file: {error}");
        std::process::exit(1);
    }
    println!(
        "t1code-nsh-server {} listening on 127.0.0.1:{} (pid {})",
        config.version, bound, runtime.pid
    );

    // The client heartbeats health/rpc; without it the server ends, so a
    // killed app leaves no orphan (the desktop's launcherWatch in the source).
    let watchdog = state.clone();
    let idle = tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(2)).await;
            if watchdog.idle_for() > IDLE_TIMEOUT {
                watchdog.shutdown.notify_one();
                return;
            }
        }
    });

    let shutdown = {
        let state = Arc::clone(&state);
        async move {
            #[cfg(unix)]
            {
                use tokio::signal::unix::{signal, SignalKind};
                let mut terminate = signal(SignalKind::terminate()).ok();
                match terminate.as_mut() {
                    Some(signal) => {
                        tokio::select! {
                            _ = state.shutdown.notified() => {}
                            _ = signal.recv() => {}
                        }
                    }
                    None => state.shutdown.notified().await,
                }
            }
            #[cfg(not(unix))]
            {
                state.shutdown.notified().await;
            }
        }
    };

    let served = axum::serve(listener, app(state)).with_graceful_shutdown(shutdown);
    if let Err(error) = served.await {
        eprintln!("t1code-nsh-server: serve failed: {error}");
    }
    idle.abort();
    remove_runtime_file(&config);
}
