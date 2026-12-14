//! Provider processes owned by the environment server. The source's provider
//! drivers (apps/server/src/provider) spawn and supervise the agent CLIs the
//! same way; the app keeps talking HTTP/JSON-RPC to them.

use std::collections::HashMap;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// How many output lines a provider keeps for diagnostics.
pub const MAX_OUTPUT_LINES: usize = 80;

/// Pure: the loopback port a listening line announces.
pub fn parse_listen_port(line: &str) -> Option<u16> {
    if !line.to_ascii_lowercase().contains("listening") {
        return None;
    }
    let at = line.find("127.0.0.1:")? + "127.0.0.1:".len();
    let digits: String = line[at..]
        .chars()
        .take_while(|character| character.is_ascii_digit())
        .collect();
    digits.parse::<u16>().ok().filter(|port| *port > 0)
}

pub struct ProviderSession {
    pub key: String,
    pub pid: u32,
    pub port: AtomicU32,
    child: Mutex<Child>,
    output: Mutex<VecDeque<String>>,
    exited: AtomicBool,
}

impl ProviderSession {
    pub fn exited(&self) -> bool {
        self.exited.load(Ordering::Relaxed)
    }

    pub fn port(&self) -> Option<u16> {
        let port = self.port.load(Ordering::Relaxed);
        if port == 0 {
            None
        } else {
            Some(port as u16)
        }
    }

    pub fn output(&self) -> Vec<String> {
        self.output
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .iter()
            .cloned()
            .collect()
    }

    fn push_line(&self, line: &str) {
        let mut output = self
            .output
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        output.push_back(line.to_string());
        while output.len() > MAX_OUTPUT_LINES {
            output.pop_front();
        }
    }

    pub fn stop(&self) {
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.exited.store(true, Ordering::Relaxed);
    }
}

pub struct ProviderRegistry {
    sessions: Mutex<HashMap<String, Arc<ProviderSession>>>,
}

impl Default for ProviderRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl ProviderRegistry {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
        }
    }

    pub fn get(&self, key: &str) -> Option<Arc<ProviderSession>> {
        self.sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .get(key)
            .cloned()
    }

    /// Stops a session and starts the command again (a restart).
    pub fn start(
        &self,
        key: &str,
        argv: Vec<String>,
        cwd: Option<PathBuf>,
        env: Vec<(String, String)>,
        readiness: Duration,
    ) -> Result<Arc<ProviderSession>, String> {
        if argv.is_empty() {
            return Err("an empty command".to_string());
        }
        if let Some(existing) = self.get(key) {
            existing.stop();
        }
        let mut command = Command::new(&argv[0]);
        command
            .args(&argv[1..])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(dir) = cwd.as_ref() {
            command.current_dir(dir);
        }
        for (name, value) in env {
            command.env(name, value);
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("cannot start {}: {error}", argv[0]))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let session = Arc::new(ProviderSession {
            key: key.to_string(),
            pid: child.id(),
            port: AtomicU32::new(0),
            child: Mutex::new(child),
            output: Mutex::new(VecDeque::new()),
            exited: AtomicBool::new(false),
        });

        let pump = |stream: Option<Box<dyn std::io::Read + Send>>,
                    session: Arc<ProviderSession>| {
            if let Some(stream) = stream {
                std::thread::Builder::new()
                    .name("provider-output".to_string())
                    .spawn(move || {
                        let reader = BufReader::new(stream);
                        for line in reader.lines().map_while(Result::ok) {
                            session.push_line(&line);
                            if let Some(port) = parse_listen_port(&line) {
                                session
                                    .port
                                    .compare_exchange(
                                        0,
                                        port as u32,
                                        Ordering::Relaxed,
                                        Ordering::Relaxed,
                                    )
                                    .ok();
                            }
                        }
                    })
                    .ok();
            }
        };
        pump(
            stdout.map(|stream| Box::new(stream) as Box<dyn std::io::Read + Send>),
            Arc::clone(&session),
        );
        pump(
            stderr.map(|stream| Box::new(stream) as Box<dyn std::io::Read + Send>),
            Arc::clone(&session),
        );

        self.sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .insert(key.to_string(), Arc::clone(&session));

        // Wait for the listening line (or an early exit).
        let deadline = Instant::now() + readiness;
        while Instant::now() < deadline {
            if session.port().is_some() {
                return Ok(session);
            }
            if let Ok(mut child) = session.child.lock() {
                if let Ok(Some(status)) = child.try_wait() {
                    session.exited.store(true, Ordering::Relaxed);
                    let tail = session.output().join("\n");
                    return Err(format!(
                        "the provider exited before listening ({status}); output: {tail}"
                    ));
                }
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        session.stop();
        Err(format!(
            "the provider did not announce a port within {}s; output: {}",
            readiness.as_secs(),
            session.output().join("\n")
        ))
    }

    pub fn stop(&self, key: &str) -> bool {
        let session = self
            .sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .remove(key);
        match session {
            Some(session) => {
                session.stop();
                true
            }
            None => false,
        }
    }

    pub fn stop_all(&self) {
        let sessions: Vec<_> = self
            .sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .drain()
            .map(|(_, session)| session)
            .collect();
        for session in sessions {
            session.stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn listening_lines_announce_the_port() {
        assert_eq!(
            parse_listen_port("opencode server listening on http://127.0.0.1:45678"),
            Some(45678)
        );
        assert_eq!(parse_listen_port("Listening at 127.0.0.1:9"), Some(9));
        assert_eq!(parse_listen_port("GET http://127.0.0.1:45678"), None);
        assert_eq!(parse_listen_port("listening on 0.0.0.0:8080"), None);
        assert_eq!(parse_listen_port(""), None);
    }

    #[test]
    fn a_provider_reports_its_port_and_can_be_stopped() {
        let registry = ProviderRegistry::new();
        let session = registry
            .start(
                "opencode",
                vec![
                    "/bin/sh".to_string(),
                    "-c".to_string(),
                    "echo 'listening on http://127.0.0.1:45999'; sleep 30".to_string(),
                ],
                None,
                vec![],
                Duration::from_secs(5),
            )
            .expect("a provider session");
        assert_eq!(session.port(), Some(45999));
        assert!(session
            .output()
            .iter()
            .any(|line| line.contains("127.0.0.1:45999")));
        assert!(registry.stop("opencode"));
        assert!(!registry.stop("opencode"));
    }

    #[test]
    fn a_provider_that_exits_early_is_an_error() {
        let registry = ProviderRegistry::new();
        let error = registry
            .start(
                "broken",
                vec![
                    "/bin/sh".to_string(),
                    "-c".to_string(),
                    "echo 'boom' >&2; exit 3".to_string(),
                ],
                None,
                vec![],
                Duration::from_secs(5),
            )
            .err()
            .expect("an error");
        assert!(error.contains("exited"), "{error}");
        assert!(error.contains("boom"), "{error}");
    }
}
