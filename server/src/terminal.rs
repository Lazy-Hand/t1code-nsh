//! PTY sessions owned by the environment server. The source's terminal
//! Manager (apps/server/src/terminal/Manager.ts) owns the shells for the same
//! reason: a client that comes and goes (or a second client) reattaches to the
//! same session instead of spawning another.

use std::collections::HashMap;
use std::collections::VecDeque;
use std::fs::File;
use std::io::{Read, Write};
use std::os::fd::{AsRawFd, FromRawFd, IntoRawFd};
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use nix::pty::{openpty, Winsize};
use serde_json::{json, Value};

/// Bytes kept for a reattach (the broker kept 512 KB).
pub const MAX_SCROLLBACK: usize = 512 * 1024;

/// The terminal id clients get when they do not choose one (contracts
/// DEFAULT_TERMINAL_ID). Terminal ids are client-chosen; the server
/// never allocates them.
pub const DEFAULT_TERMINAL_ID: &str = "term-1";

/// The (threadId, terminalId) a session key names. Drawer keys are
/// "drawer:<threadId>:<terminalId>"; every other surface names itself
/// for both, so its snapshot ids stay stable.
pub fn ids_for_key(key: &str) -> (String, String) {
    if let Some(rest) = key.strip_prefix("drawer:") {
        let mut parts = rest.splitn(2, ':');
        let thread = parts.next().unwrap_or("");
        let term = parts.next().unwrap_or("");
        if !thread.is_empty() {
            return (
                thread.to_string(),
                if term.is_empty() {
                    DEFAULT_TERMINAL_ID.to_string()
                } else {
                    term.to_string()
                },
            );
        }
    }
    (key.to_string(), key.to_string())
}

/// The registry key for a (threadId, terminalId) pair. A terminalId that
/// is itself a full session key (the NSH pane passes its sessionKey)
/// names the session directly.
pub fn registry_key_for(thread_id: &str, terminal_id: &str) -> String {
    if terminal_id.contains(':') {
        terminal_id.to_string()
    } else {
        format!("drawer:{thread_id}:{terminal_id}")
    }
}

/// An in-flight split write (bracketed paste or plain), owned by one
/// connection (Manager activePastes, reduced to the one-viewer case).
struct PasteState {
    owner: String,
    bracketed: bool,
    trailing: String,
}

/// What a client sees of a session.
#[derive(Clone, Debug)]
pub struct TerminalSnapshot {
    pub seq: u64,
    pub data: String,
    pub exited: bool,
    pub exit_code: Option<i32>,
}

pub struct TerminalSession {
    pub id: String,
    pub key: String,
    /// Working directory the shell started in (snapshot cwd).
    pub cwd: Option<PathBuf>,
    pub thread_id: String,
    pub terminal_id: String,
    generation: AtomicU64,
    events: Mutex<VecDeque<(u64, Value)>>,
    next_event: AtomicU64,
    paste: Mutex<Option<PasteState>>,
    master: Arc<File>,
    child: Mutex<Child>,
    pub pid: u32,
    cols: AtomicU32,
    rows: AtomicU32,
    buffer: Mutex<VecDeque<u8>>,
    /// Bytes ever received; the client asks for what follows its own mark.
    total: AtomicU64,
    exited: AtomicBool,
    exit_code: Mutex<Option<i32>>,
    /// Wakes the sockets streaming this session when output arrives.
    notify: tokio::sync::Notify,
}

impl TerminalSession {
    /// Writes input to the shell (a pty write can wait on the program).
    pub fn write_input(&self, data: &str) -> std::io::Result<()> {
        let mut file = &*self.master;
        file.write_all(data.as_bytes())?;
        file.flush()
    }

    /// The current PTY grid (cols, rows) for attach snapshots.
    pub fn grid(&self) -> (u32, u32) {
        (
            self.cols.load(Ordering::Relaxed),
            self.rows.load(Ordering::Relaxed),
        )
    }

    /// The current session generation (rotates on clear, as in the
    /// source's resetSessionGeneration).
    pub fn generation_string(&self) -> String {
        self.generation.load(Ordering::Relaxed).to_string()
    }

    fn push_event(&self, mut event: Value) {
        if event.get("sequence").is_none() {
            event["sequence"] = json!(self.total.load(Ordering::Relaxed));
        }
        let id = self.next_event.fetch_add(1, Ordering::Relaxed);
        let mut events = self
            .events
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        events.push_back((id, event));
        while events.len() > 1024 {
            events.pop_front();
        }
        drop(events);
        self.notify.notify_waiters();
        self.notify.notify_one();
    }

    /// Lifecycle events (cleared/activity/closed) past a stream cursor.
    pub fn events_after(&self, after: u64) -> Vec<(u64, Value)> {
        let events = self
            .events
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        events
            .iter()
            .filter(|(id, _)| *id > after)
            .cloned()
            .collect()
    }

    pub fn last_event_id(&self) -> u64 {
        self.next_event.load(Ordering::Relaxed).saturating_sub(1)
    }

    fn push_activity(&self) {
        let (cols, rows) = self.grid();
        self.push_event(json!({
            "type": "activity",
            "threadId": self.thread_id,
            "terminalId": self.terminal_id,
            "hasRunningSubprocess": false,
            "label": self.key.chars().take(128).collect::<String>(),
            "cols": cols,
            "rows": rows,
        }));
    }

    pub fn push_closed_event(&self) {
        self.push_event(json!({
            "type": "closed",
            "threadId": self.thread_id,
            "terminalId": self.terminal_id,
        }));
    }

    /// Discards pre-clear output, rotates the generation, and publishes a
    /// "cleared" event carrying any unfinished control sequence replay
    /// (Manager clear). Parser state after the clear starts at ground
    /// with the replay prefix delivered to viewers.
    pub fn clear(&self) {
        let pending = {
            let text = self.output_after(0).data;
            unfinished_control_sequence(&text)
        };
        {
            let mut buffer = self
                .buffer
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            buffer.clear();
        }
        self.total.store(0, Ordering::Relaxed);
        self.generation.fetch_add(1, Ordering::Relaxed);
        let mut event = json!({
            "type": "cleared",
            "threadId": self.thread_id,
            "terminalId": self.terminal_id,
            "sequence": 0,
        });
        if !pending.is_empty() {
            event["pendingControlSequence"] = json!(pending);
        }
        self.push_event(event);
    }

    /// Writes one chunk, honoring split-write phases (Manager write).
    /// phase is (name, bracketed): "start" | "continue" | "end" | "abort".
    pub fn write_phased(
        &self,
        owner: &str,
        data: &str,
        phase: Option<(&str, bool)>,
    ) -> std::io::Result<()> {
        let esc = char::from_u32(0x1b).unwrap();
        let invalid = |msg: &str| std::io::Error::new(std::io::ErrorKind::InvalidInput, msg.to_string());
        let Some((name, bracketed)) = phase else {
            return self.write_input(data);
        };
        match name {
            "start" => {
                *self
                    .paste
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner()) = Some(PasteState {
                    owner: owner.to_string(),
                    bracketed,
                    trailing: String::new(),
                });
                if bracketed {
                    self.write_input(&format!("{esc}[200~{data}"))
                } else {
                    self.write_input(data)
                }
            }
            "continue" => {
                {
                    let paste = self
                        .paste
                        .lock()
                        .unwrap_or_else(|poison| poison.into_inner());
                    match paste.as_ref() {
                        Some(state) if state.owner == owner && state.bracketed == bracketed => {}
                        _ => return Err(invalid("Split terminal write is no longer active")),
                    }
                }
                self.write_input(data)?;
                let mut paste = self
                    .paste
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner());
                if let Some(state) = paste.as_mut() {
                    state.trailing.push_str(data);
                    let keep: String = state.trailing.chars().skip_while(|_| false).collect();
                    let tail: String = keep.chars().rev().take(16).collect::<String>()
                        .chars().rev().collect();
                    state.trailing = tail;
                }
                Ok(())
            }
            "end" => {
                let trailing = {
                    let paste = self
                        .paste
                        .lock()
                        .unwrap_or_else(|poison| poison.into_inner());
                    match paste.as_ref() {
                        Some(state) if state.owner == owner && state.bracketed == bracketed => {
                            state.trailing.clone()
                        }
                        _ => return Err(invalid("Split terminal write is no longer active")),
                    }
                };
                if bracketed {
                    let paste_end = format!("{esc}[201~");
                    if !format!("{trailing}{data}").ends_with(&paste_end) {
                        return Err(invalid("Missing end of bracketed paste"));
                    }
                }
                self.write_input(data)?;
                *self
                    .paste
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner()) = None;
                Ok(())
            }
            "abort" => {
                let state = self
                    .paste
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner())
                    .take();
                if let Some(state) = state {
                    if state.owner == owner && state.bracketed {
                        return self.write_input(&format!("{esc}[201~"));
                    }
                }
                Ok(())
            }
            _ => Err(invalid("Invalid split terminal write")),
        }
    }

    pub fn resize(&self, cols: u16, rows: u16) -> std::io::Result<()> {
        self.cols.store(cols as u32, Ordering::Relaxed);
        self.rows.store(rows as u32, Ordering::Relaxed);
        let result = set_winsize(self.master.as_raw_fd(), cols, rows);
        if result.is_ok() {
            self.push_activity();
        }
        result
    }

    pub fn exited(&self) -> bool {
        self.exited.load(Ordering::Relaxed)
    }

    /// Told after every chunk (and the exit): a streaming reader waits on it
    /// instead of polling, as the source streams terminal deltas to viewers.
    pub fn notify(&self) -> &tokio::sync::Notify {
        &self.notify
    }

    pub fn exit_code(&self) -> Option<i32> {
        *self
            .exit_code
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
    }

    /// Everything after the client's mark (at most the scrollback kept).
    pub fn output_after(&self, after: u64) -> TerminalSnapshot {
        let total = self.total.load(Ordering::Relaxed);
        let buffer = self
            .buffer
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        let oldest = total.saturating_sub(buffer.len() as u64);
        let from = after.max(oldest).min(total);
        let skip = (from - oldest) as usize;
        let bytes: Vec<u8> = buffer.iter().skip(skip).copied().collect();
        TerminalSnapshot {
            seq: total,
            data: String::from_utf8_lossy(&bytes).into_owned(),
            exited: self.exited(),
            exit_code: self.exit_code(),
        }
    }

    /// Ends the session's process group and reaps it.
    pub fn kill(&self) {
        let pid = self.pid as i32;
        if pid > 0 {
            unsafe {
                libc::kill(-pid, libc::SIGKILL);
                libc::kill(pid, libc::SIGKILL);
            }
        }
        if let Ok(mut child) = self.child.lock() {
            let _ = child.wait();
        }
        self.exited.store(true, Ordering::Relaxed);
    }
}

fn set_winsize(fd: i32, cols: u16, rows: u16) -> std::io::Result<()> {
    let size = Winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    let result = unsafe { libc::ioctl(fd, libc::TIOCSWINSZ, &size) };
    if result == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

/// Spawns a session on a fresh pty. The child leads its own session and owns
/// the slave as its controlling terminal, as the broker's fork did.
pub fn spawn_session(
    id: String,
    key: String,
    argv: Vec<String>,
    cwd: Option<PathBuf>,
    cols: u16,
    rows: u16,
) -> std::io::Result<Arc<TerminalSession>> {
    if argv.is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "an empty command",
        ));
    }
    let size = Winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    let pair = openpty(Some(&size), None).map_err(std::io::Error::other)?;
    let master_fd = pair.master.into_raw_fd();
    let master = unsafe { File::from_raw_fd(master_fd) };
    let slave_fd = pair.slave.as_raw_fd();

    let mut command = Command::new(&argv[0]);
    command.args(&argv[1..]);
    if let Some(dir) = cwd.as_ref() {
        command.current_dir(dir);
    }
    command.env("TERM", "xterm-256color");
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    unsafe {
        command.pre_exec(move || {
            if libc::setsid() < 0 {
                return Err(std::io::Error::last_os_error());
            }
            if libc::ioctl(slave_fd, libc::TIOCSCTTY as _, 0) < 0 {
                return Err(std::io::Error::last_os_error());
            }
            for fd in [0, 1, 2] {
                if libc::dup2(slave_fd, fd) < 0 {
                    return Err(std::io::Error::last_os_error());
                }
            }
            if slave_fd > 2 {
                libc::close(slave_fd);
            }
            Ok(())
        });
    }
    let child = command.spawn()?;
    drop(pair.slave);
    let pid = child.id();

    let (thread_id, terminal_id) = ids_for_key(&key);
    let session = Arc::new(TerminalSession {
        id,
        key,
        cwd,
        thread_id,
        terminal_id,
        generation: AtomicU64::new(1),
        events: Mutex::new(VecDeque::new()),
        next_event: AtomicU64::new(1),
        paste: Mutex::new(None),
        master: Arc::new(master),
        child: Mutex::new(child),
        pid,
        cols: AtomicU32::new(cols as u32),
        rows: AtomicU32::new(rows as u32),
        buffer: Mutex::new(VecDeque::with_capacity(MAX_SCROLLBACK)),
        total: AtomicU64::new(0),
        exited: AtomicBool::new(false),
        exit_code: Mutex::new(None),
        notify: tokio::sync::Notify::new(),
    });

    // A thread reads the master until the shell ends (EIO/0 on the pty).
    let reader_session = Arc::clone(&session);
    let reader_file = session.master.try_clone()?;
    std::thread::Builder::new()
        .name("pty-reader".to_string())
        .spawn(move || {
            let mut file = reader_file;
            let mut chunk = [0u8; 8192];
            loop {
                match file.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(read) => {
                        let mut buffer = reader_session
                            .buffer
                            .lock()
                            .unwrap_or_else(|poison| poison.into_inner());
                        buffer.extend(chunk[..read].iter().copied());
                        while buffer.len() > MAX_SCROLLBACK {
                            buffer.pop_front();
                        }
                        drop(buffer);
                        reader_session
                            .total
                            .fetch_add(read as u64, Ordering::Relaxed);
                        reader_session.notify.notify_waiters();
                        reader_session.notify.notify_one();
                    }
                    Err(error) => {
                        if error.kind() == std::io::ErrorKind::Interrupted {
                            continue;
                        }
                        if error.kind() == std::io::ErrorKind::WouldBlock {
                            std::thread::sleep(Duration::from_millis(10));
                            continue;
                        }
                        break;
                    }
                }
            }
            reader_session.exited.store(true, Ordering::Relaxed);
            reader_session.notify.notify_waiters();
            reader_session.notify.notify_one();
            if let Ok(mut child) = reader_session.child.lock() {
                if let Ok(Some(status)) = child.try_wait() {
                    *reader_session
                        .exit_code
                        .lock()
                        .unwrap_or_else(|poison| poison.into_inner()) = status.code();
                }
            }
        })
        .ok();

    Ok(session)
}

/// The sessions one server owns, by client key (drawer/pane, panel, auth).
pub struct TerminalRegistry {
    sessions: Mutex<HashMap<String, Arc<TerminalSession>>>,
    next_id: AtomicU64,
}

impl Default for TerminalRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl TerminalRegistry {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
        }
    }

    /// Reuses the session of a key, spawning it when it is new or ended.
    pub fn ensure(
        &self,
        key: &str,
        argv: Vec<String>,
        cwd: Option<PathBuf>,
        cols: u16,
        rows: u16,
    ) -> std::io::Result<Arc<TerminalSession>> {
        let mut sessions = self
            .sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        if let Some(existing) = sessions.get(key) {
            if !existing.exited() {
                return Ok(Arc::clone(existing));
            }
        }
        let id = format!("term-{}", self.next_id.fetch_add(1, Ordering::Relaxed));
        let session = spawn_session(id, key.to_string(), argv, cwd, cols, rows)?;
        sessions.insert(key.to_string(), Arc::clone(&session));
        Ok(session)
    }

    pub fn get(&self, key: &str) -> Option<Arc<TerminalSession>> {
        self.sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .get(key)
            .cloned()
    }

    pub fn get_by_ids(&self, thread_id: &str, terminal_id: &str) -> Option<Arc<TerminalSession>> {
        self.get(&registry_key_for(thread_id, terminal_id))
    }

    /// Closes one session (or every session of a thread when terminal_id
    /// is None), publishing "closed" before the kill. delete_history
    /// drops the retained session entirely.
    pub fn close_by_ids(&self, thread_id: &str, terminal_id: Option<&str>, delete_history: bool) -> bool {
        let keys: Vec<String> = {
            let sessions = self
                .sessions
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            match terminal_id {
                Some(term) => vec![registry_key_for(thread_id, term)],
                None => sessions
                    .keys()
                    .filter(|key| ids_for_key(key).0 == thread_id)
                    .cloned()
                    .collect(),
            }
        };
        let mut any = false;
        for key in keys {
            let session = if delete_history {
                self.sessions
                    .lock()
                    .unwrap_or_else(|poison| poison.into_inner())
                    .remove(&key)
            } else {
                self.get(&key)
            };
            if let Some(session) = session {
                session.push_closed_event();
                session.kill();
                any = true;
            }
        }
        any
    }

    pub fn kill(&self, key: &str) -> bool {
        let session = self
            .sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .remove(key);
        match session {
            Some(session) => {
                session.kill();
                true
            }
            None => false,
        }
    }

    pub fn kill_all(&self) {
        let sessions: Vec<_> = self
            .sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .drain()
            .map(|(_, session)| session)
            .collect();
        for session in sessions {
            session.kill();
        }
    }

    pub fn len(&self) -> usize {
        self.sessions
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
            .len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// libghostty-vt parser states (contracts terminal.ts, verbatim values).
pub const SEQUENCE_GROUND: u64 = 0;
const SEQUENCE_ESCAPE: u64 = 1;
const SEQUENCE_ESCAPE_INTERMEDIATE: u64 = 2;
const SEQUENCE_CSI: u64 = 3;
const SEQUENCE_DCS: u64 = 4;
const SEQUENCE_SOS_PM_APC: u64 = 5;
const SEQUENCE_OSC: u64 = 6;

fn esc_char() -> char {
    char::from_u32(0x1b).unwrap()
}

/// One parser step (contracts nextTerminalSequenceState, on code points
/// instead of UTF-16 units; surrogate combining is subsumed).
fn next_terminal_sequence_state(
    state: u64,
    ch: char,
    on_c1: &mut dyn FnMut(u8, usize),
) -> u64 {
    let unit = ch as u32;
    if unit == 0x1b {
        return SEQUENCE_ESCAPE;
    }
    if state == SEQUENCE_GROUND || unit == 0x18 || unit == 0x1a {
        return SEQUENCE_GROUND;
    }
    let mut mode = state & 7;
    if unit < 0x80 {
        return match mode {
            1 => {
                if unit < 0x20 || unit == 0x7f {
                    1
                } else if unit < 0x30 {
                    SEQUENCE_ESCAPE_INTERMEDIATE
                } else if unit == 0x5b {
                    SEQUENCE_CSI
                } else if unit == 0x5d {
                    SEQUENCE_OSC
                } else if unit == 0x50 {
                    SEQUENCE_DCS
                } else if unit == 0x58 || unit == 0x5e || unit == 0x5f {
                    SEQUENCE_SOS_PM_APC
                } else {
                    SEQUENCE_GROUND
                }
            }
            2 => {
                if unit >= 0x30 && unit != 0x7f {
                    SEQUENCE_GROUND
                } else {
                    mode
                }
            }
            3 => {
                if unit >= 0x40 && unit != 0x7f {
                    SEQUENCE_GROUND
                } else {
                    mode
                }
            }
            6 => {
                if unit == 0x07 {
                    SEQUENCE_GROUND
                } else {
                    mode
                }
            }
            _ => mode,
        };
    }
    if mode == SEQUENCE_OSC {
        return mode;
    }
    // Outside ground/OSC the parser reads UTF-8 bytes: continuation bytes
    // in 0x80..0xA0 act as C1 controls (five start a new sequence).
    let mut buf = [0u8; 4];
    let encoded = ch.encode_utf8(&mut buf);
    let bytes = encoded.as_bytes();
    for (j, byte) in bytes.iter().enumerate().skip(1) {
        let byte = *byte;
        if byte >= 0xa0 {
            continue;
        }
        let remaining = bytes.len() - 1 - j;
        if byte == 0x9d {
            return SEQUENCE_OSC;
        } else if byte == 0x90 {
            mode = SEQUENCE_DCS;
        } else if byte == 0x9b {
            mode = SEQUENCE_CSI;
        } else if byte == 0x98 || byte >= 0x9e {
            mode = SEQUENCE_SOS_PM_APC;
        } else {
            on_c1(byte, remaining);
            return SEQUENCE_GROUND;
        }
    }
    mode
}

/// The parser state after text[start..end] entered in state (contracts
/// terminalSequenceStateAfter: only what follows the last ESC matters).
pub fn terminal_sequence_state_after(mut state: u64, text: &str, start: usize, end: usize) -> u64 {
    if end <= start {
        return state;
    }
    let esc = esc_char();
    let mut from = start;
    if let Some(pos) = text[start..end].rfind(esc) {
        state = SEQUENCE_ESCAPE;
        from = start + pos + esc.len_utf8();
    }
    for ch in text[from..end].chars() {
        if state == SEQUENCE_GROUND {
            break;
        }
        state = next_terminal_sequence_state(state, ch, &mut |_, _| {});
    }
    state
}

/// Consumes the continuation of a cut sequence up to limit (contracts
/// scanSnapshotContinuation): returns (next state, consumed end byte,
/// replay control text, replacement count).
fn scan_snapshot_continuation(
    mut state: u64,
    data: &str,
    limit: usize,
) -> (u64, usize, String, usize) {
    let mut control = String::new();
    let mut executed = String::new();
    let mut replacement = 0usize;
    let mut end = 0usize;
    while state != SEQUENCE_GROUND {
        let Some(ch) = data[end..limit].chars().next() else {
            break;
        };
        if (state & 7) == SEQUENCE_CSI && (ch as u32) < 0x10 {
            executed.push(ch);
        }
        let mut c1: Option<(u8, usize)> = None;
        state = next_terminal_sequence_state(state, ch, &mut |byte, remaining| {
            c1 = Some((byte, remaining));
        });
        if let Some((byte, remaining)) = c1 {
            if matches!(byte, 0x84 | 0x85 | 0x88 | 0x8d) {
                control.clear();
                control.push(esc_char());
                control.push(char::from_u32((byte - 0x40) as u32).unwrap());
            }
            replacement = remaining;
        }
        end += ch.len_utf8();
    }
    (state, end, format!("{executed}{control}"), replacement)
}

/// Skips the continuation of an omitted snapshot prefix, retaining any
/// new escape sequence (contracts skipTerminalSnapshotContinuation).
pub fn skip_terminal_snapshot_continuation(state: u64, data: &str) -> (u64, String) {
    if data.is_empty() {
        return (state, String::new());
    }
    let esc = esc_char();
    let backslash = char::from_u32(0x5c).unwrap();
    if state == SEQUENCE_ESCAPE {
        let first = data.chars().next().unwrap();
        if first == backslash {
            return (SEQUENCE_GROUND, data[first.len_utf8()..].to_string());
        }
        return (SEQUENCE_GROUND, format!("{esc}{data}"));
    }
    let limit = data.find(esc).unwrap_or(data.len());
    let (next, end, control, replacement) = scan_snapshot_continuation(state, data, limit);
    if next == SEQUENCE_GROUND || end == data.len() {
        let filler = char::from_u32(0xfffd).unwrap().to_string().repeat(replacement);
        return (next, format!("{control}{filler}{}", &data[end..]));
    }
    let at_end = data[end..].chars().next();
    let only_final_char = data[end..].chars().count() == 1;
    if only_final_char {
        return (SEQUENCE_ESCAPE, control);
    }
    let at_end_len = at_end.map(|c| c.len_utf8()).unwrap_or(0);
    let after_at_end = data[end + at_end_len..].chars().next();
    let rest_start = if after_at_end == Some(backslash) {
        end + at_end_len + 1
    } else {
        end
    };
    (SEQUENCE_GROUND, format!("{control}{}", &data[rest_start..]))
}

/// The final max_bytes of history starting outside any control sequence
/// the cut went through (contracts retainedTerminalHistory).
pub fn retained_terminal_history(initial_state: u64, history: &str, max_bytes: usize) -> String {
    if max_bytes == 0 {
        return String::new();
    }
    let mut start = 0usize;
    if history.len() > max_bytes {
        start = history.len() - max_bytes;
        while start < history.len() && !history.is_char_boundary(start) {
            start += 1;
        }
    }
    let retained = &history[start..];
    let state = terminal_sequence_state_after(initial_state, history, 0, start);
    if state == SEQUENCE_GROUND {
        return retained.to_string();
    }
    let esc = esc_char();
    let backslash = char::from_u32(0x5c).unwrap();
    let limit = retained.find(esc).unwrap_or(retained.len());
    let (next, end, control, replacement) = scan_snapshot_continuation(state, retained, limit);
    let at_end = retained[end..].chars().next();
    let at_end_len = at_end.map(|c| c.len_utf8()).unwrap_or(0);
    let after_at_end = retained[end + at_end_len..].chars().next();
    let tail_start = if next != SEQUENCE_GROUND && after_at_end == Some(backslash) {
        end + at_end_len + 1
    } else {
        end
    };
    let tail = &retained[tail_start..];
    if replacement == 0 {
        return format!("{control}{tail}");
    }
    let available = max_bytes
        .saturating_sub(tail.len())
        .saturating_sub(control.len());
    let count = replacement.min(available / 3);
    let filler = char::from_u32(0xfffd).unwrap().to_string().repeat(count);
    format!("{control}{filler}{tail}")
}

/// Keeps a whole unfinished prefix when possible, or skips its
/// continuation during replay (contracts
/// retainTerminalSnapshotHistory). The returned state is the parser
/// state at the end of the retained text when it is not ground.
pub fn retain_terminal_snapshot_history(
    initial_state: u64,
    history: &str,
    max_bytes: usize,
    supports_sequence_state: bool,
) -> (String, Option<u64>) {
    let retained = retained_terminal_history(initial_state, history, max_bytes);
    if !supports_sequence_state {
        return (retained, None);
    }
    let esc = esc_char();
    if retained.contains(esc) {
        return (retained, None);
    }
    let start = history.rfind(esc).unwrap_or(0);
    let end_state = terminal_sequence_state_after(initial_state, history, start, history.len());
    if end_state == SEQUENCE_GROUND {
        (retained, None)
    } else {
        (retained, Some(end_state))
    }
}

/// The unfinished escape sequence at the tail of history, for the
/// cleared event's pendingControlSequence (Manager clear).
/// The first chunk of the text within the byte cap, not splitting a char.
pub fn take_chunk_str(data: &str, max: usize) -> &str {
    if data.len() <= max {
        return data;
    }
    let mut end = max;
    while end > 0 && !data.is_char_boundary(end) {
        end -= 1;
    }
    &data[..end]
}

fn unfinished_control_sequence(text: &str) -> String {
    let esc = esc_char();
    if terminal_sequence_state_after(SEQUENCE_GROUND, text, 0, text.len()) == SEQUENCE_GROUND {
        return String::new();
    }
    let Some(pos) = text.rfind(esc) else {
        return String::new();
    };
    let pending = &text[pos..];
    let after_esc = &pending[esc.len_utf8()..];
    if after_esc.starts_with('[') {
        return pending.chars().filter(|c| (*c as u32) >= 0x10).collect();
    }
    pending.to_string()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sequence_vectors_match_contracts() {
        let e = char::from_u32(0x1b).unwrap();
        let bs = char::from_u32(0x5c).unwrap();
        let clipped = format!("{e}[3");
        let state = terminal_sequence_state_after(SEQUENCE_GROUND, &clipped, 0, clipped.len());
        assert_eq!(state, SEQUENCE_CSI);
        assert_eq!(
            skip_terminal_snapshot_continuation(state, "\r\n1mREADY"),
            (0, "\r\nREADY".to_string())
        );
        let with_escape = format!("\r\n1{e}[mREADY");
        assert_eq!(
            skip_terminal_snapshot_continuation(state, &with_escape),
            (0, format!("\r\n{e}[mREADY"))
        );
        let h1 = format!("{e}[3\r\n1mREADY");
        assert_eq!(
            retain_terminal_snapshot_history(0, &h1, 9, true),
            ("\r\nREADY".to_string(), None)
        );
        let h2 = format!("{e}[3\r\n1234567");
        assert_eq!(
            retain_terminal_snapshot_history(0, &h2, 9, true),
            ("\r\n".to_string(), Some(state))
        );
        let h3 = format!("{e}[3\r\n{e}[31");
        assert_eq!(
            retain_terminal_snapshot_history(0, &h3, 6, true),
            (format!("\r\n{e}[31"), None)
        );
        let h4 = format!("{e}[3\r\n{e}[3\r\n1");
        assert_eq!(
            retain_terminal_snapshot_history(0, &h4, 8, true),
            (format!("\r\n{e}[3\r\n1"), None)
        );
        let osc = format!("{e}]0;title{e}[?2004hREADY");
        assert_eq!(
            retained_terminal_history(0, &osc, 15),
            format!("{e}[?2004hREADY")
        );
        let osc_st = format!("{e}]0;title{e}{bs}READY");
        assert_eq!(retained_terminal_history(0, &osc_st, 10), "READY");
        let dangling = format!("{e}[3\r\n1{e}");
        assert_eq!(
            retained_terminal_history(0, &dangling, 4),
            format!("\r\n{e}")
        );
    }

    #[test]
    fn clear_rotates_generation_and_publishes_cleared() {
        let registry = TerminalRegistry::new();
        let session = registry
            .ensure("drawer:t1:term-1", vec!["/bin/cat".to_string()], None, 80, 24)
            .expect("session");
        session.write_input("hello\n").expect("input");
        for _ in 0..100 {
            if session.output_after(0).data.contains("hello") {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let before = session.generation_string();
        session.clear();
        assert_ne!(session.generation_string(), before);
        assert_eq!(session.output_after(0).data, "");
        let events = session.events_after(0);
        assert!(events.iter().any(|(_, ev)| ev["type"] == "cleared"), "{events:?}");
        assert!(registry.kill("drawer:t1:term-1"));
    }

    #[test]
    fn a_session_echoes_input_and_keeps_scrollback() {
        let registry = TerminalRegistry::new();
        let session = registry
            .ensure(
                "drawer:t1:term-1",
                vec!["/bin/cat".to_string()],
                None,
                80,
                24,
            )
            .expect("a pty session");
        session.write_input("hello pty\n").expect("input");
        let mut snapshot = session.output_after(0);
        for _ in 0..100 {
            if snapshot.data.contains("hello pty") {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
            snapshot = session.output_after(0);
        }
        assert!(
            snapshot.data.contains("hello pty"),
            "output was {:?}",
            snapshot.data
        );
        let again = registry
            .ensure(
                "drawer:t1:term-1",
                vec!["/bin/cat".to_string()],
                None,
                80,
                24,
            )
            .expect("reused");
        assert_eq!(again.pid, session.pid);
        session.resize(120, 40).expect("resize");
        assert!(registry.kill("drawer:t1:term-1"));
        assert!(session.exited() || registry.get("drawer:t1:term-1").is_none());
    }

    #[test]
    fn output_after_marks_the_buffer() {
        let registry = TerminalRegistry::new();
        let session = registry
            .ensure("k", vec!["/bin/cat".to_string()], None, 80, 24)
            .expect("session");
        session.write_input("abc\n").expect("input");
        let occurrences = |text: &str, needle: &str| text.matches(needle).count();
        let mut snapshot = session.output_after(0);
        // The tty echoes once and cat prints once: wait for both.
        for _ in 0..100 {
            if occurrences(&snapshot.data, "abc") >= 2 {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
            snapshot = session.output_after(0);
        }
        let mark = snapshot.seq;
        session.write_input("def\n").expect("input");
        let mut next = session.output_after(mark);
        for _ in 0..100 {
            if next.data.contains("def") {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
            next = session.output_after(mark);
        }
        assert!(next.data.contains("def"), "next was {:?}", next.data);
        assert!(!next.data.contains("abc"));
        registry.kill("k");
    }
}
