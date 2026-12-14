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

/// Bytes kept for a reattach (the broker kept 512 KB).
pub const MAX_SCROLLBACK: usize = 512 * 1024;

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

    pub fn resize(&self, cols: u16, rows: u16) -> std::io::Result<()> {
        self.cols.store(cols as u32, Ordering::Relaxed);
        self.rows.store(rows as u32, Ordering::Relaxed);
        set_winsize(self.master.as_raw_fd(), cols, rows)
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

    let session = Arc::new(TerminalSession {
        id,
        key,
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

#[cfg(test)]
mod tests {
    use super::*;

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
