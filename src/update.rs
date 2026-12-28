//! Updates from GitHub releases. A release holds `latest.txt` (version, SHA-256 and signature)
//! and `corkboard.exe`. Only a release signed with the key that's kept off GitHub is accepted.
//! Nothing about the person or their board is sent.

use crate::{store::{write_whole, Res}, wide};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    ptr::{null, null_mut},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, GetLastError},
    Networking::WinHttp::*,
    System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
};

/// "owner/name" on GitHub. Must be public.
pub const REPO: &str = "clutchm0nkey/corkboard";
/// The tests build a copy that calls itself something newer.
pub const VERSION: &str = match option_env!("CORKBOARD_VERSION") {
    Some(v) => v,
    None => env!("CARGO_PKG_VERSION"),
};
/// The other half is in %USERPROFILE%\.corkboard\release-key.pem on the PC that makes releases.
const KEY: &str = "c30cd7e1272aede616317ba476ff95bd3ea4cb82beb2ad0c53270b1b9b4fb8cc";
const MAX_EXE: usize = 60 << 20;
const EVERY: Duration = Duration::from_secs(6 * 3600);
const AGAIN: Duration = Duration::from_secs(30 * 60);

/// The tests serve releases from this PC. The signature is still needed.
fn test_port() -> Option<u16> {
    std::env::var("CORKBOARD_UPDATE_PORT").ok()?.parse().ok()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    auto: bool,
    /// The version whose news has been seen.
    ran: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { auto: true, ran: String::new() }
    }
}

pub struct Updater {
    file: PathBuf,
    settings: Mutex<Settings>,
    /// The version that's in place, and runs from the next start.
    ready: Mutex<Option<String>>,
    /// Held while checking, so that two checks can't both swap the program.
    busy: Mutex<()>,
    tell: Box<dyn Fn() + Send + Sync>,
}

impl Updater {
    /// `tell` is called when a new version is in place.
    pub fn new(dir: &Path, tell: impl Fn() + Send + Sync + 'static) -> Updater {
        let file = dir.join("settings.json");
        let settings: Settings = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Updater { file, settings: Mutex::new(settings), ready: Mutex::default(), busy: Mutex::default(), tell: Box::new(tell) }
    }

    fn change(&self, f: impl FnOnce(&mut Settings)) -> Res<()> {
        let mut s = self.settings.lock().unwrap();
        f(&mut s);
        write_whole(&self.file, &serde_json::to_vec(&*s).unwrap_or_default())
    }

    pub fn auto(&self) -> bool {
        self.settings.lock().unwrap().auto
    }

    pub fn set_auto(&self, on: bool) -> Res<()> {
        self.change(|s| s.auto = on)
    }

    pub fn ready(&self) -> Option<String> {
        self.ready.lock().unwrap().clone()
    }

    /// The board has come up, so the version before this one isn't needed any more. `old_board`:
    /// there was one before now. 0.1.0 didn't note its version, so that's how it's recognised.
    pub fn settled(&self, old_board: bool) {
        if let Ok(exe) = std::env::current_exe() {
            let _ = fs::remove_file(beside(&exe, "old"));
        }
        if self.settings.lock().unwrap().ran.is_empty() {
            let _ = self.change(|s| s.ran = if old_board { "0.1.0" } else { VERSION }.into());
        }
    }

    /// What's new in this version, until it has been seen.
    pub fn news(&self) -> Vec<&'static str> {
        let s = self.settings.lock().unwrap();
        if s.ran.is_empty() || !newer(VERSION, &s.ran) {
            return vec![];
        }
        include_str!("../docs/notes.md").lines().filter_map(|l| l.trim_end().strip_prefix("- ")).collect()
    }

    pub fn seen(&self) -> Res<()> {
        self.change(|s| s.ran = VERSION.into())
    }

    /// Looks for a newer version and puts it in place. Says which one is waiting, if any.
    pub fn check(&self) -> Res<Option<String>> {
        let _one = self.busy.lock().unwrap();
        if let Some(v) = self.ready() {
            return Ok(Some(v));
        }
        let note = String::from_utf8(get("latest.txt", 4096)?).map_err(|_| "The update notice can't be read.")?;
        let (version, hash) = manifest(&note, KEY)?;
        if !newer(version, VERSION) {
            return Ok(None);
        }
        let new = get("corkboard.exe", MAX_EXE)?;
        if hex(&Sha256::digest(&new)) != hash {
            return Err("The update was damaged on the way, so it wasn't installed.".into());
        }
        install(&std::env::current_exe().map_err(|e| e.to_string())?, &new, |p| runs(p, version))?;
        *self.ready.lock().unwrap() = Some(version.to_string());
        (self.tell)();
        Ok(Some(version.to_string()))
    }
}

/// Checks a minute after the start, then a few times a day.
pub fn watch(u: Arc<Updater>) {
    if test_port().is_none() && (crate::os::trial().is_some() || cfg!(debug_assertions)) {
        return;
    }
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(if test_port().is_some() { 1 } else { 60 }));
        let mut next = Instant::now();
        loop {
            if u.auto() && Instant::now() >= next {
                next = Instant::now() + if u.check().is_ok() { EVERY } else { AGAIN };
            }
            thread::sleep(Duration::from_secs(20));
        }
    });
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex<const N: usize>(s: &str) -> Option<[u8; N]> {
    if s.len() != N * 2 || !s.is_ascii() {
        return None;
    }
    let mut out = [0; N];
    for (i, o) in out.iter_mut().enumerate() {
        *o = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

/// The version and SHA-256, if they were signed with our key.
fn manifest<'a>(note: &'a str, key: &str) -> Res<(&'a str, &'a str)> {
    let line = |k: &str| note.lines().find_map(|l| l.strip_prefix(k)).map(str::trim);
    let (Some(version), Some(hash), Some(sig)) = (line("version="), line("sha256="), line("signature=")) else {
        return Err("The update notice can't be read.".into());
    };
    let good = || {
        let key = VerifyingKey::from_bytes(&unhex(key)?).ok()?;
        let signed = format!("corkboard {version} {hash}");
        key.verify_strict(signed.as_bytes(), &Signature::from_bytes(&unhex(sig)?)).ok()
    };
    good().ok_or("The update isn't signed by Corkboard's maker, so it wasn't installed.")?;
    Ok((version, hash))
}

fn newer(a: &str, b: &str) -> bool {
    let parts = |v: &str| -> Option<Vec<u32>> {
        let p: Option<Vec<u32>> = v.split('.').map(|n| n.parse().ok()).collect();
        p.filter(|p| p.len() == 3)
    };
    matches!((parts(a), parts(b)), (Some(a), Some(b)) if a > b)
}

fn beside(exe: &Path, what: &str) -> PathBuf {
    let stem = exe.file_stem().unwrap_or_default().to_string_lossy();
    exe.with_file_name(format!("{stem}-{what}.exe"))
}

/// Swaps the program for a new one, once that has shown that it runs here. Windows lets a
/// running program be renamed, not replaced.
fn install(exe: &Path, new: &[u8], works: impl Fn(&Path) -> bool) -> Res<()> {
    let (fresh, old) = (beside(exe, "new"), beside(exe, "old"));
    let place = |e: std::io::Error| format!("The update couldn't be put in Corkboard's folder: {e}");
    fs::write(&fresh, new).map_err(place)?;
    if !works(&fresh) {
        let _ = fs::remove_file(&fresh);
        return Err("The update doesn't run on this PC, so it wasn't installed.".into());
    }
    let _ = fs::remove_file(&old);
    let swap = fs::rename(exe, &old).and_then(|_| {
        fs::rename(&fresh, exe).inspect_err(|_| {
            let _ = fs::rename(&old, exe);
        })
    });
    swap.map_err(|e| {
        let _ = fs::remove_file(&fresh);
        place(e)
    })
}

/// Starts the new program just far enough to say whether it is the version it should be.
/// A release with the wrong program in it would otherwise update itself for ever.
fn runs(exe: &Path, version: &str) -> bool {
    let Ok(mut c) = Command::new(exe).args(["--is-version", version]).spawn() else { return false };
    for _ in 0..200 {
        match c.try_wait() {
            Ok(Some(s)) => return s.success(),
            Ok(None) => thread::sleep(Duration::from_millis(100)),
            Err(_) => break,
        }
    }
    let _ = c.kill();
    false
}

/// First thing in the program: answers `--is-version`, and waits for the copy it replaces.
pub fn arrive() {
    let args: Vec<String> = std::env::args_os().map(|a| a.to_string_lossy().into_owned()).collect();
    let after = |k: &str| args.iter().position(|a| a == k).and_then(|i| args.get(i + 1));
    if let Some(v) = after("--is-version") {
        std::process::exit(i32::from(v != VERSION));
    }
    if let Some(pid) = after("--after").and_then(|p| p.parse().ok()) {
        // SAFETY: the handle is checked, and closed once.
        unsafe {
            let p = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
            if !p.is_null() {
                WaitForSingleObject(p, 20_000);
                CloseHandle(p);
            }
        }
    }
}

/// Starts the program again. The new copy waits for this one to finish.
pub fn restart() {
    if let Ok(exe) = std::env::current_exe() {
        let _ = Command::new(exe).arg("--after").arg(std::process::id().to_string()).spawn();
    }
}

/// A connection that fails once often works a moment later. The last try leaves out the proxy.
fn get(file: &str, max: usize) -> Res<Vec<u8>> {
    let mut why = String::new();
    for (wait, proxy) in [(0, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY), (2, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY), (4, WINHTTP_ACCESS_TYPE_NO_PROXY)] {
        thread::sleep(Duration::from_secs(wait));
        match fetch(file, max, proxy) {
            Ok(b) => return Ok(b),
            Err(e) => why = e,
        }
    }
    Err(format!("The update couldn't be fetched from GitHub: {why}."))
}

/// Uses Windows' own web client, which knows the company's proxy and certificates.
fn fetch(file: &str, max: usize, proxy: u32) -> Res<Vec<u8>> {
    let (host, port, secure) = match test_port() {
        Some(p) => ("127.0.0.1", p, 0),
        None => ("github.com", 443, WINHTTP_FLAG_SECURE),
    };
    let path = format!("/{REPO}/releases/latest/download/{file}");
    // SAFETY: strings are null-terminated and outlive their calls; each handle is checked before
    // it's used and closed once.
    unsafe {
        let session = WinHttpOpen(wide("corkboard").as_ptr(), proxy, null(), null(), 0);
        let conn = if session.is_null() { null_mut() } else { WinHttpConnect(session, wide(host).as_ptr(), port, 0) };
        let req = if conn.is_null() {
            null_mut()
        } else {
            WinHttpOpenRequest(conn, wide("GET").as_ptr(), wide(&path).as_ptr(), null(), null(), null(), secure)
        };
        let body = if req.is_null() { Err(net_error()) } else { read(req, max) };
        for h in [req, conn, session] {
            if !h.is_null() {
                WinHttpCloseHandle(h);
            }
        }
        body
    }
}

/// What went wrong with the last request, in words where they help.
fn net_error() -> String {
    // SAFETY: only reads this thread's last error.
    let e = unsafe { GetLastError() };
    let what = match e {
        12002 => "it took too long to answer",
        12007 => "its address couldn't be found",
        12029 | 12030 => "the connection failed",
        12175 => "a secure connection couldn't be made",
        _ => "the connection didn't work",
    };
    format!("{what} (error {e})")
}

/// SAFETY: `req` must be an open request handle.
unsafe fn read(req: *mut core::ffi::c_void, max: usize) -> Res<Vec<u8>> {
    WinHttpSetTimeouts(req, 10_000, 10_000, 15_000, 30_000);
    if WinHttpSendRequest(req, null(), 0, null(), 0, 0, 0) == 0 || WinHttpReceiveResponse(req, null_mut()) == 0 {
        return Err(net_error());
    }
    let (mut status, mut size) = (0u32, 4u32);
    let what = WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER;
    if WinHttpQueryHeaders(req, what, null(), (&raw mut status).cast(), &mut size, null_mut()) == 0 {
        return Err(net_error());
    }
    if status != 200 {
        return Err(format!("it answered with status {status}"));
    }
    let (mut body, mut buf) = (Vec::new(), vec![0u8; 64 << 10]);
    loop {
        let mut n = 0;
        if WinHttpReadData(req, buf.as_mut_ptr().cast(), buf.len() as u32, &mut n) == 0 {
            return Err(net_error());
        }
        if body.len() > max {
            return Err("the file is too large".into());
        }
        if n == 0 {
            return Ok(body);
        }
        body.extend_from_slice(&buf[..n as usize]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn only_a_higher_version_counts() {
        assert!(newer("0.10.0", "0.9.9") && newer("1.0.0", "0.9.9"));
        for v in ["0.2.0", "0.1.9", "", "9", "1.0.x", "1.0.0.0"] {
            assert!(!newer(v, "0.2.0"), "{v}");
        }
    }

    #[test]
    fn only_our_signature_counts() {
        let (ours, other) = (SigningKey::from_bytes(&[7; 32]), SigningKey::from_bytes(&[8; 32]));
        let key = hex(ours.verifying_key().as_bytes());
        let note = |k: &SigningKey, v: &str, signed: &str| {
            format!("version={v}\r\nsha256=ab\r\nsignature={}\r\n", hex(&k.sign(signed.as_bytes()).to_bytes()))
        };
        assert_eq!(manifest(&note(&ours, "1.2.3", "corkboard 1.2.3 ab"), &key), Ok(("1.2.3", "ab")));
        assert!(manifest(&note(&other, "1.2.3", "corkboard 1.2.3 ab"), &key).is_err());
        assert!(manifest(&note(&ours, "9.9.9", "corkboard 1.2.3 ab"), &key).is_err());
        for bad in ["", "<html>", "version=1.2.3\nsha256=ab\n", "version=1.2.3\nsha256=ab\nsignature=zz\n"] {
            assert!(manifest(bad, &key).is_err(), "{bad}");
        }
        assert!(VerifyingKey::from_bytes(&unhex(KEY).unwrap()).is_ok());
    }

    #[test]
    fn news_shows_until_seen() {
        let dir = std::env::temp_dir().join(format!("corkboard-news-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let u = Updater::new(&dir, || {});
        u.settled(false);
        assert!(u.auto() && u.news().is_empty(), "nothing is news on a first start");
        u.change(|s| s.ran = "0.0.1".into()).unwrap();
        assert!(!u.news().is_empty());
        u.set_auto(false).unwrap();
        u.seen().unwrap();
        let again = Updater::new(&dir, || {});
        assert!(!again.auto() && again.news().is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn swaps_only_for_a_program_that_runs() {
        let dir = std::env::temp_dir().join(format!("corkboard-update-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("mail room.exe");
        fs::write(&exe, b"one").unwrap();
        assert!(install(&exe, b"bad", |_| false).is_err());
        assert_eq!((fs::read(&exe).unwrap(), fs::read_dir(&dir).unwrap().count()), (b"one".to_vec(), 1));
        install(&exe, b"two", |p| fs::read(p).unwrap() == b"two").unwrap();
        install(&exe, b"three", |_| true).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"three");
        assert_eq!(fs::read(beside(&exe, "old")).unwrap(), b"two");
        fs::remove_dir_all(dir).unwrap();
    }
}
