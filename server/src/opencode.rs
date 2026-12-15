#![cfg(unix)]
//! OpenCode serve ownership and HTTP gateway (source:
//! packages/provider-opencode/src/server/OpenCodeRuntime.ts — the
//! original server process discovers, spawns, health-checks and talks
//! HTTP to `opencode serve`). The NSH client no longer fetches the
//! serve directly: unary calls go through `request`, SSE subscriptions
//! through `stream_sse_frames`, and the serve lifecycle (local spawn
//! or SSH tunnel + remote serve) lives here.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};

use crate::provider::{self, ProviderRegistry, SshTarget};

pub struct ServeInstance {
    pub env_key: String,
    pub provider_key: String,
    pub base_url: String,
    pub password: String,
    pub major: Option<i64>,
    pub pid: u32,
}

pub struct EnsureInput {
    pub env_key: String,
    pub ssh: Option<SshTarget>,
    pub tunnel_port: Option<u16>,
    pub remote_serve_port: Option<u16>,
    pub executable: Option<String>,
    pub mcp_servers: Option<Map<String, Value>>,
    pub preview_content: Option<String>,
}

#[derive(Default)]
pub struct OpenCodeRegistry {
    instances: Mutex<HashMap<String, Arc<ServeInstance>>>,
    ensure_lock: Mutex<()>,
}

fn base64_encode(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[(n >> 6) as usize & 63] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[n as usize & 63] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn basic_auth(password: &str) -> String {
    format!("Basic {}", base64_encode(format!("opencode:{password}").as_bytes()))
}

/// Parse an `opencode --version` output into a major version (ports
/// parseServerMajor; dev builds = 2).
pub fn parse_major(output: &str) -> Option<i64> {
    if output.contains("-dev") {
        return Some(2);
    }
    let bytes = output.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'.') {
                i += 1;
            }
            let text = &output[start..i];
            let parts: Vec<&str> = text.split('.').filter(|part| !part.is_empty()).collect();
            if parts.len() == 3 {
                if let Ok(major) = parts[0].parse::<i64>() {
                    return Some(major);
                }
            }
        } else {
            i += 1;
        }
    }
    None
}

fn generate_password() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let mut state = nanos ^ ((std::process::id() as u64) << 32) ^ 0x9e37_79b9_7f4a_7c15;
    let hex = "0123456789abcdef";
    let mut out = String::new();
    while out.len() < 32 {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        out.push(hex.as_bytes()[(state & 0xf) as usize] as char);
    }
    out
}

fn run_capture(argv: &[String]) -> Option<String> {
    let output = Command::new(&argv[0]).args(&argv[1..]).output().ok()?;
    let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
    text.push_str(&String::from_utf8_lossy(&output.stderr));
    Some(text)
}

fn discover_local_binary(executable: Option<&str>) -> Result<String, String> {
    if let Some(bin) = executable.filter(|value| !value.trim().is_empty()) {
        return Ok(bin.to_string());
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let mut dirs = vec!["/opt/homebrew/bin".to_string(), "/usr/local/bin".to_string()];
    if !home.is_empty() {
        dirs.push(format!("{home}/.local/bin"));
        dirs.push(format!("{home}/.opencode/bin"));
    }
    let script = dirs
        .iter()
        .map(|d| format!("[ -x \"{d}/opencode\" ] && echo \"{d}/opencode\""))
        .collect::<Vec<_>>()
        .join("; ");
    if let Some(out) = run_capture(&["/bin/zsh".into(), "-c".into(), script]) {
        if let Some(found) = out
            .lines()
            .map(str::trim)
            .filter(|line| line.starts_with('/') && line.ends_with("/opencode"))
            .last()
        {
            return Ok(found.to_string());
        }
    }
    if let Some(out) = run_capture(&[
        "/bin/zsh".into(),
        "-ilc".into(),
        "command -v opencode".into(),
    ]) {
        if let Some(found) = out
            .lines()
            .map(str::trim)
            .filter(|line| line.starts_with('/') && line.ends_with("/opencode"))
            .last()
        {
            return Ok(found.to_string());
        }
    }
    Ok("opencode".to_string())
}

fn local_major(binary: &str) -> Option<i64> {
    if let Some(out) = run_capture(&[binary.to_string(), "--version".to_string()]) {
        if let Some(major) = parse_major(&out) {
            return Some(major);
        }
    }
    let script = format!("{} --version", provider::shell_quote_pub(binary));
    run_capture(&["/bin/zsh".into(), "-c".into(), script]).and_then(|out| parse_major(&out))
}

fn gateway_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .build()
        .new_agent()
}

fn short_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(3)))
        .build()
        .new_agent()
}

fn is_v2(major: Option<i64>) -> bool {
    major.unwrap_or(1) >= 2
}

fn health_ok(inst: &ServeInstance) -> bool {
    let path = if is_v2(inst.major) { "/api/provider" } else { "/global/health" };
    let url = format!("{}{}", inst.base_url, path);
    let result = short_agent()
        .get(&url)
        .header("authorization", basic_auth(&inst.password))
        .call();
    let Ok(mut response) = result else {
        return false;
    };
    if !(200..300).contains(&response.status().as_u16()) {
        return false;
    }
    if is_v2(inst.major) {
        let Ok(text) = response.body_mut().read_to_string() else {
            return false;
        };
        let Ok(value) = serde_json::from_str::<Value>(&text) else {
            return false;
        };
        return value
            .get("data")
            .map(|data| data.is_array())
            .unwrap_or(false);
    }
    true
}

impl OpenCodeRegistry {
    pub fn get(&self, env_key: &str) -> Option<Arc<ServeInstance>> {
        self.instances
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .get(env_key)
            .cloned()
    }

    pub fn stop(&self, providers: &ProviderRegistry, env_key: &str) {
        let removed = self
            .instances
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .remove(env_key);
        if let Some(inst) = removed {
            if let Some(session) = providers.get(&inst.provider_key) {
                session.stop();
            }
        }
    }

    /// Discovers (if needed), starts and health-checks the serve for
    /// one environment (`local` or an SSH env id).
    pub fn ensure(
        &self,
        providers: &ProviderRegistry,
        data_dir: &Path,
        input: &EnsureInput,
    ) -> Result<Arc<ServeInstance>, String> {
        let _guard = self
            .ensure_lock
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        if let Some(existing) = self.get(&input.env_key) {
            if health_ok(&existing) {
                return Ok(existing);
            }
            self.stop(providers, &input.env_key);
        }
        let inst = if let Some(ssh) = &input.ssh {
            self.ensure_remote(providers, input, ssh)?
        } else {
            self.ensure_local(providers, data_dir, input)?
        };
        self.instances
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .insert(input.env_key.clone(), Arc::clone(&inst));
        Ok(inst)
    }

    fn ensure_local(
        &self,
        providers: &ProviderRegistry,
        data_dir: &Path,
        input: &EnsureInput,
    ) -> Result<Arc<ServeInstance>, String> {
        let binary = discover_local_binary(input.executable.as_deref())?;
        let major = local_major(&binary);
        let v2 = is_v2(major);
        let password = generate_password();
        let iso = data_dir.join("opencode-data");
        let iso_opencode = iso.join("opencode");
        let pid_file = iso.join("opencode.pid");
        let home = std::env::var("HOME").unwrap_or_default();
        let mut script = format!(
            "mkdir -p {}; [ -f {} ] && kill $(cat {}) 2>/dev/null && /bin/sleep 1; ",
            provider::shell_quote_pub(&iso_opencode.to_string_lossy()),
            provider::shell_quote_pub(&pid_file.to_string_lossy()),
            provider::shell_quote_pub(&pid_file.to_string_lossy()),
        );
        if !v2 && !home.is_empty() {
            let auth = format!("{home}/.local/share/opencode/auth.json");
            let dest = iso_opencode.join("auth.json");
            script.push_str(&format!(
                "[ -f {} ] && [ ! -f {} ] && cp {} {}; ",
                provider::shell_quote_pub(&auth),
                provider::shell_quote_pub(&dest.to_string_lossy()),
                provider::shell_quote_pub(&auth),
                provider::shell_quote_pub(&dest.to_string_lossy()),
            ));
        }
        script.push_str(&format!(
            "echo $$ > {}; ",
            provider::shell_quote_pub(&pid_file.to_string_lossy())
        ));
        if let Some(content) =
            provider::opencode_config_content(input.preview_content.as_deref(), input.mcp_servers.as_ref())
        {
            script.push_str(&format!(
                "export OPENCODE_CONFIG_CONTENT={}; ",
                provider::shell_quote_pub(&content)
            ));
        }
        if v2 {
            script.push_str(&format!(
                "export OPENCODE_SERVER_PASSWORD={}; ",
                provider::shell_quote_pub(&password)
            ));
        } else {
            script.push_str(&format!(
                "export XDG_DATA_HOME={} OPENCODE_SERVER_PASSWORD={}; ",
                provider::shell_quote_pub(&iso.to_string_lossy()),
                provider::shell_quote_pub(&password)
            ));
        }
        script.push_str(&format!(
            "exec {} serve --hostname 127.0.0.1 --port 0 --print-logs",
            provider::shell_quote_pub(&binary)
        ));
        let session = providers.start(
            "opencode",
            vec!["/bin/zsh".to_string(), "-c".to_string(), script],
            None,
            Vec::new(),
            Duration::from_secs(40),
        )?;
        let port = session.port().ok_or_else(|| "serve did not announce a port".to_string())?;
        let inst = Arc::new(ServeInstance {
            env_key: input.env_key.clone(),
            provider_key: "opencode".to_string(),
            base_url: format!("http://127.0.0.1:{port}"),
            password,
            major,
            pid: session.pid,
        });
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            if health_ok(&inst) {
                return Ok(inst);
            }
            if session.exited() || Instant::now() >= deadline {
                let tail = session.output().join(" ");
                session.stop();
                return Err(format!(
                    "opencode serve unavailable (health check failed; serve output: {})",
                    tail.chars().rev().take(300).collect::<String>().chars().rev().collect::<String>()
                ));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    fn ensure_remote(
        &self,
        providers: &ProviderRegistry,
        input: &EnsureInput,
        ssh: &SshTarget,
    ) -> Result<Arc<ServeInstance>, String> {
        let tunnel_port = input.tunnel_port.unwrap_or(14196);
        let remote_port = input.remote_serve_port.unwrap_or(14096);
        let base_args = |extra: &[String]| -> Vec<String> {
            let mut argv = vec![
                "/usr/bin/ssh".to_string(),
                "-o".to_string(),
                "BatchMode=yes".to_string(),
                "-o".to_string(),
                "ConnectTimeout=10".to_string(),
                "-o".to_string(),
                "StrictHostKeyChecking=no".to_string(),
            ];
            if let Some(port) = ssh.port {
                argv.push("-p".to_string());
                argv.push(port.to_string());
            }
            if let Some(identity) = &ssh.identity_file {
                if !identity.is_empty() {
                    argv.push("-i".to_string());
                    argv.push(identity.clone());
                }
            }
            argv.extend(extra.iter().cloned());
            argv.push(ssh.target.clone());
            argv
        };
        let probe_script = "export PATH=\"/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.bun/bin:$HOME/.opencode/bin:$PATH\"; command -v opencode; for d in \"$HOME/.opencode/bin/opencode\" \"$HOME/.bun/bin/opencode\" \"$HOME/.local/bin/opencode\" \"/opt/homebrew/bin/opencode\" \"/usr/local/bin/opencode\"; do [ -x \"$d\" ] && echo \"$d\"; done; true";
        let mut probe_argv = base_args(&[]);
        probe_argv.push(format!("zsh -lc {}", provider::shell_quote_pub(probe_script)));
        let probe_out = run_capture(&probe_argv).unwrap_or_default();
        let binary = probe_out
            .lines()
            .map(str::trim)
            .find(|line| line.starts_with('/'))
            .ok_or_else(|| format!("opencode binary not found on {}", ssh.target))?
            .to_string();
        let mut version_argv = base_args(&[]);
        version_argv.push(format!(
            "zsh -lc {}",
            provider::shell_quote_pub(&format!("{} --version", provider::shell_quote_pub(&binary)))
        ));
        let major = run_capture(&version_argv).and_then(|out| parse_major(&out));
        let v2 = is_v2(major);
        let password = generate_password();
        let iso = "\"$HOME/.local/share/t1code-nsh-iso\"";
        let auth_copy = if v2 {
            ""
        } else {
            "[ -f \"$HOME/.local/share/opencode/auth.json\" ] && [ ! -f $HOME/.local/share/t1code-nsh-iso/opencode/auth.json ] && cp \"$HOME/.local/share/opencode/auth.json\" $HOME/.local/share/t1code-nsh-iso/opencode/auth.json; "
        };
        let mut env_export = String::new();
        if let Some(content) =
            provider::opencode_config_content(input.preview_content.as_deref(), input.mcp_servers.as_ref())
        {
            env_export.push_str(&format!(
                "export OPENCODE_CONFIG_CONTENT={}; ",
                provider::shell_quote_pub(&content)
            ));
        }
        if v2 {
            env_export.push_str(&format!(
                "export OPENCODE_SERVER_PASSWORD={}; ",
                provider::shell_quote_pub(&password)
            ));
        } else {
            env_export.push_str(&format!(
                "export XDG_DATA_HOME={iso} OPENCODE_SERVER_PASSWORD={}; ",
                provider::shell_quote_pub(&password)
            ));
        }
        let remote_cmd = format!(
            "export PATH=\"/opt/homebrew/bin:/usr/local/bin:$PATH\"; mkdir -p $HOME/.local/share/t1code-nsh-iso/opencode; {auth_copy}{env_export}exec {} serve --hostname 127.0.0.1 --port {remote_port} --print-logs",
            provider::shell_quote_pub(&binary)
        );
        let provider_key = format!("opencode-remote:{}", input.env_key);
        let mut tunnel_argv = base_args(&[
            "-L".to_string(),
            format!("{tunnel_port}:127.0.0.1:{remote_port}"),
        ]);
        tunnel_argv.push(format!("zsh -lc {}", provider::shell_quote_pub(&remote_cmd)));
        let session = providers.start_stdio(&provider_key, tunnel_argv, None, Vec::new())?;
        let inst = Arc::new(ServeInstance {
            env_key: input.env_key.clone(),
            provider_key,
            base_url: format!("http://127.0.0.1:{tunnel_port}"),
            password,
            major,
            pid: session.pid,
        });
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            if health_ok(&inst) {
                return Ok(inst);
            }
            if session.exited() || Instant::now() >= deadline {
                let tail = session.output().join(" ");
                session.stop();
                return Err(format!(
                    "opencode serve unavailable on {} (health check failed; serve output: {})",
                    ssh.target,
                    tail.chars().rev().take(300).collect::<String>().chars().rev().collect::<String>()
                ));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }

    /// One unary HTTP call to the serve (the client's former fetch).
    pub fn request(
        &self,
        inst: &ServeInstance,
        method: &str,
        path: &str,
        body: Option<&Value>,
        accept: Option<&str>,
    ) -> Result<(u16, String), String> {
        validate_path(path)?;
        let method = method.to_ascii_uppercase();
        if !["GET", "POST", "PUT", "PATCH", "DELETE"].contains(&method.as_str()) {
            return Err(format!("unsupported method {method}"));
        }
        let url = format!("{}{}", inst.base_url, path);
        let agent = gateway_agent();
        let auth = basic_auth(&inst.password);
        let with_accept = |req: ureq::RequestBuilder<ureq::typestate::WithBody>| {
            let mut req = req.header("authorization", auth.clone());
            if let Some(accept) = accept {
                req = req.header("accept", accept.to_string());
            }
            req
        };
        let result = match method.as_str() {
            "GET" => {
                let mut req = agent.get(&url).header("authorization", auth.clone());
                if let Some(accept) = accept {
                    req = req.header("accept", accept.to_string());
                }
                req.call()
            }
            "DELETE" => {
                let mut req = agent.delete(&url).header("authorization", auth.clone());
                if let Some(accept) = accept {
                    req = req.header("accept", accept.to_string());
                }
                req.call()
            }
            "POST" => match body {
                Some(value) => with_accept(agent.post(&url))
                    .header("content-type", "application/json")
                    .send(value.to_string()),
                None => agent.post(&url).header("authorization", auth.clone()).send(""),
            },
            "PUT" => match body {
                Some(value) => with_accept(agent.put(&url))
                    .header("content-type", "application/json")
                    .send(value.to_string()),
                None => agent.put(&url).header("authorization", auth.clone()).send(""),
            },
            _ => match body {
                Some(value) => with_accept(agent.patch(&url))
                    .header("content-type", "application/json")
                    .send(value.to_string()),
                None => agent.patch(&url).header("authorization", auth.clone()).send(""),
            },
        };
        let mut response = result.map_err(|error| format!("opencode request failed: {error}"))?;
        let status = response.status().as_u16();
        let mut text = String::new();
        let _ = response
            .body_mut()
            .as_reader()
            .take(16 * 1024 * 1024 + 1)
            .read_to_string(&mut text);
        Ok((status, text))
    }

    /// Streams SSE frames from the serve, normalizing each event
    /// (SseNormalizer) and emitting normalized JSON strings until EOF
    /// or the sink returns false.
    pub fn stream_sse_frames(
        &self,
        inst: &ServeInstance,
        path: &str,
        session_id: &str,
        v2: bool,
        mut emit: impl FnMut(String) -> bool,
    ) -> Result<(), String> {
        validate_path(path)?;
        let url = format!("{}{}", inst.base_url, path);
        let mut response = gateway_agent()
            .get(&url)
            .header("authorization", basic_auth(&inst.password))
            .header("accept", "text/event-stream")
            .call()
            .map_err(|error| format!("opencode stream failed: {error}"))?;
        if !(200..300).contains(&response.status().as_u16()) {
            return Err(format!("opencode stream failed: HTTP {}", response.status().as_u16()));
        }
        let mut normalizer = SseNormalizer::new(session_id, v2);
        let reader = BufReader::new(response.body_mut().as_reader());
        let mut frame_lines: Vec<String> = Vec::new();
        for line in reader.lines() {
            let line = line.map_err(|error| format!("opencode stream read failed: {error}"))?;
            if line.is_empty() {
                if !frame_lines.is_empty() {
                    // Blank line terminates an SSE frame.
                    let data_lines: Vec<String> = frame_lines
                        .iter()
                        .filter_map(|entry| entry.strip_prefix("data:").map(|rest| rest.trim().to_string()))
                        .collect();
                    frame_lines.clear();
                    if data_lines.is_empty() {
                        continue;
                    }
                    let Ok(event) = serde_json::from_str::<Value>(&data_lines.join("\n")) else {
                        continue;
                    };
                    for normalized in normalizer.apply(&event) {
                        if !emit(normalized.to_string()) {
                            return Ok(());
                        }
                    }
                }
            } else {
                frame_lines.push(line);
            }
        }
        Ok(())
    }

    /// GETs one serve path and returns its parsed JSON payload.
    pub fn fetch_payload(&self, inst: &ServeInstance, path: &str) -> Result<Value, String> {
        let (status, text) = self.request(inst, "GET", path, None, None)?;
        let parsed = serde_json::from_str::<Value>(&text).unwrap_or(Value::Null);
        if !(200..300).contains(&status) {
            return Err(payload_error(&parsed)
                .unwrap_or_else(|| format!("{path} failed: HTTP {status}")));
        }
        Ok(parsed)
    }

    /// Normalized messages for one session (poll loop + baseline).
    pub fn normalized_messages(
        &self,
        inst: &ServeInstance,
        session_id: &str,
        v2: bool,
        exclude_assistant_id: Option<&str>,
        since_created_ms: Option<i64>,
    ) -> Result<Value, String> {
        let path = if v2 {
            format!("/api/session/{session_id}/message")
        } else {
            format!("/session/{session_id}/message")
        };
        let payload = self.fetch_payload(inst, &path)?;
        Ok(normalize_messages(&payload, v2, exclude_assistant_id, since_created_ms))
    }

    /// Normalized pending permission requests for one session.
    pub fn normalized_permissions(
        &self,
        inst: &ServeInstance,
        session_id: &str,
        v2: bool,
    ) -> Result<Value, String> {
        let path = if v2 {
            format!("/api/session/{session_id}/permission")
        } else {
            format!("/session/{session_id}/permission")
        };
        let payload = self.fetch_payload(inst, &path)?;
        let list: Vec<Value> = match &payload {
            Value::Array(items) => items.clone(),
            _ => match obj_get(&payload, "data") {
                Some(Value::Array(items)) => items.clone(),
                _ => Vec::new(),
            },
        };
        let requests: Vec<Value> = list
            .iter()
            .filter_map(|entry| {
                if v2 {
                    parse_permission_v2(entry)
                } else {
                    parse_permission_v1(entry)
                }
            })
            .collect();
        Ok(json!({"requests": requests}))
    }

    /// Whether the session status reports idle (None = unknown).
    pub fn session_idle(
        &self,
        inst: &ServeInstance,
        session_id: &str,
        v2: bool,
    ) -> Result<Option<bool>, String> {
        let path = if v2 { "/api/session/active" } else { "/session/status" };
        let payload = self.fetch_payload(inst, path)?;
        Ok(session_idle_value(&payload, session_id, v2))
    }
}

fn validate_path(path: &str) -> Result<(), String> {
    if !path.starts_with('/') || path.starts_with("//") || path.contains("://") {
        return Err(format!("invalid opencode path {path}"));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Event/message normalization (source provider-opencode adapter.ts /
// v2 adapter.ts semantics as ported in the NSH client previously):
// raw serve SSE events and message payloads are folded server-side
// into the normalized shapes the UI consumes.
// ---------------------------------------------------------------------------

fn obj_get<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    value.as_object().and_then(|map| map.get(key))
}

fn str_field(value: &Value, key: &str) -> Option<String> {
    obj_get(value, key).and_then(Value::as_str).map(str::to_string)
}

fn num_or0(value: Option<&Value>) -> i64 {
    value
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
        .map(|n| n as i64)
        .unwrap_or(0)
}

fn tool_input_detail(input: &Value) -> Option<String> {
    let rec = input.as_object()?;
    let mut parts: Vec<String> = Vec::new();
    for key in ["command", "filePath", "path", "pattern", "query", "url"] {
        if let Some(value) = rec.get(key).and_then(Value::as_str) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" "))
    }
}

fn tool_output_text(state: &Value) -> Option<String> {
    let rec = state.as_object()?;
    let raw = rec
        .get("output")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .or_else(|| rec.get("error").and_then(Value::as_str).filter(|value| !value.trim().is_empty()))?;
    if raw.chars().count() > 6000 {
        Some(format!("{}\n… (truncated)", raw.chars().take(6000).collect::<String>()))
    } else {
        Some(raw.to_string())
    }
}

fn tool_patch_fields(tool_name: Option<&str>, input: &Value) -> Option<Value> {
    let rec = input.as_object()?;
    let name = tool_name.unwrap_or("").to_ascii_lowercase();
    let path = ["filePath", "path", "file"]
        .iter()
        .find_map(|key| rec.get(*key).and_then(Value::as_str).map(str::to_string));
    let old_text = rec
        .get("oldText")
        .or_else(|| rec.get("old_string"))
        .or_else(|| rec.get("old"))
        .and_then(Value::as_str)
        .map(str::to_string);
    let new_text = rec
        .get("newText")
        .or_else(|| rec.get("new_string"))
        .or_else(|| rec.get("new"))
        .or_else(|| rec.get("content"))
        .and_then(Value::as_str)
        .map(str::to_string);
    if name == "edit" && (old_text.is_some() || new_text.is_some()) {
        let mut patch = Map::new();
        if let Some(path) = path {
            patch.insert("path".to_string(), json!(path));
        }
        patch.insert("oldText".to_string(), json!(old_text.unwrap_or_default()));
        patch.insert("newText".to_string(), json!(new_text.unwrap_or_default()));
        return Some(Value::Object(patch));
    }
    if name == "write" && new_text.is_some() {
        let mut patch = Map::new();
        if let Some(path) = path {
            patch.insert("path".to_string(), json!(path));
        }
        patch.insert("oldText".to_string(), json!(""));
        patch.insert("newText".to_string(), json!(new_text.unwrap()));
        return Some(Value::Object(patch));
    }
    None
}

fn tool_event(part: &Value, name_field: &str) -> Value {
    let state = obj_get(part, "state").cloned().unwrap_or(Value::Null);
    let mut tool = Map::new();
    tool.insert("id".to_string(), json!(str_field(part, "id").unwrap_or_default()));
    tool.insert(
        "label".to_string(),
        json!(str_field(part, name_field).unwrap_or_else(|| "tool".to_string())),
    );
    tool.insert(
        "text".to_string(),
        json!(str_field(&state, "status").unwrap_or_default()),
    );
    if let Some(input) = obj_get(&state, "input") {
        if let Some(detail) = tool_input_detail(input) {
            tool.insert("detail".to_string(), json!(detail));
        }
    }
    if let Some(output) = tool_output_text(&state) {
        tool.insert("output".to_string(), json!(output));
    }
    if let Some(input) = obj_get(&state, "input") {
        if let Some(patch) = tool_patch_fields(str_field(part, name_field).as_deref(), input) {
            tool.insert("patch".to_string(), patch);
        }
    }
    json!({"kind": "tool", "tool": Value::Object(tool)})
}

fn parse_permission_v1(props: &Value) -> Option<Value> {
    let id = str_field(props, "id")?;
    let permission = str_field(props, "permission")?;
    let patterns: Vec<String> = match obj_get(props, "patterns") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect(),
        _ => match str_field(props, "pattern") {
            Some(pattern) => vec![pattern],
            None => Vec::new(),
        },
    };
    Some(json!({
        "id": id,
        "sessionID": str_field(props, "sessionID").unwrap_or_default(),
        "permission": permission,
        "patterns": patterns,
    }))
}

fn parse_permission_v2(data: &Value) -> Option<Value> {
    let id = str_field(data, "id")?;
    let action = str_field(data, "action")?;
    let patterns: Vec<String> = match obj_get(data, "resources") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    };
    Some(json!({
        "id": id,
        "sessionID": str_field(data, "sessionID").unwrap_or_default(),
        "permission": action,
        "patterns": patterns,
    }))
}

fn parse_step_finish_tokens(part: &Value) -> Option<[i64; 4]> {
    if str_field(part, "type").as_deref() != Some("step-finish") {
        return None;
    }
    let tokens = obj_get(part, "tokens").cloned().unwrap_or(Value::Null);
    let cache = obj_get(&tokens, "cache").cloned().unwrap_or(Value::Null);
    let usage = [
        num_or0(obj_get(&tokens, "input")),
        num_or0(obj_get(&tokens, "output")),
        num_or0(obj_get(&cache, "read")),
        num_or0(obj_get(&cache, "write")),
    ];
    if usage.iter().sum::<i64>() > 0 {
        Some(usage)
    } else {
        None
    }
}

fn set_part(parts: &mut Vec<(String, String)>, key: &str, value: String) -> bool {
    for (existing_key, existing_value) in parts.iter_mut() {
        if existing_key == key {
            if *existing_value == value {
                return false;
            }
            *existing_value = value;
            return true;
        }
    }
    parts.push((key.to_string(), value));
    true
}

fn joined_parts(parts: &[(String, String)]) -> String {
    parts
        .iter()
        .map(|(_, value)| value.as_str())
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

/// Stateful SSE normalizer (one subscription): folds raw serve events
/// into cumulative text/reasoning/tool/permission/usage events.
pub struct SseNormalizer {
    session_id: String,
    v2: bool,
    assistant_ids: std::collections::HashSet<String>,
    part_types: HashMap<String, String>,
    text_parts: Vec<(String, String)>,
    reasoning_parts: Vec<(String, String)>,
    seen_permissions: std::collections::HashSet<String>,
    idle: bool,
    usage: [i64; 4],
}

impl SseNormalizer {
    pub fn new(session_id: &str, v2: bool) -> Self {
        Self {
            session_id: session_id.to_string(),
            v2,
            assistant_ids: std::collections::HashSet::new(),
            part_types: HashMap::new(),
            text_parts: Vec::new(),
            reasoning_parts: Vec::new(),
            seen_permissions: std::collections::HashSet::new(),
            idle: false,
            usage: [0, 0, 0, 0],
        }
    }

    fn idle_event(&mut self) -> Vec<Value> {
        if self.idle {
            return Vec::new();
        }
        self.idle = true;
        vec![json!({"kind": "idle"})]
    }

    fn permission_event(&mut self, request: Option<Value>) -> Vec<Value> {
        let Some(request) = request else {
            return Vec::new();
        };
        let id = str_field(&request, "id").unwrap_or_default();
        if !self.seen_permissions.insert(id) {
            return Vec::new();
        }
        vec![json!({"kind": "permission", "request": request})]
    }

    pub fn apply(&mut self, event: &Value) -> Vec<Value> {
        if self.v2 {
            self.apply_v2(event)
        } else {
            self.apply_v1(event)
        }
    }

    fn apply_v1(&mut self, event: &Value) -> Vec<Value> {
        let Some(props) = obj_get(event, "properties") else {
            return Vec::new();
        };
        if str_field(props, "sessionID").as_deref() != Some(self.session_id.as_str()) {
            return Vec::new();
        }
        let event_type = str_field(event, "type").unwrap_or_default();
        match event_type.as_str() {
            "session.idle" => return self.idle_event(),
            "permission.asked" => return self.permission_event(parse_permission_v1(props)),
            "message.updated" => {
                let info = obj_get(props, "info").cloned().unwrap_or(Value::Null);
                if str_field(&info, "role").as_deref() == Some("assistant") {
                    if let Some(id) = str_field(&info, "id") {
                        self.assistant_ids.insert(id);
                    }
                    let completed = obj_get(&info, "time")
                        .and_then(|time| obj_get(time, "completed"))
                        .filter(|value| !value.is_null())
                        .is_some();
                    if completed {
                        return self.idle_event();
                    }
                }
                Vec::new()
            }
            "message.part.updated" => {
                let part = match obj_get(props, "part") {
                    Some(part) => part.clone(),
                    None => return Vec::new(),
                };
                let Some(message_id) = str_field(&part, "messageID") else {
                    return Vec::new();
                };
                if !self.assistant_ids.contains(&message_id) {
                    return Vec::new();
                }
                let part_id = str_field(&part, "id");
                let part_type = str_field(&part, "type");
                if let (Some(id), Some(kind)) = (&part_id, &part_type) {
                    self.part_types.insert(id.clone(), kind.clone());
                }
                let mut out: Vec<Value> = Vec::new();
                if part_type.as_deref() == Some("step-finish") {
                    if let Some(usage) = parse_step_finish_tokens(&part) {
                        for index in 0..4 {
                            self.usage[index] += usage[index];
                        }
                        out.push(json!({
                            "kind": "usage",
                            "usage": {
                                "input": self.usage[0],
                                "output": self.usage[1],
                                "cacheRead": self.usage[2],
                                "cacheWrite": self.usage[3],
                            }
                        }));
                    }
                }
                match (part_type.as_deref(), &part_id) {
                    (Some("text"), Some(id)) => {
                        let text = str_field(&part, "text").unwrap_or_default();
                        if set_part(&mut self.text_parts, id, text) {
                            out.push(json!({"kind": "text", "text": joined_parts(&self.text_parts)}));
                        }
                    }
                    (Some("reasoning"), Some(id)) => {
                        let text = str_field(&part, "text").unwrap_or_default();
                        if set_part(&mut self.reasoning_parts, id, text) {
                            out.push(json!({
                                "kind": "reasoning",
                                "text": joined_parts(&self.reasoning_parts),
                            }));
                        }
                    }
                    (Some("tool"), _) => {
                        out.push(tool_event(&part, "tool"));
                    }
                    _ => {}
                }
                out
            }
            "message.part.delta" => {
                let Some(message_id) = str_field(props, "messageID") else {
                    return Vec::new();
                };
                if !self.assistant_ids.contains(&message_id) {
                    return Vec::new();
                }
                if str_field(props, "field").as_deref() != Some("text") {
                    return Vec::new();
                }
                let (Some(part_id), Some(delta)) =
                    (str_field(props, "partID"), str_field(props, "delta"))
                else {
                    return Vec::new();
                };
                match self.part_types.get(&part_id).map(String::as_str) {
                    Some("text") => {
                        let current = self
                            .text_parts
                            .iter()
                            .find(|(key, _)| key == &part_id)
                            .map(|(_, value)| value.clone())
                            .unwrap_or_default();
                        set_part(&mut self.text_parts, &part_id, format!("{current}{delta}"));
                        vec![json!({"kind": "text", "text": joined_parts(&self.text_parts)})]
                    }
                    Some("reasoning") => {
                        let current = self
                            .reasoning_parts
                            .iter()
                            .find(|(key, _)| key == &part_id)
                            .map(|(_, value)| value.clone())
                            .unwrap_or_default();
                        set_part(
                            &mut self.reasoning_parts,
                            &part_id,
                            format!("{current}{delta}"),
                        );
                        vec![json!({
                            "kind": "reasoning",
                            "text": joined_parts(&self.reasoning_parts),
                        })]
                    }
                    _ => Vec::new(),
                }
            }
            _ => Vec::new(),
        }
    }

    fn apply_v2(&mut self, event: &Value) -> Vec<Value> {
        let empty = Value::Null;
        let data = obj_get(event, "data")
            .or_else(|| obj_get(event, "properties"))
            .unwrap_or(&empty);
        if let Some(session_id) = str_field(data, "sessionID") {
            if session_id != self.session_id {
                return Vec::new();
            }
        }
        let event_type = str_field(event, "type").unwrap_or_default();
        if ["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"]
            .contains(&event_type.as_str())
        {
            if str_field(data, "sessionID").as_deref() == Some(self.session_id.as_str()) {
                return self.idle_event();
            }
            return Vec::new();
        }
        if event_type == "permission.asked" {
            return self.permission_event(parse_permission_v2(data));
        }
        let Some(mid) = str_field(data, "assistantMessageID") else {
            return Vec::new();
        };
        if event_type == "session.step.started" || event_type == "session.text.started" {
            self.assistant_ids.insert(mid);
            return Vec::new();
        }
        if !self.assistant_ids.contains(&mid) {
            return Vec::new();
        }
        if event_type == "session.text.delta" {
            if let Some(delta) = str_field(data, "delta") {
                let ordinal = obj_get(data, "ordinal").and_then(Value::as_i64).unwrap_or(0);
                let key = format!("{mid}:{ordinal}");
                let current = self
                    .text_parts
                    .iter()
                    .find(|(existing, _)| existing == &key)
                    .map(|(_, value)| value.clone())
                    .unwrap_or_default();
                set_part(&mut self.text_parts, &key, format!("{current}{delta}"));
                return vec![json!({"kind": "text", "text": joined_parts(&self.text_parts)})];
            }
            return Vec::new();
        }
        if event_type.contains("reasoning") && event_type.contains("delta") {
            if let Some(delta) = str_field(data, "delta") {
                let current = self
                    .reasoning_parts
                    .iter()
                    .find(|(existing, _)| existing == &mid)
                    .map(|(_, value)| value.clone())
                    .unwrap_or_default();
                set_part(&mut self.reasoning_parts, &mid, format!("{current}{delta}"));
                return vec![json!({
                    "kind": "reasoning",
                    "text": joined_parts(&self.reasoning_parts),
                })];
            }
        }
        Vec::new()
    }
}

fn root_entries(payload: &Value) -> Vec<Value> {
    match payload {
        Value::Array(items) => items.clone(),
        _ => match obj_get(payload, "data") {
            Some(Value::Array(items)) => items.clone(),
            _ => Vec::new(),
        },
    }
}

fn text_parts_join(parts_value: Option<&Value>, text_key: &str) -> String {
    let Some(Value::Array(parts)) = parts_value else {
        return String::new();
    };
    parts
        .iter()
        .filter_map(|part| {
            if str_field(part, "type").as_deref() == Some("text") {
                str_field(part, text_key).filter(|text| !text.is_empty())
            } else {
                None
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

/// Normalizes a messages payload (v1 array-of-{info,parts} or v2
/// envelope entries) into snapshots plus id lists for the poll loop.
pub fn normalize_messages(
    payload: &Value,
    v2: bool,
    exclude_assistant_id: Option<&str>,
    since_created_ms: Option<i64>,
) -> Value {
    let entries = root_entries(payload);
    let mut snapshots: Vec<Value> = Vec::new();
    let mut assistant_ids: Vec<String> = Vec::new();
    let mut message_ids: Vec<String> = Vec::new();
    if v2 {
        let mut last_assistant: Option<Value> = None;
        for entry in &entries {
            if let Some(id) = str_field(entry, "id") {
                message_ids.push(id);
            }
        }
        let mut assistants: Vec<Value> = entries
            .iter()
            .filter(|entry| str_field(entry, "type").as_deref() == Some("assistant"))
            .cloned()
            .collect();
        for entry in &assistants {
            if str_field(entry, "id").is_some() {
                let created = entry_time(entry);
                let best_time = last_assistant.as_ref().map(entry_time).unwrap_or(i64::MIN);
                if created >= best_time {
                    last_assistant = Some(entry.clone());
                }
            }
        }
        assistants.retain(|entry| {
            if let Some(exclude) = exclude_assistant_id {
                if str_field(entry, "id").as_deref() == Some(exclude) {
                    return false;
                }
            }
            if let Some(since) = since_created_ms {
                let created = obj_get(entry, "time")
                    .and_then(|time| obj_get(time, "created"))
                    .and_then(Value::as_i64);
                if let Some(created) = created {
                    if created < since {
                        return false;
                    }
                }
            }
            true
        });
        assistants.sort_by_key(entry_time);
        for entry in &assistants {
            if let Some(id) = str_field(entry, "id") {
                assistant_ids.push(id.clone());
            }
            let text = text_parts_join(obj_get(entry, "content"), "text");
            let mut tools: Vec<Value> = Vec::new();
            if let Some(Value::Array(content)) = obj_get(entry, "content") {
                for part in content {
                    if str_field(part, "type").as_deref() != Some("tool") {
                        continue;
                    }
                    let tool = match tool_event(part, "name") {
                        Value::Object(map) => map
                            .get("tool")
                            .and_then(Value::as_object)
                            .cloned()
                            .unwrap_or_default(),
                        _ => Map::new(),
                    };
                    tools.push(Value::Object(tool));
                }
            }
            let last_created = entry_time(entry);
            let has_idle_after = entries
                .iter()
                .any(|candidate| {
                    str_field(candidate, "type").as_deref() == Some("idle")
                        && entry_time(candidate) >= last_created
                });
            let mut snapshot = json!({
                "found": true,
                "text": text,
                "tools": tools,
                "completed": has_idle_after,
            });
            if let Some(id) = str_field(entry, "id") {
                snapshot["assistantId"] = json!(id);
            }
            snapshots.push(snapshot);
        }
        return json!({
            "snapshots": snapshots,
            "assistantIds": assistant_ids,
            "lastAssistantId": last_assistant.and_then(|entry| str_field(&entry, "id")),
            "messageIds": message_ids,
        });
    }
    let mut last_assistant_id: Option<String> = None;
    for entry in &entries {
        let info = obj_get(entry, "info").cloned().unwrap_or(Value::Null);
        if let Some(id) = str_field(entry, "id").or_else(|| str_field(&info, "id")) {
            message_ids.push(id);
        }
        if str_field(&info, "role").as_deref() != Some("assistant") {
            continue;
        }
        if let Some(id) = str_field(&info, "id") {
            last_assistant_id = Some(id);
        }
    }
    for entry in &entries {
        let info = obj_get(entry, "info").cloned().unwrap_or(Value::Null);
        if str_field(&info, "role").as_deref() != Some("assistant") {
            continue;
        }
        let info_id = str_field(&info, "id");
        if let (Some(exclude), Some(id)) = (exclude_assistant_id, &info_id) {
            if exclude == id {
                continue;
            }
        }
        if let Some(since) = since_created_ms {
            let created = obj_get(&info, "time")
                .and_then(|time| obj_get(time, "created"))
                .and_then(Value::as_i64);
            if let Some(created) = created {
                if created < since {
                    continue;
                }
            }
        }
        if let Some(id) = &info_id {
            assistant_ids.push(id.clone());
        }
        let text = text_parts_join(obj_get(entry, "parts"), "text");
        let mut tools: Vec<Value> = Vec::new();
        if let Some(Value::Array(parts)) = obj_get(entry, "parts") {
            for part in parts {
                if str_field(part, "type").as_deref() != Some("tool") {
                    continue;
                }
                if let Value::Object(map) = tool_event(part, "tool") {
                    if let Some(Value::Object(tool)) = map.get("tool") {
                        tools.push(Value::Object(tool.clone()));
                    }
                }
            }
        }
        let completed = obj_get(&info, "time")
            .and_then(|time| obj_get(time, "completed"))
            .filter(|value| !value.is_null())
            .is_some();
        let mut snapshot = json!({
            "found": true,
            "text": text,
            "tools": tools,
            "completed": completed,
        });
        if let Some(id) = &info_id {
            snapshot["assistantId"] = json!(id);
        }
        snapshots.push(snapshot);
    }
    json!({
        "snapshots": snapshots,
        "assistantIds": assistant_ids,
        "lastAssistantId": last_assistant_id,
        "messageIds": message_ids,
    })
}

fn entry_time(entry: &Value) -> i64 {
    obj_get(entry, "time")
        .and_then(|time| obj_get(time, "created"))
        .and_then(Value::as_i64)
        .unwrap_or(0)
}

/// Assistant text from a blocking message POST response (data-wrapped
/// or bare {parts:[...]}).
pub fn extract_assistant_text(payload: &Value) -> String {
    let root = obj_get(payload, "data").unwrap_or(payload);
    text_parts_join(obj_get(root, "parts"), "text")
}

/// Whether a session-status payload reports the session idle
/// (None = unknown shape).
pub fn session_idle_value(payload: &Value, session_id: &str, v2: bool) -> Option<bool> {
    if v2 {
        let data = obj_get(payload, "data")?;
        let map = data.as_object()?;
        return Some(!map.contains_key(session_id));
    }
    let entry = obj_get(payload, session_id)?;
    let entry_type = str_field(entry, "type")?;
    Some(entry_type == "idle")
}

fn payload_error(payload: &Value) -> Option<String> {
    let data_error = obj_get(payload, "data").and_then(|data| obj_get(data, "error"));
    let err = obj_get(payload, "error").or(data_error)?;
    if let Some(message) = str_field(err, "message") {
        return Some(message);
    }
    let inner = obj_get(err, "data")?;
    str_field(inner, "message")
}
// ---------------------------------------------------------------------------
// Catalog and session-create normalization (source provider-opencode
// status.ts settleOpenCode2Catalog + catalog parsers): the server
// fetches and parses serve catalogs; the client keeps the picker.
// ---------------------------------------------------------------------------

fn variant_ids(variants: Option<&Value>) -> Vec<String> {
    let Some(Value::Array(items)) = variants else {
        return Vec::new();
    };
    let mut ids = Vec::new();
    for item in items {
        if let Some(text) = item.as_str() {
            if !text.is_empty() {
                ids.push(text.to_string());
            }
        } else if let Some(id) = str_field(item, "id") {
            if !id.is_empty() {
                ids.push(id);
            }
        }
    }
    ids
}

fn title_case_slug(value: &str) -> String {
    value
        .split(['-', '_', '/'])
        .filter(|segment| !segment.is_empty())
        .map(|segment| {
            let mut chars = segment.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn reasoning_variant_label(value: &str) -> String {
    if value == "xhigh" {
        "Extra High".to_string()
    } else {
        title_case_slug(value)
    }
}

fn infer_default_variant(provider_id: &str, variants: &[String]) -> Option<String> {
    if variants.len() == 1 {
        return variants.first().cloned();
    }
    if provider_id == "anthropic" || provider_id.starts_with("google") {
        return if variants.iter().any(|v| v == "high") {
            Some("high".to_string())
        } else {
            None
        };
    }
    if ["openai", "opencode", "opencode-go"].contains(&provider_id) {
        if variants.iter().any(|v| v == "medium") {
            return Some("medium".to_string());
        }
        if variants.iter().any(|v| v == "high") {
            return Some("high".to_string());
        }
    }
    None
}

fn variant_descriptors(provider_id: &str, variants: &[String]) -> Value {
    if variants.is_empty() {
        return json!([]);
    }
    let inferred = infer_default_variant(provider_id, variants);
    let mut options: Vec<Value> = vec![json!({"id": "default", "label": "Default"})];
    for variant in variants {
        let mut option = json!({
            "id": variant,
            "label": reasoning_variant_label(variant),
        });
        if inferred.as_deref() == Some(variant.as_str()) {
            option["isDefault"] = json!(true);
        }
        options.push(option);
    }
    json!([{
        "id": "variant",
        "label": "Reasoning",
        "type": "select",
        "options": options,
        "currentValue": "default",
    }])
}

fn catalog_flags_into(model: &Value, out: &mut Map<String, Value>) {
    if obj_get(model, "isDefault").and_then(Value::as_bool) == Some(true) {
        out.insert("isDefault".to_string(), json!(true));
    }
    if let Some(badge) = str_field(model, "badge") {
        if !badge.is_empty() {
            out.insert("badge".to_string(), json!(badge));
        }
    }
    if obj_get(model, "isLegacy").and_then(Value::as_bool) == Some(true) {
        out.insert("isLegacy".to_string(), json!(true));
    }
    if obj_get(model, "isUnavailable").and_then(Value::as_bool) == Some(true) {
        out.insert("isUnavailable".to_string(), json!(true));
    }
    if obj_get(model, "supportsTextGeneration").and_then(Value::as_bool) == Some(false) {
        out.insert("supportsTextGeneration".to_string(), json!(false));
    }
}

fn catalog_model(
    model_id_key: &str,
    model: &Value,
    provider_id: &str,
) -> Value {
    let empty = Value::Null;
    let model_obj = model.as_object().map(|map| Value::Object(map.clone())).unwrap_or(empty);
    let model_id = str_field(&model_obj, "id").unwrap_or_else(|| model_id_key.to_string());
    let label = str_field(&model_obj, "name")
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| model_id_key.to_string());
    let variants = variant_ids(obj_get(&model_obj, "variants"));
    let mut out = Map::new();
    out.insert("id".to_string(), json!(model_id));
    out.insert("label".to_string(), json!(label));
    if !variants.is_empty() {
        let mut efforts: Vec<Value> = vec![json!("default")];
        efforts.extend(variants.iter().map(|v| json!(v)));
        out.insert("efforts".to_string(), Value::Array(efforts));
        out.insert(
            "descriptors".to_string(),
            variant_descriptors(provider_id, &variants),
        );
    }
    let limit_ctx = obj_get(&model_obj, "limit")
        .and_then(|limit| obj_get(limit, "context"))
        .and_then(Value::as_f64)
        .filter(|n| *n > 0.0);
    if let Some(ctx) = limit_ctx {
        out.insert("contextWindow".to_string(), json!(ctx));
    }
    if let Some(threshold) = obj_get(&model_obj, "autoCompactThreshold")
        .and_then(Value::as_f64)
        .filter(|n| *n > 0.0)
    {
        out.insert("autoCompactThreshold".to_string(), json!(threshold));
    }
    catalog_flags_into(&model_obj, &mut out);
    Value::Object(out)
}

/// /config/providers + /provider shapes -> client ModelCatalog JSON.
pub fn normalize_catalog_v1(payload: &Value) -> Value {
    let all_raw: Vec<Value> = match obj_get(payload, "all") {
        Some(Value::Array(items)) => items.clone(),
        _ => match obj_get(payload, "providers") {
            Some(Value::Array(items)) => items.clone(),
            _ => Vec::new(),
        },
    };
    let connected_raw: Vec<String> = match obj_get(payload, "connected") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    };
    let connected: Vec<String> = if !connected_raw.is_empty() {
        connected_raw
    } else {
        all_raw
            .iter()
            .filter_map(|entry| str_field(entry, "id"))
            .collect()
    };
    let connected_set: std::collections::HashSet<String> =
        connected.iter().cloned().collect();
    let mut providers: Vec<Value> = Vec::new();
    for entry in &all_raw {
        let Some(provider_id) = str_field(entry, "id") else {
            continue;
        };
        if !connected_set.contains(&provider_id) {
            continue;
        }
        let mut models: Vec<Value> = Vec::new();
        if let Some(models_obj) = obj_get(entry, "models").and_then(Value::as_object) {
            for (model_id, model_value) in models_obj {
                models.push(catalog_model(model_id, model_value, &provider_id));
            }
        }
        providers.push(json!({
            "id": provider_id,
            "name": str_field(entry, "name").filter(|name| !name.is_empty()).unwrap_or_else(|| provider_id.clone()),
            "models": models,
        }));
    }
    let mut defaults = Map::new();
    if let Some(raw_defaults) = obj_get(payload, "default").and_then(Value::as_object) {
        for (key, value) in raw_defaults {
            if let Some(text) = value.as_str() {
                defaults.insert(key.clone(), json!(text));
            }
        }
    }
    json!({
        "providers": providers,
        "connected": connected,
        "defaults": Value::Object(defaults),
    })
}

/// v2 model list payload -> ProviderEntry-shaped array.
pub fn normalize_model_list_v2(payload: &Value, provider_names: &HashMap<String, String>) -> Value {
    let arr: Vec<Value> = match obj_get(payload, "data") {
        Some(Value::Array(items)) => items.clone(),
        _ => match payload {
            Value::Array(items) => items.clone(),
            _ => Vec::new(),
        },
    };
    let mut order: Vec<String> = Vec::new();
    let mut by_provider: HashMap<String, Vec<Value>> = HashMap::new();
    for entry in &arr {
        let Some(provider_id) = str_field(entry, "providerID") else {
            continue;
        };
        let Some(model_id) = str_field(entry, "modelID").or_else(|| str_field(entry, "id")) else {
            continue;
        };
        if !by_provider.contains_key(&provider_id) {
            order.push(provider_id.clone());
            by_provider.insert(provider_id.clone(), Vec::new());
        }
        // catalog_model keys label off name/id; v2 uses modelID as key.
        let mut models = by_provider.remove(&provider_id).unwrap_or_default();
        models.push(catalog_model(&model_id, entry, &provider_id));
        by_provider.insert(provider_id, models);
    }
    let providers: Vec<Value> = order
        .iter()
        .map(|provider_id| {
            json!({
                "id": provider_id,
                "name": provider_names.get(provider_id).cloned().unwrap_or_else(|| provider_id.clone()),
                "models": by_provider.get(provider_id).cloned().unwrap_or_default(),
            })
        })
        .collect();
    Value::Array(providers)
}

/// Session id from a create response (direct or data-wrapped).
pub fn extract_session_id(payload: &Value) -> Option<String> {
    if let Some(id) = str_field(payload, "id") {
        if !id.is_empty() {
            return Some(id);
        }
    }
    let wrapped = obj_get(payload, "data")?;
    str_field(wrapped, "id").filter(|id| !id.is_empty())
}

fn catalog_fingerprint(providers: &Value) -> String {
    let mut ids: Vec<String> = Vec::new();
    if let Some(list) = providers.as_array() {
        for provider in list {
            if let Some(models) = obj_get(provider, "models").and_then(Value::as_array) {
                for model in models {
                    ids.push(format!(
                        "{}/{}",
                        str_field(provider, "id").unwrap_or_default(),
                        str_field(model, "id").unwrap_or_default()
                    ));
                }
            }
        }
    }
    ids.sort();
    ids.join("\n")
}

impl OpenCodeRegistry {
    /// Full catalog settle + parse (source settleOpenCode2Catalog).
    pub fn fetch_catalog(&self, inst: &ServeInstance, v2: bool) -> Result<Value, String> {
        if !v2 {
            let payload = self.fetch_payload(inst, "/config/providers")?;
            let catalog = normalize_catalog_v1(&payload);
            let empty = catalog
                .get("providers")
                .and_then(Value::as_array)
                .map(|list| list.is_empty())
                .unwrap_or(true);
            if empty {
                let payload = self.fetch_payload(inst, "/provider")?;
                return Ok(normalize_catalog_v1(&payload));
            }
            return Ok(catalog);
        }
        let names_empty: HashMap<String, String> = HashMap::new();
        let fetch_models = |names: &HashMap<String, String>| -> Result<Value, String> {
            let payload = self.fetch_payload(inst, "/api/model")?;
            Ok(normalize_model_list_v2(&payload, names))
        };
        let mut providers = fetch_models(&names_empty)?;
        for _ in 0..20 {
            let empty = providers.as_array().map(|list| list.is_empty()).unwrap_or(true);
            if !empty {
                break;
            }
            std::thread::sleep(Duration::from_millis(500));
            providers = fetch_models(&names_empty)?;
        }
        if providers.as_array().map(|list| list.is_empty()).unwrap_or(true) {
            return Err("v2 model list is empty".to_string());
        }
        let providers_activating = |list: &Value| -> bool {
            let Some(arr) = list.as_array() else {
                return false;
            };
            if !(arr.len() == 1
                && str_field(&arr[0], "id").as_deref() == Some("opencode")
                && obj_get(&arr[0], "models")
                    .and_then(Value::as_array)
                    .map(|models| models.len() > 30)
                    .unwrap_or(false))
            {
                return false;
            }
            match self.fetch_payload(inst, "/api/provider") {
                Ok(payload) => {
                    let data = match obj_get(&payload, "data") {
                        Some(Value::Array(items)) => items.clone(),
                        _ => Vec::new(),
                    };
                    !data
                        .iter()
                        .any(|entry| str_field(entry, "activation").as_deref() == Some("enabled"))
                }
                Err(_) => false,
            }
        };
        let mut prev_fp = catalog_fingerprint(&providers);
        for _ in 0..20 {
            let still_cold = providers_activating(&providers);
            std::thread::sleep(Duration::from_millis(500));
            if let Ok(next) = fetch_models(&names_empty) {
                let next_empty = next.as_array().map(|list| list.is_empty()).unwrap_or(true);
                if !next_empty {
                    let next_fp = catalog_fingerprint(&next);
                    providers = next;
                    if !still_cold && next_fp == prev_fp {
                        break;
                    }
                    prev_fp = next_fp;
                }
            }
        }
        // Sub-provider display names (original subProviderLabelFor).
        if let Ok(payload) = self.fetch_payload(inst, "/api/provider") {
            let mut names: HashMap<String, String> = HashMap::new();
            if let Some(Value::Array(arr)) = obj_get(&payload, "data") {
                for entry in arr {
                    if let (Some(id), Some(name)) = (str_field(entry, "id"), str_field(entry, "name")) {
                        if !name.is_empty() {
                            names.insert(id, name);
                        }
                    }
                }
            }
            if !names.is_empty() {
                if let Ok(named) = fetch_models(&names) {
                    providers = named;
                }
            }
        }
        let mut defaults = Map::new();
        if let Ok(payload) = self.fetch_payload(inst, "/api/model/default") {
            if let Some(data) = obj_get(&payload, "data") {
                if let (Some(provider_id), Some(model_id)) =
                    (str_field(data, "providerID"), str_field(data, "modelID"))
                {
                    defaults.insert(provider_id, json!(model_id));
                }
            }
        }
        let connected: Vec<Value> = providers
            .as_array()
            .map(|list| {
                list.iter()
                    .filter_map(|entry| str_field(entry, "id"))
                    .map(|id| json!(id))
                    .collect()
            })
            .unwrap_or_default();
        Ok(json!({
            "providers": providers,
            "connected": connected,
            "defaults": Value::Object(defaults),
        }))
    }

    /// Creates a session and extracts its id server-side.
    pub fn create_session(
        &self,
        inst: &ServeInstance,
        v2: bool,
        title: &str,
        rules: &Value,
    ) -> Result<String, String> {
        let (path, body) = if v2 {
            ("/api/session", json!({"title": title, "permissions": rules}))
        } else {
            ("/session", json!({"title": title, "permission": rules}))
        };
        let (status, text) = self.request(inst, "POST", path, Some(&body), None)?;
        let parsed = serde_json::from_str::<Value>(&text).unwrap_or(Value::Null);
        if !(200..300).contains(&status) {
            return Err(payload_error(&parsed)
                .unwrap_or_else(|| format!("session create failed: HTTP {status}")));
        }
        extract_session_id(&parsed)
            .ok_or_else(|| "opencode session create returned no id".to_string())
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn major_parsing_and_auth_header() {
        assert_eq!(parse_major("opencode 1.2.3"), Some(1));
        assert_eq!(parse_major("2.0.0-dev.1"), Some(2));
        assert_eq!(parse_major("no version"), None);
        assert_eq!(
            basic_auth("pw"),
            format!("Basic {}", base64_encode(b"opencode:pw"))
        );
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
    }

    #[test]
    fn paths_are_validated() {
        assert!(validate_path("/session").is_ok());
        assert!(validate_path("session").is_err());
        assert!(validate_path("//evil.example/x").is_err());
        assert!(validate_path("/x://y").is_err());
    }
    #[test]
    fn sse_v1_normalizer_text_reasoning_and_permissions() {
        let mut n = SseNormalizer::new("s1", false);
        let ev = |text: &str| serde_json::from_str::<Value>(text).unwrap();
        let out = n.apply(&ev(r#"{"type":"message.updated","properties":{"sessionID":"s1","info":{"id":"m1","role":"assistant"}}}"#));
        assert!(out.is_empty());
        n.apply(&ev(r#"{"type":"message.part.updated","properties":{"sessionID":"s1","part":{"id":"p1","messageID":"m1","type":"text","text":""}}}"#));
        let out = n.apply(&ev(r#"{"type":"message.part.delta","properties":{"sessionID":"s1","messageID":"m1","partID":"p1","field":"text","delta":"Hel"}}"#));
        assert_eq!(out.last().unwrap()["text"], "Hel");
        let out = n.apply(&ev(r#"{"type":"message.part.delta","properties":{"sessionID":"s1","messageID":"m1","partID":"p1","field":"text","delta":"lo"}}"#));
        assert_eq!(out.last().unwrap()["text"], "Hello");
        // Other-session events are ignored.
        let out = n.apply(&ev(r#"{"type":"message.part.updated","properties":{"sessionID":"other","part":{"id":"p2","messageID":"m1","type":"text","text":"SKIP"}}}"#));
        assert!(out.is_empty());
        // Reasoning deltas never leak into text.
        let mut rs = SseNormalizer::new("s1", false);
        rs.apply(&ev(r#"{"type":"message.updated","properties":{"sessionID":"s1","info":{"id":"m9","role":"assistant"}}}"#));
        rs.apply(&ev(r#"{"type":"message.part.updated","properties":{"sessionID":"s1","part":{"id":"rp1","messageID":"m9","type":"reasoning","text":""}}}"#));
        let out = rs.apply(&ev(r#"{"type":"message.part.delta","properties":{"sessionID":"s1","messageID":"m9","partID":"rp1","field":"text","delta":"secret thinking"}}"#));
        assert_eq!(out.last().unwrap()["kind"], "reasoning");
        assert_eq!(out.last().unwrap()["text"], "secret thinking");
        // Permission dedupe.
        let perm = ev(r#"{"type":"permission.asked","properties":{"id":"per_1","sessionID":"s1","permission":"bash","patterns":["ls"]}}"#);
        let first = n.apply(&perm);
        assert_eq!(first.len(), 1);
        assert_eq!(first[0]["request"]["permission"], "bash");
        assert!(n.apply(&perm).is_empty());
        // Idle transition emitted once.
        let idle = n.apply(&ev(r#"{"type":"session.idle","properties":{"sessionID":"s1"}}"#));
        assert_eq!(idle, vec![json!({"kind": "idle"})]);
        assert!(n.apply(&ev(r#"{"type":"session.idle","properties":{"sessionID":"s1"}}"#)).is_empty());
    }

    #[test]
    fn messages_v1_snapshots_baseline_and_filters() {
        let payload = json!({"data": [
            {"info": {"role": "user"}, "parts": [{"type": "text", "text": "hi"}]},
            {"info": {"role": "assistant", "id": "a1", "time": {"created": 1000}}, "parts": [
                {"type": "text", "text": "prev partial"},
            ]},
            {"info": {"role": "assistant", "id": "a2", "time": {"created": 6000, "completed": 7000}}, "parts": [
                {"type": "text", "text": "final"},
                {"type": "tool", "id": "prt1", "tool": "bash", "state": {"status": "running", "input": {"command": "ls"}}},
            ]},
        ]});
        let all = normalize_messages(&payload, false, None, None);
        assert_eq!(all["lastAssistantId"], "a2");
        let snaps = all["snapshots"].as_array().unwrap();
        assert_eq!(snaps.len(), 2);
        assert_eq!(snaps[1]["text"], "final");
        assert_eq!(snaps[1]["completed"], true);
        assert_eq!(snaps[1]["tools"][0]["label"], "bash");
        assert_eq!(snaps[1]["tools"][0]["detail"], "ls");
        let excluded = normalize_messages(&payload, false, Some("a1"), None);
        assert_eq!(excluded["snapshots"].as_array().unwrap().len(), 1);
        let since = normalize_messages(&payload, false, None, Some(5000));
        assert_eq!(since["snapshots"].as_array().unwrap().len(), 1);
        assert_eq!(extract_assistant_text(&json!({"data": {"parts": [{"type": "text", "text": "hi"}]}})), "hi");
        assert_eq!(extract_assistant_text(&json!({"parts": [{"type": "text", "text": "yo"}]})), "yo");
    }

    #[test]
    fn messages_v2_snapshots_and_idle_predicates() {
        let payload = json!({"data": [
            {"id": "e2", "type": "idle", "time": {"created": 50}},
            {"id": "a2", "type": "assistant", "time": {"created": 40, "completed": 45}, "content": [
                {"type": "reasoning", "text": ""},
                {"type": "text", "text": "final answer"},
                {"type": "tool", "id": "c1", "name": "bash", "state": {"status": "completed"}},
            ]},
            {"id": "a1", "type": "assistant", "time": {"created": 10, "completed": 20}, "content": [
                {"type": "tool", "id": "c0", "name": "read", "state": {"status": "completed"}},
            ]},
        ]});
        let normalized = normalize_messages(&payload, true, None, None);
        assert_eq!(normalized["lastAssistantId"], "a2");
        let snaps = normalized["snapshots"].as_array().unwrap();
        let last = snaps.last().unwrap();
        assert_eq!(last["text"], "final answer");
        assert_eq!(last["completed"], true);
        assert_eq!(last["tools"][0]["label"], "bash");
        assert_eq!(
            parse_permission_v2(&json!({"id": "per_1", "sessionID": "s1", "action": "edit", "resources": ["probe-x.txt"]})).unwrap(),
            json!({"id": "per_1", "sessionID": "s1", "permission": "edit", "patterns": ["probe-x.txt"]})
        );
        assert_eq!(session_idle_value(&json!({"s1": {"type": "idle"}}), "s1", false), Some(true));
        assert_eq!(session_idle_value(&json!({"data": {}}), "s1", true), Some(true));
        assert_eq!(session_idle_value(&json!({"data": {"s1": {"type": "busy"}}}), "s1", true), Some(false));
        assert_eq!(session_idle_value(&json!({}), "s1", false), None);
    }

    #[test]
    fn sse_v2_normalizer_text_and_idle() {
        let mut n = SseNormalizer::new("s1", true);
        let ev = |text: &str| serde_json::from_str::<Value>(text).unwrap();
        n.apply(&ev(r#"{"type":"session.text.started","data":{"sessionID":"s1","assistantMessageID":"m1"}}"#));
        let out = n.apply(&ev(r#"{"type":"session.text.delta","data":{"sessionID":"s1","assistantMessageID":"m1","ordinal":0,"delta":"Hi"}}"#));
        assert_eq!(out.last().unwrap()["text"], "Hi");
        let out = n.apply(&ev(r#"{"type":"session.execution.succeeded","data":{"sessionID":"s1"}}"#));
        assert_eq!(out, vec![json!({"kind": "idle"})]);
    }
    #[test]
    fn catalog_v1_parses_connected_and_defaults() {
        let payload = json!({
            "all": [
                {"id": "opencode", "name": "OpenCode", "models": {
                    "big-pickle": {"id": "big-pickle", "name": "Big Pickle"},
                    "plain": {},
                }},
                {"id": "xai", "name": "SpaceXSI", "models": {"grok": {"id": "grok", "name": "Grok"}}},
            ],
            "connected": ["opencode"],
            "default": {"opencode": "big-pickle"},
        });
        let catalog = normalize_catalog_v1(&payload);
        assert_eq!(catalog["connected"], json!(["opencode"]));
        assert_eq!(catalog["providers"][0]["models"][0]["label"], "Big Pickle");
        assert_eq!(catalog["providers"][0]["models"][1]["id"], "plain");
        assert_eq!(catalog["defaults"]["opencode"], "big-pickle");
        assert_eq!(catalog["providers"].as_array().unwrap().len(), 1);
        let from_config = normalize_catalog_v1(&json!({
            "providers": [{"id": "opencode", "name": "OpenCode", "models": {"big-pickle": {"id": "big-pickle", "name": "Big Pickle"}}}],
            "default": {"opencode": "big-pickle"},
        }));
        assert_eq!(from_config["providers"][0]["models"][0]["label"], "Big Pickle");
    }

    #[test]
    fn catalog_v2_list_variants_and_session_ids() {
        let names: HashMap<String, String> = HashMap::new();
        let list = normalize_model_list_v2(
            &json!({"data": [
                {"modelID": "big-pickle", "providerID": "opencode", "name": "Big Pickle"},
                {"id": "other-1", "providerID": "opencode"},
                {"modelID": "grok-1", "providerID": "xai", "name": "Grok"},
            ]}),
            &names,
        );
        assert_eq!(list[0]["id"], "opencode");
        assert_eq!(list[0]["models"][0]["label"], "Big Pickle");
        assert_eq!(list[0]["models"][1]["label"], "other-1");
        assert_eq!(list[1]["id"], "xai");
        let with_variants = normalize_model_list_v2(
            &json!({"data": [
                {"providerID": "opencode", "modelID": "m1", "name": "Model One", "variants": [{"id": "low"}, {"id": "medium"}, {"id": "high"}, {"id": "xhigh"}]},
                {"providerID": "opencode", "modelID": "m2", "name": "Model Two", "variants": []},
            ]}),
            &names,
        );
        assert_eq!(
            with_variants[0]["models"][0]["efforts"],
            json!(["default", "low", "medium", "high", "xhigh"])
        );
        assert!(with_variants[0]["models"][1].get("efforts").is_none());
        let descriptors = with_variants[0]["models"][0]["descriptors"].as_array().unwrap();
        assert_eq!(descriptors[0]["id"], "variant");
        assert_eq!(extract_session_id(&json!({"id": "ses-1"})).as_deref(), Some("ses-1"));
        assert_eq!(
            extract_session_id(&json!({"data": {"id": "ses-2"}})).as_deref(),
            Some("ses-2")
        );
        assert_eq!(extract_session_id(&json!({})), None);
    }}
