//! t1code-nsh-server: the local environment server the NSH app supervises.
//! It serves readiness, health and the typed /ws RPC, writes its port and
//! token to <data-dir>/run/server-runtime.json, and ends itself when the
//! client stops heartbeating or asks it to shut down.

use std::sync::Arc;
use std::time::Duration;

use t1code_nsh_server::{
    acquire_owner_lock, app, current_ppid, hostname, launcher_lost, new_token, parse_args,
    remove_runtime_file, write_runtime_file, AppState, RuntimeInfo, ServerConfig, IDLE_TIMEOUT,
    LAUNCHER_POLL_INTERVAL, LAUNCHER_SHUTDOWN_GRACE, PROTOCOL_VERSION,
    SERVER_EXIT_CODE_STATE_DIR_OWNED,
};

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (data_dir, port, parent_pid) = match parse_args(&args) {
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
    // Ownership lock (source: serverOwnership): a second server on this
    // data dir must not overwrite the runtime file or take the port.
    let _owner_lock = match acquire_owner_lock(&config) {
        Ok(lock) => lock,
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            eprintln!(
                "t1code-nsh-server: a server already owns {}; stop it, or run with a separate --data-dir",
                config.data_dir.display()
            );
            std::process::exit(SERVER_EXIT_CODE_STATE_DIR_OWNED);
        }
        Err(error) => {
            eprintln!("t1code-nsh-server: cannot lock the data dir: {error}");
            std::process::exit(1);
        }
    };
    // Upgrade cleanup: the pre-alignment runtime/lock filenames.
    let _ = std::fs::remove_file(config.data_dir.join("run").join("server.json"));
    let _ = std::fs::remove_file(config.data_dir.join("run").join("server.lock"));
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
    let owner_raw = new_token();
    let owner_id = if owner_raw.len() >= 32 {
        format!(
            "{}-{}-{}-{}-{}",
            &owner_raw[..8],
            &owner_raw[8..12],
            &owner_raw[12..16],
            &owner_raw[16..20],
            &owner_raw[20..32]
        )
    } else {
        owner_raw
    };
    let runtime = RuntimeInfo {
        schema_version: 1,
        pid: std::process::id(),
        owner_id,
        host: hostname(),
        port: bound,
        token,
        version: config.version.clone(),
        protocol: PROTOCOL_VERSION,
        started_at_ms: state.started_at_ms,
        started_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        origin: format!("http://127.0.0.1:{bound}"),
    };
    if let Err(error) = write_runtime_file(&config, &runtime) {
        eprintln!("t1code-nsh-server: cannot write the runtime file: {error}");
        std::process::exit(1);
    }
    println!(
        "t1code-nsh-server {} listening on 127.0.0.1:{} (pid {})",
        config.version, bound, runtime.pid
    );

    // The client heartbeats /api/health; without it the server ends, so a
    // killed app leaves no orphan.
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

    // Launcher watch (source: launcherWatch): capture the launcher pid at
    // startup (the passed --parent-pid, else our own parent) and end when
    // it changes, with the source's 5s grace before a forced exit.
    let launcher_pid = match parent_pid {
        Some(pid) if pid > 1 => pid,
        _ => current_ppid(),
    };
    let lock_path = _owner_lock.path().clone();
    let lock_identity = _owner_lock.identity();
    let launcher_watch = state.clone();
    let launcher = tokio::spawn(async move {
        loop {
            tokio::time::sleep(LAUNCHER_POLL_INTERVAL).await;
            let mut lost: Option<&str> = None;
            if launcher_lost(launcher_pid, current_ppid()) {
                lost = Some("launcher");
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                let intact = std::fs::metadata(&lock_path)
                    .map(|meta| (meta.dev(), meta.ino()) == lock_identity)
                    .unwrap_or(false);
                if !intact && lost.is_none() {
                    lost = Some("ownership lock");
                }
            }
            if let Some(what) = lost {
                eprintln!("t1code-nsh-server: {what} is gone; shutting down");
                launcher_watch.shutdown.notify_one();
                tokio::spawn(async move {
                    tokio::time::sleep(LAUNCHER_SHUTDOWN_GRACE).await;
                    std::process::exit(1);
                });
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
    launcher.abort();
    remove_runtime_file(&config);
}
