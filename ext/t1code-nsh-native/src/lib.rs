//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! `App.tsx` imports from `t1code-nsh-native`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/t1code-nsh-native.d.ts`.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use nsh_base::theme;
use nsh_core::prelude::*;

/// What the nshm exports to TSX, imported from `t1code-nsh-native`.
#[native_module("t1code-nsh-native")]
fn native(registry: &mut Registry) {
    registry
        .register::<Badge>()
        .module::<Format>()
        .module::<Binaries>()
        .class::<Counter>();
}

// A component: `<Badge label="…" onPress={…} />`. The function's doc comment
// is the component's in TS, the fields' its props'.
/// The props of [`Badge`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct BadgeProps {
    /// The text.
    pub label: Prop<SharedString>,
}

/// The events of a [`Badge`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum BadgeEvent {
    /// The badge was pressed.
    Press,
}

/// A pill with a label; pressing it reports `onPress`.
#[component]
pub fn Badge(props: BadgeProps, cx: Scope<BadgeEvent>) -> impl IntoElement {
    view()
        .px_4()
        .py_2()
        .rounded_full()
        .bg(move || theme().primary)
        .active(|s| s.bg(move || theme().primary.opacity(0.9)))
        .on_press(move || cx.emit(BadgeEvent::Press))
        .child(text(props.label).text_color(move || theme().primary_foreground))
}

/// Text helpers.
#[module]
pub struct Format;

// A module: `Format.times(3)`. The struct's doc comment is the module's in
// TS (`#[module]` on it and on this block).
#[module]
impl Format {
    /// "once", "twice", "3 times".
    pub fn times(count: u32) -> String {
        match count {
            1 => "once".to_owned(),
            2 => "twice".to_owned(),
            n => format!("{n} times"),
        }
    }
}

/// A count kept in Rust.
#[class]
pub struct Counter {
    count: u32,
}

// A class: `new Counter()`, `counter.increment()`, `counter.count`.
#[class]
impl Counter {
    /// A counter at 0.
    pub fn new() -> Self {
        Counter { count: 0 }
    }

    /// Adds one; the new count.
    pub fn increment(&mut self) -> u32 {
        self.count += 1;
        self.count
    }

    /// The count.
    #[getter]
    pub fn count(&self) -> u32 {
        self.count
    }
}

/// Executable discovery, mirroring the original app's desktop shell
/// environment probe (login-shell PATH capture with a timeout, launchctl
/// fallback, known CLI dirs) so a GUI-launched app finds binaries that
/// only a login shell's PATH knows about.
#[module]
pub struct Binaries;

const PATH_START: &str = "__NSH_PATH_START__";
const PATH_END: &str = "__NSH_PATH_END__";
const CAPTURE_TIMEOUT: Duration = Duration::from_secs(3);

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn expand_home(path: &str) -> PathBuf {
    if let Some(rest) = path.strip_prefix("~/") {
        if let Some(home) = home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(path)
}

fn is_executable(path: &Path) -> bool {
    let Ok(metadata) = std::fs::metadata(path) else {
        return false;
    };
    if !metadata.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn find_in_dirs(name: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    dirs.iter()
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|candidate| is_executable(candidate))
}

fn run_probe(program: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped());
    let child = cmd.spawn().ok()?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(child.wait_with_output());
    });
    let output = rx.recv_timeout(CAPTURE_TIMEOUT).ok()?.ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn parse_capture(raw: &str) -> Option<String> {
    let start = raw.find(PATH_START)? + PATH_START.len();
    let rest = &raw[start..];
    let end = rest.find(PATH_END)?;
    let captured = rest[..end].trim();
    (!captured.is_empty()).then(|| captured.to_owned())
}

/// PATH from the user's login shell, between marker lines so rc noise
/// around the capture does not pollute it.
fn login_shell_path() -> Option<String> {
    let shell = std::env::var_os("SHELL")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/bin/zsh"));
    let script = format!(
        "printf '%s\\n' {PATH_START}; printenv PATH; printf '\\n%s\\n' {PATH_END}"
    );
    parse_capture(&run_probe(&shell, &["-ilc", &script])?)
}

fn launchctl_path() -> Option<String> {
    let raw = run_probe(Path::new("/bin/launchctl"), &["getenv", "PATH"])?;
    let captured = raw.trim();
    (!captured.is_empty()).then(|| captured.to_owned())
}

/// Known CLI install dirs, as in the original's listExistingPosixCliDirs.
fn known_cli_dirs() -> Vec<PathBuf> {
    let mut dirs = vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/home/linuxbrew/.linuxbrew/bin"),
    ];
    if let Some(home) = home_dir() {
        dirs.push(home.join(".local/bin"));
    }
    dirs.into_iter().filter(|dir| dir.is_dir()).collect()
}

/// The PATH used for discovery: login shell first, then launchctl, then
/// this process's own PATH, then the known CLI dirs.
fn discovery_path() -> Vec<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push = |dirs: Vec<PathBuf>| {
        for dir in dirs {
            if seen.insert(dir.clone()) {
                out.push(dir);
            }
        }
    };
    if let Some(captured) = login_shell_path() {
        push(std::env::split_paths(&captured).collect());
    }
    if let Some(captured) = launchctl_path() {
        push(std::env::split_paths(&captured).collect());
    }
    if let Some(process_path) = std::env::var_os("PATH") {
        push(std::env::split_paths(&process_path).collect());
    }
    push(known_cli_dirs());
    out
}

#[module]
impl Binaries {
    /// Finds an executable by name or path and returns its absolute path,
    /// or null when nothing executable matches. A bare name is searched
    /// in this process's PATH first, then the known CLI dirs, then the
    /// login shell's PATH and launchctl's; a path (with `~/` expanded)
    /// is checked directly.
    pub fn resolve(name: String) -> Option<String> {
        let valid = name.chars().all(|c| c.is_ascii_alphanumeric() || "._-~/".contains(c));
        if name.is_empty() || !valid {
            return None;
        }
        if name.contains('/') {
            let expanded = expand_home(&name);
            return is_executable(&expanded).then(|| expanded.to_string_lossy().into_owned());
        }
        if let Some(process_path) = std::env::var_os("PATH") {
            let dirs: Vec<PathBuf> = std::env::split_paths(&process_path).collect();
            if let Some(found) = find_in_dirs(&name, &dirs) {
                return Some(found.to_string_lossy().into_owned());
            }
        }
        if let Some(found) = find_in_dirs(&name, &known_cli_dirs()) {
            return Some(found.to_string_lossy().into_owned());
        }
        find_in_dirs(&name, &discovery_path()).map(|p| p.to_string_lossy().into_owned())
    }

    /// The PATH discovery falls back to: the login shell's PATH, then
    /// launchctl's, then this process's PATH.
    #[allow(non_snake_case)]
    pub fn loginShellPath() -> String {
        match login_shell_path().or_else(launchctl_path) {
            Some(path) => path,
            None => std::env::var("PATH").unwrap_or_default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expand_home_replaces_tilde() {
        let home = home_dir().expect("HOME set in test env");
        assert_eq!(expand_home("~/bin/opencode"), home.join("bin/opencode"));
        assert_eq!(expand_home("/opt/x"), PathBuf::from("/opt/x"));
    }

    #[test]
    fn parse_capture_extracts_between_markers() {
        let raw = format!("rc noise\n{PATH_START}\n/usr/a:/usr/b\n{PATH_END}\nmore");
        assert_eq!(parse_capture(&raw).as_deref(), Some("/usr/a:/usr/b"));
        assert_eq!(parse_capture("no markers"), None);
    }

    #[test]
    fn find_in_dirs_requires_executable_file() {
        let dir = std::env::temp_dir().join(format!("nsh-binaries-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let plain = dir.join("plain");
        std::fs::write(&plain, b"x").unwrap();
        assert_eq!(find_in_dirs("plain", &[dir.clone()]), None);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let exe = dir.join("tool");
            std::fs::write(&exe, b"#!/bin/sh\n").unwrap();
            std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
            assert_eq!(find_in_dirs("tool", &[dir.clone()]), Some(exe));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}