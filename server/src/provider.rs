//! Provider processes owned by the environment server. The source's provider
//! drivers (apps/server/src/provider) spawn and supervise the agent CLIs the
//! same way; the app keeps talking HTTP/JSON-RPC to them.

use std::collections::HashMap;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};

/// How many output lines a provider keeps for diagnostics.
pub const MAX_OUTPUT_LINES: usize = 80;

/// Pure: the loopback port a listening line announces.
pub fn parse_listen_port(line: &str) -> Option<u16> {
    // Browser sidecar style announcement: a bare "PORT <n>" line.
    let trimmed = line.trim();
    if let Some(rest) = trimmed.strip_prefix("PORT ") {
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(port) = digits.parse::<u16>() {
            if port > 0 {
                return Some(port);
            }
        }
    }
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
    stdin: Mutex<Option<std::process::ChildStdin>>,
    line_log: Mutex<VecDeque<(u64, String)>>,
    line_seq: AtomicU64,
    line_notify: tokio::sync::Notify,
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

    fn push_protocol_line(&self, line: &str) {
        let seq = self.line_seq.fetch_add(1, Ordering::Relaxed) + 1;
        {
            let mut log = self
                .line_log
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            log.push_back((seq, line.to_string()));
            while log.len() > 1024 {
                log.pop_front();
            }
        }
        self.line_notify.notify_waiters();
        self.line_notify.notify_one();
    }

    /// Writes one protocol line to the driver's stdin.
    pub fn write_line(&self, line: &str) -> std::io::Result<()> {
        let mut stdin = self
            .stdin
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        let Some(stdin) = stdin.as_mut() else {
            return Err(std::io::Error::new(
                std::io::ErrorKind::BrokenPipe,
                "provider stdin is closed",
            ));
        };
        stdin.write_all(line.as_bytes())?;
        if !line.ends_with('\n') {
            stdin.write_all(b"\n")?;
        }
        stdin.flush()
    }

    /// Protocol lines past a subscriber cursor, in arrival order.
    pub fn lines_after(&self, after: u64) -> Vec<(u64, String)> {
        self.line_log
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .iter()
            .filter(|(seq, _)| *seq > after)
            .cloned()
            .collect()
    }

    pub fn line_notify(&self) -> &tokio::sync::Notify {
        &self.line_notify
    }

    pub fn stop(&self) {
        if let Ok(mut stdin) = self.stdin.lock() {
            *stdin = None;
        }
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.exited.store(true, Ordering::Relaxed);
        self.line_notify.notify_waiters();
        self.line_notify.notify_one();
    }
}

fn pump_stream(
    stream: Option<Box<dyn std::io::Read + Send>>,
    session: Arc<ProviderSession>,
    protocol: bool,
) {
    if let Some(stream) = stream {
        std::thread::Builder::new()
            .name("provider-output".to_string())
            .spawn(move || {
                let reader = BufReader::new(stream);
                for line in reader.lines().map_while(Result::ok) {
                    session.push_line(&line);
                    if protocol {
                        session.push_protocol_line(&line);
                    }
                    if let Some(port) = parse_listen_port(&line) {
                        session
                            .port
                            .compare_exchange(0, port as u32, Ordering::Relaxed, Ordering::Relaxed)
                            .ok();
                    }
                }
            })
            .ok();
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
            stdin: Mutex::new(None),
            line_log: Mutex::new(VecDeque::new()),
            line_seq: AtomicU64::new(0),
            line_notify: tokio::sync::Notify::new(),
        });

        pump_stream(
            stdout.map(|stream| Box::new(stream) as Box<dyn std::io::Read + Send>),
            Arc::clone(&session),
            false,
        );
        pump_stream(
            stderr.map(|stream| Box::new(stream) as Box<dyn std::io::Read + Send>),
            Arc::clone(&session),
            false,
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

    /// Spawns a stdio RPC driver (pi/codex/claude/acp transports):
    /// stdin piped for line writes, stdout lines logged for subscribers.
    pub fn start_stdio(
        &self,
        key: &str,
        argv: Vec<String>,
        cwd: Option<PathBuf>,
        env: Vec<(String, String)>,
    ) -> Result<Arc<ProviderSession>, String> {
        if argv.is_empty() {
            return Err("an empty command".to_string());
        }
        if let Some(existing) = self.get(key) {
            existing.stop();
        }
        // A bare binary name resolves through the login shell (the
        // server process PATH need not know the user's CLI dirs);
        // an absolute path execs directly.
        let argv_storage: Vec<String>;
        let argv: &[String] = if argv[0].contains('/') {
            &argv
        } else {
            let quoted: Vec<String> =
                argv.iter().map(|arg| shell_quote(arg)).collect();
            argv_storage = vec![
                "/bin/zsh".to_string(),
                "-ilc".to_string(),
                format!("exec {}", quoted.join(" ")),
            ];
            &argv_storage
        };
        let mut command = Command::new(&argv[0]);
        command
            .args(&argv[1..])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(dir) = cwd.as_ref() {
            command.current_dir(dir);
        }
        for (name, value) in &env {
            command.env(name, value);
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("cannot start {}: {error}", argv[0]))?;
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let session = Arc::new(ProviderSession {
            key: key.to_string(),
            pid: child.id(),
            port: AtomicU32::new(0),
            child: Mutex::new(child),
            output: Mutex::new(VecDeque::new()),
            exited: AtomicBool::new(false),
            stdin: Mutex::new(stdin),
            line_log: Mutex::new(VecDeque::new()),
            line_seq: AtomicU64::new(0),
            line_notify: tokio::sync::Notify::new(),
        });
        pump_stream(
            stdout.map(|stream| Box::new(stream) as Box<dyn std::io::Read + Send>),
            Arc::clone(&session),
            true,
        );
        pump_stream(
            stderr.map(|stream| Box::new(stream) as Box<dyn std::io::Read + Send>),
            Arc::clone(&session),
            false,
        );
        self.sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .insert(key.to_string(), Arc::clone(&session));
        Ok(session)
    }

    pub fn write_line(&self, key: &str, line: &str) -> std::io::Result<()> {
        match self.get(key) {
            Some(session) => session.write_line(line),
            None => Err(std::io::Error::new(
                std::io::ErrorKind::BrokenPipe,
                "no provider session",
            )),
        }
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

/// buildOpenCodeMcpConfig (agent.ts): NSH MCP settings to OpenCode's
/// config "mcp" map. A stdio server whose env secrets are only stored
/// redacted cannot be handed over and is skipped entirely; remote
/// headers skip redacted entries individually.
fn build_opencode_mcp_config(servers: &Map<String, Value>) -> Map<String, Value> {
    let mut mcp = Map::new();
    for (name, config) in servers {
        let Some(config) = config.as_object() else {
            continue;
        };
        if config.get("enabled").and_then(Value::as_bool) == Some(false) {
            continue;
        }
        let Some(transport) = config.get("transport").and_then(Value::as_object) else {
            continue;
        };
        if transport.get("type").and_then(Value::as_str) == Some("stdio") {
            let command = transport
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("");
            if command.is_empty() {
                continue;
            }
            let mut environment = Map::new();
            let mut complete = true;
            if let Some(Value::Array(vars)) = transport.get("env") {
                for variable in vars {
                    let Some(var) = variable.as_object() else {
                        complete = false;
                        break;
                    };
                    if var.get("valueRedacted").and_then(Value::as_bool) == Some(true) {
                        complete = false;
                        break;
                    }
                    let var_name = var.get("name").and_then(Value::as_str).unwrap_or("");
                    let var_value = var.get("value").and_then(Value::as_str).unwrap_or("");
                    environment.insert(var_name.to_string(), json!(var_value));
                }
            }
            if !complete {
                continue;
            }
            let args: Vec<Value> = transport
                .get("args")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(|s| json!(s))
                        .collect()
                })
                .unwrap_or_default();
            let mut command_vec = vec![json!(command)];
            command_vec.extend(args);
            mcp.insert(
                name.clone(),
                json!({
                    "type": "local",
                    "command": command_vec,
                    "environment": environment,
                    "enabled": true,
                }),
            );
        } else {
            let mut headers = Map::new();
            if let Some(Value::Array(vars)) = transport.get("headers") {
                for variable in vars {
                    let Some(var) = variable.as_object() else {
                        continue;
                    };
                    if var.get("valueRedacted").and_then(Value::as_bool) == Some(true) {
                        continue;
                    }
                    let var_name = var.get("name").and_then(Value::as_str).unwrap_or("");
                    let var_value = var.get("value").and_then(Value::as_str).unwrap_or("");
                    headers.insert(var_name.to_string(), json!(var_value));
                }
            }
            mcp.insert(
                name.clone(),
                json!({
                    "type": "remote",
                    "url": transport.get("url").and_then(Value::as_str).unwrap_or(""),
                    "headers": headers,
                    "enabled": true,
                }),
            );
        }
    }
    mcp
}

/// providerConfigContent (agent.ts): merge the preview client's own MCP
/// entries over the configured servers (preview wins name clashes).
/// Returns None when there is nothing to add.
pub(crate) fn opencode_config_content(
    preview_content: Option<&str>,
    mcp_servers: Option<&Map<String, Value>>,
) -> Option<String> {
    let built = match mcp_servers {
        Some(servers) => build_opencode_mcp_config(servers),
        None => Map::new(),
    };
    if built.is_empty() && preview_content.is_none() {
        return None;
    }
    let mut base: Map<String, Value> = match preview_content {
        Some(text) => serde_json::from_str::<Value>(text)
            .ok()
            .and_then(|value| value.as_object().cloned())
            .unwrap_or_default(),
        None => Map::new(),
    };
    let existing = base
        .get("mcp")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let mut merged = built;
    for (key, value) in existing {
        merged.insert(key, value);
    }
    base.insert("mcp".to_string(), Value::Object(merged));
    Some(Value::Object(base).to_string())
}

/// One SSH environment target (the client's EnvironmentRecord subset).
#[derive(Debug, Clone)]
pub struct SshTarget {
    pub target: String,
    pub port: Option<u16>,
    pub identity_file: Option<String>,
}

pub(crate) fn shell_quote_pub(value: &str) -> String {
    shell_quote(value)
}

fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn env_name_ok(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// argv for running a stdio driver on an SSH environment: the server
/// owns the ssh child (BatchMode, no prompts); the remote login shell
/// resolves the binary, tilde-expands the cwd, applies instance env
/// exports, and execs the driver so its stdin/stdout are the pipes.
pub fn ssh_stdio_argv(
    ssh: &SshTarget,
    argv: &[String],
    cwd: Option<&str>,
    env: &[(String, String)],
) -> Vec<String> {
    let mut inner = String::new();
    if let Some(cwd) = cwd {
        inner.push_str(&format!(
            "p={}; case \"$p\" in \"~\") p=\"$HOME\";; \"~/\"*) p=\"$HOME/${{p#\\~/}}\";; esac; cd -- \"$p\" && ",
            shell_quote(cwd)
        ));
    }
    for (name, value) in env {
        if env_name_ok(name) {
            inner.push_str(&format!("export {}={}; ", name, shell_quote(value)));
        }
    }
    let quoted: Vec<String> = argv.iter().map(|arg| shell_quote(arg)).collect();
    inner.push_str(&format!("exec {}", quoted.join(" ")));
    let mut out = vec![
        "/usr/bin/ssh".to_string(),
        "-o".to_string(),
        "BatchMode=yes".to_string(),
        "-o".to_string(),
        "ConnectTimeout=10".to_string(),
        "-o".to_string(),
        "StrictHostKeyChecking=no".to_string(),
    ];
    if let Some(port) = ssh.port {
        out.push("-p".to_string());
        out.push(port.to_string());
    }
    if let Some(identity) = &ssh.identity_file {
        if !identity.is_empty() {
            out.push("-i".to_string());
            out.push(identity.clone());
        }
    }
    out.push(ssh.target.clone());
    out.push(format!("zsh -lc {}", shell_quote(&inner)));
    out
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
        assert_eq!(parse_listen_port("PORT 49152"), Some(49152));
        assert_eq!(parse_listen_port("PORT abc"), None);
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
    #[test]
    fn stdio_session_echoes_lines() {
        let registry = ProviderRegistry::new();
        let session = registry
            .start_stdio("cat", vec!["/bin/cat".to_string()], None, vec![])
            .expect("cat session");
        registry.write_line("cat", "hello-stdio").expect("write line");
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut found = false;
        while Instant::now() < deadline {
            if session
                .lines_after(0)
                .iter()
                .any(|(_, line)| line.contains("hello-stdio"))
            {
                found = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(found, "echoed line never arrived");
        assert!(registry.stop("cat"));
        assert!(!registry.stop("cat"));
    }
    #[test]
    fn opencode_mcp_config_builds_and_preview_wins() {
        let servers: Map<String, Value> = serde_json::from_str(
            r#"{
                "local1": {"enabled": true, "transport": {"type": "stdio", "command": "mybin", "args": ["--x"], "env": [{"name": "A", "value": "1"}]}},
                "secret1": {"enabled": true, "transport": {"type": "stdio", "command": "s", "args": [], "env": [{"name": "S", "value": "", "valueRedacted": true}]}},
                "remote1": {"enabled": true, "transport": {"type": "http", "url": "https://r.example", "headers": [{"name": "X", "value": "y"}, {"name": "Y", "value": "", "valueRedacted": true}]}},
                "clash": {"enabled": true, "transport": {"type": "http", "url": "https://user.example", "headers": []}},
                "off": {"enabled": false, "transport": {"type": "stdio", "command": "no", "args": [], "env": []}}
            }"#,
        )
        .unwrap();
        let preview = r#"{"mcp": {"clash": {"type": "remote", "url": "https://preview-wins.example", "headers": {}, "enabled": true}}}"#;
        let content = opencode_config_content(Some(preview), Some(&servers)).expect("merged config");
        let parsed: Value = serde_json::from_str(&content).unwrap();
        let mcp = &parsed["mcp"];
        assert_eq!(mcp["local1"]["command"][0], "mybin");
        assert_eq!(mcp["local1"]["environment"]["A"], "1");
        assert!(mcp.get("secret1").is_none(), "redacted stdio server skipped");
        assert!(mcp.get("off").is_none(), "disabled server skipped");
        assert_eq!(mcp["remote1"]["headers"]["X"], "y");
        assert!(mcp["remote1"]["headers"].get("Y").is_none());
        assert_eq!(mcp["clash"]["url"], "https://preview-wins.example");
        assert!(opencode_config_content(None, None).is_none());
        assert!(opencode_config_content(None, Some(&Map::new())).is_none());
    }
    #[test]
    fn ssh_stdio_argv_wraps_remote_shell() {
        let ssh = SshTarget {
            target: "user@host".to_string(),
            port: Some(2222),
            identity_file: Some("/home/u/.ssh/id".to_string()),
        };
        let argv = vec!["pi".to_string(), "--mode".to_string(), "rpc".to_string()];
        let env = vec![
            ("FOO".to_string(), "a'b".to_string()),
            ("BAD-NAME".to_string(), "x".to_string()),
        ];
        let out = ssh_stdio_argv(&ssh, &argv, Some("~/proj"), &env);
        assert_eq!(out[0], "/usr/bin/ssh");
        assert!(out.contains(&"BatchMode=yes".to_string()));
        assert!(out.contains(&"-p".to_string()) && out.contains(&"2222".to_string()));
        assert!(out.contains(&"-i".to_string()));
        assert!(out.contains(&"user@host".to_string()));
        let remote = out.last().unwrap();
        assert!(remote.starts_with("zsh -lc '"), "{remote}");
        assert!(remote.contains("cd --"), "{remote}");
        assert!(remote.contains("export FOO="), "{remote}");
        assert!(!remote.contains("BAD-NAME"), "{remote}");
        assert!(remote.contains("exec"), "{remote}");
        assert_eq!(shell_quote("a'b"), "'a'\\''b'");
    }}
