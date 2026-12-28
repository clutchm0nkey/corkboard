//! Checks, on the real desktop, that the board stays at the back, and stays visible after "Show
//! desktop". Start a trial copy first. Puts every window back as it was.
use corkboard::layer::find;
use std::{ptr::null_mut, thread::sleep, time::Duration};
use windows_sys::Win32::{Foundation::*, UI::WindowsAndMessaging::*};

fn class(w: HWND) -> String {
    let mut b = [0u16; 128];
    let n = unsafe { GetClassNameW(w, b.as_mut_ptr(), 128) };
    String::from_utf16_lossy(&b[..n as usize])
}
/// How much of the board can be seen, the visible windows under it, and whether it's topmost.
fn look(board: HWND, what: &str) -> (usize, bool) {
    unsafe {
        let mut r: RECT = std::mem::zeroed();
        GetWindowRect(board, &mut r);
        let (mut seen, mut total) = (0, 0);
        for i in 1..12 {
            for j in 1..12 {
                let p = POINT { x: r.left + (r.right - r.left) * i / 12, y: r.top + (r.bottom - r.top) * j / 12 };
                total += 1;
                seen += usize::from(GetAncestor(WindowFromPoint(p), GA_ROOT) == board);
            }
        }
        let mut under = vec![];
        let mut w = GetWindow(board, GW_HWNDNEXT);
        while !w.is_null() {
            if IsWindowVisible(w) != 0 { under.push(class(w)) }
            w = GetWindow(w, GW_HWNDNEXT);
        }
        let top = GetWindowLongPtrW(board, GWL_EXSTYLE) & WS_EX_TOPMOST as isize != 0;
        println!("{what}: {seen}/{total} visible, topmost {top}, in front: {}, visible windows under it: {}, last {:?}", class(GetForegroundWindow()), under.len(), under.iter().rev().take(4).collect::<Vec<_>>());
        (seen * 100 / total, under.iter().all(|c| matches!(c.as_str(), "Progman" | "WorkerW")))
    }
}
fn toggle() {
    std::process::Command::new("powershell").args(["-NoProfile", "-Command", "(New-Object -ComObject Shell.Application).ToggleDesktop()"]).status().unwrap();
    sleep(Duration::from_millis(1500));
}
fn main() {
    let board = find("Corkboard");
    assert!(board != null_mut(), "no board");
    let (_, back) = look(board, "before");
    toggle();
    let (seen, _) = look(board, "show desktop");
    // Only a patch of the board, to see the wallpaper through it.
    if let Some(to) = std::env::args().nth(1) {
        let script = "Add-Type -A System.Drawing; $b = New-Object Drawing.Bitmap 700,420; [Drawing.Graphics]::FromImage($b).CopyFromScreen(610, 230, 0, 0, $b.Size); $b.Save($env:SHOT)";
        std::process::Command::new("powershell").args(["-NoProfile", "-Command", script]).env("SHOT", to).status().unwrap();
    }
    toggle();
    let (_, again) = look(board, "after");
    // Brought forward from the icon by the clock, until another window is used.
    let was = unsafe { GetForegroundWindow() };
    corkboard::tray::signal(&corkboard::os::data_dir(), corkboard::tray::Action::Show);
    sleep(Duration::from_millis(900));
    let (forward, _) = look(board, "brought forward");
    unsafe { SetForegroundWindow(was) };
    sleep(Duration::from_millis(900));
    let (_, gone) = look(board, "other window used");
    // Clicking the board where it shows gives it the keyboard, and mustn't lift it over the apps.
    unsafe { SetForegroundWindow(board) };
    sleep(Duration::from_millis(900));
    let (_, stays) = look(board, "board in use");
    unsafe { SetForegroundWindow(was) };
    println!("{}", if back && seen > 90 && again && forward > 90 && gone && stays { "all passed" } else { "FAILED" });
}
