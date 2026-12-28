//! Windows helpers: screens, starting with Windows, settling in, fetching a picture.

use crate::{
    place::{Monitor, Rect},
    store::{Res, BIGGEST_PICTURE},
    wide,
};
use std::{
    fs,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    ptr::{null, null_mut},
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::{LPARAM, RECT},
    Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW},
    System::{
        Com::Urlmon::URLDownloadToFileW,
        Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ},
    },
    UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI},
    UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR},
};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const NAME: &str = "Corkboard";
const NO_CONSOLE: u32 = 0x0800_0000;

/// Set for a trial copy with its own data, which mustn't take the place of the real one.
pub fn trial() -> Option<PathBuf> {
    std::env::var_os("CORKBOARD_DATA").map(PathBuf::from)
}

fn local() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default())
}

pub fn data_dir() -> PathBuf {
    trial().unwrap_or_else(|| local().join(NAME))
}

pub fn error_box(text: &str) {
    // SAFETY: both strings are null-terminated and outlive the call.
    unsafe { MessageBoxW(null_mut(), wide(text).as_ptr(), wide(NAME).as_ptr(), MB_ICONERROR) };
}

unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, to: LPARAM) -> i32 {
    let mut i: MONITORINFOEXW = std::mem::zeroed();
    i.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
    if GetMonitorInfoW(m, (&raw mut i).cast()) != 0 {
        let r = i.monitorInfo.rcWork;
        let end = i.szDevice.iter().position(|c| *c == 0).unwrap_or(i.szDevice.len());
        (*(to as *mut Vec<Monitor>)).push(Monitor {
            name: String::from_utf16_lossy(&i.szDevice[..end]),
            work: Rect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top },
            main: i.monitorInfo.dwFlags & 1 != 0,
            scale: dpi(m),
        });
    }
    1
}

fn dpi(m: HMONITOR) -> f64 {
    let (mut x, mut y) = (96, 96);
    // SAFETY: both numbers outlive the call.
    unsafe { GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut x, &mut y) };
    f64::from(x) / 96.0
}

pub fn monitors() -> Vec<Monitor> {
    let mut all: Vec<Monitor> = vec![];
    // SAFETY: `all` outlives the call, which is over once every screen has been listed.
    unsafe { EnumDisplayMonitors(null_mut(), null(), Some(each), &raw mut all as LPARAM) };
    all
}

pub fn starts_with_windows() -> bool {
    // SAFETY: strings are null-terminated; only asks whether the value is there.
    unsafe { RegGetValueW(HKEY_CURRENT_USER, wide(RUN).as_ptr(), wide(NAME).as_ptr(), RRF_RT_REG_SZ, null_mut(), null_mut(), null_mut()) == 0 }
}

pub fn start_with_windows(on: bool) -> Res<()> {
    if trial().is_some() {
        return Ok(());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let line = wide(&format!("\"{}\"", exe.display()));
    let (key, name) = (wide(RUN), wide(NAME));
    // SAFETY: strings are null-terminated, and the size given is that of `line` in bytes.
    let r = unsafe {
        if on {
            RegSetKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), REG_SZ, line.as_ptr().cast(), line.len() as u32 * 2)
        } else {
            RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr())
        }
    };
    // 2: there was no such entry to remove.
    if r == 0 || !on && r == 2 { Ok(()) } else { Err(format!("Windows didn't allow that (error {r}).")) }
}

/// Fetches a picture dragged from a web page.
pub fn fetch(url: &str, tmp: &Path) -> Res<Vec<u8>> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("That isn't a web address.".into());
    }
    let sorry = "Couldn't get that picture from the web page. Try saving it first, then drag the file in.";
    // SAFETY: strings are null-terminated and outlive the call.
    let r = unsafe { URLDownloadToFileW(null_mut(), wide(url).as_ptr(), wide(&tmp.to_string_lossy()).as_ptr(), 0, null_mut()) };
    let ok = r >= 0 && fs::metadata(tmp).is_ok_and(|m| m.len() <= BIGGEST_PICTURE as u64);
    let data = if ok { fs::read(tmp).map_err(|_| sorry.to_string()) } else { Err(sorry.into()) };
    let _ = fs::remove_file(tmp);
    data
}

fn start_menu(exe: &Path) {
    let Some(menu) = std::env::var_os("APPDATA") else { return };
    let link = Path::new(&menu).join(r"Microsoft\Windows\Start Menu\Programs\Corkboard.lnk");
    // The paths travel beside the script, not in it, so that nothing in them is read as a command.
    let _ = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", "$l = (New-Object -ComObject WScript.Shell).CreateShortcut($env:CB_LINK); $l.TargetPath = $env:CB_EXE; $l.Save()"])
        .env("CB_LINK", link)
        .env("CB_EXE", exe)
        .creation_flags(NO_CONSOLE)
        .status();
}

/// Run from Downloads or a USB stick, Corkboard first copies itself to where programs live, so
/// that it still starts with Windows after the download is deleted. True if that copy took over.
pub fn settle_in() -> bool {
    if trial().is_some() || cfg!(debug_assertions) {
        return false;
    }
    let home = local().join("Programs").join(NAME);
    let go = || -> std::io::Result<bool> {
        let me = std::env::current_exe()?;
        let from = me.parent().unwrap_or(Path::new("."));
        fs::create_dir_all(&home)?;
        if from.canonicalize()? == home.canonicalize()? {
            return Ok(false);
        }
        crate::tray::signal(&data_dir(), crate::tray::Action::Quit);
        let exe = home.join("Corkboard.exe");
        for (a, b) in [(me.clone(), exe.clone()), (from.join("WebView2Loader.dll"), home.join("WebView2Loader.dll"))] {
            let mut left = 40;
            // An older copy may take a moment to close.
            while let Err(e) = fs::copy(&a, &b) {
                left -= 1;
                if left == 0 {
                    return Err(e);
                }
                std::thread::sleep(Duration::from_millis(200));
            }
        }
        start_menu(&exe);
        Command::new(&exe).current_dir(&home).spawn()?;
        Ok(true)
    };
    go().unwrap_or_else(|e| {
        error_box(&format!("Corkboard couldn't be installed, so it will run from this folder.\n\n{e}"));
        false
    })
}
