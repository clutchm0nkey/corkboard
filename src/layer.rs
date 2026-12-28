//! Keeps the board just above the wallpaper: behind every app, but not lost when "Show desktop"
//! (Windows+D) lifts the desktop over everything. Also brings it forward for a moment when asked.

use crate::wide;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_EXCLUDED_FROM_PEEK},
    UI::{
        Accessibility::{SetWinEventHook, HWINEVENTHOOK},
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

#[derive(Clone, Copy, PartialEq, Debug)]
enum Up {
    No,
    /// The desktop has been lifted over the apps, and the board with it.
    Desktop,
    /// Brought forward from the icon by the clock.
    Asked,
}

/// The board's window, for `covered`.
static BOARD: AtomicIsize = AtomicIsize::new(0);
static HELD_DOWN: AtomicBool = AtomicBool::new(true);
static NOTICE: std::sync::OnceLock<Box<dyn Fn() + Send + Sync>> = std::sync::OnceLock::new();

unsafe extern "system" fn hold(w: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _: usize, _: usize) -> LRESULT {
    match msg {
        WM_WINDOWPOSCHANGING => {
            let r = DefSubclassProc(w, msg, wp, lp);
            if HELD_DOWN.load(Ordering::SeqCst) {
                (*(lp as *mut WINDOWPOS)).hwndInsertAfter = HWND_BOTTOM;
            }
            r
        }
        WM_SYSCOMMAND if matches!(wp as u32 & 0xFFF0, SC_MINIMIZE | SC_MAXIMIZE | SC_CLOSE) => 0,
        _ => DefSubclassProc(w, msg, wp, lp),
    }
}

unsafe extern "system" fn switched(_: HWINEVENTHOOK, _: u32, _: HWND, _: i32, _: i32, _: u32, _: u32) {
    if let Some(f) = NOTICE.get() {
        f()
    }
}

fn class(w: HWND) -> String {
    let mut b = [0u16; 128];
    // SAFETY: the buffer's own length is given.
    let n = unsafe { GetClassNameW(w, b.as_mut_ptr(), b.len() as i32) };
    String::from_utf16_lossy(&b[..n.max(0) as usize])
}

fn is_desktop(w: HWND) -> bool {
    matches!(class(w).as_str(), "Progman" | "WorkerW")
}

/// Parts of Windows itself that come up without the desktop going away.
fn is_shell(w: HWND) -> bool {
    matches!(
        class(w).as_str(),
        "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "NotifyIconOverflowWindow"
            | "TopLevelWindowForOverflowXamlIsland"
            | "XamlExplorerHostIslandWindow"
            | "Windows.UI.Core.CoreWindow"
            | "ForegroundStaging"
            | "MultitaskingViewFrame"
            | "TaskListThumbnailWnd"
    )
}

pub struct Layer {
    w: HWND,
    up: Up,
    /// What was in front when the board was asked for. Windows may well leave it there.
    was: HWND,
}

impl Layer {
    /// `notice` is called whenever another window comes to the front; answer with `check`.
    pub fn new(w: HWND, notice: impl Fn() + Send + Sync + 'static) -> Layer {
        BOARD.store(w as isize, Ordering::Relaxed);
        let _ = NOTICE.set(Box::new(notice));
        // SAFETY: called on the thread that owns `w`; the callbacks are plain functions.
        unsafe {
            SetWindowSubclass(w, Some(hold), 1, 0);
            let style = GetWindowLongPtrW(w, GWL_EXSTYLE) | WS_EX_TOOLWINDOW as isize;
            SetWindowLongPtrW(w, GWL_EXSTYLE, style & !(WS_EX_APPWINDOW as isize));
            let yes = 1i32;
            DwmSetWindowAttribute(w, DWMWA_EXCLUDED_FROM_PEEK as u32, (&raw const yes).cast(), 4);
            SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, std::ptr::null_mut(), Some(switched), 0, 0, WINEVENT_OUTOFCONTEXT);
        }
        let l = Layer { w, up: Up::No, was: std::ptr::null_mut() };
        l.lower();
        l
    }

    fn z(&self, after: HWND) {
        // SAFETY: `w` is our own window.
        unsafe { SetWindowPos(self.w, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER) };
    }

    fn lower(&self) {
        HELD_DOWN.store(false, Ordering::SeqCst);
        self.z(HWND_NOTOPMOST);
        HELD_DOWN.store(true, Ordering::SeqCst);
        self.z(HWND_BOTTOM);
    }

    fn raise(&mut self, why: Up) {
        self.up = why;
        HELD_DOWN.store(false, Ordering::SeqCst);
        self.z(HWND_TOPMOST);
    }

    fn under_desktop(&self) -> bool {
        // SAFETY: only walks the window list.
        unsafe {
            let mut w = GetWindow(self.w, GW_HWNDPREV);
            for _ in 0..5000 {
                if w.is_null() {
                    return false;
                }
                if IsWindowVisible(w) != 0 && is_desktop(w) {
                    return true;
                }
                w = GetWindow(w, GW_HWNDPREV);
            }
        }
        false
    }

    /// Brings the board in front of the apps until one of them is used again.
    pub fn show(&mut self) {
        // SAFETY: a plain question, and `w` is our own window.
        self.was = unsafe { GetForegroundWindow() };
        self.raise(Up::Asked);
        unsafe { SetForegroundWindow(self.w) };
    }

    pub fn check(&mut self) {
        // SAFETY: plain questions about windows, which may be gone by now.
        let front = unsafe { GetForegroundWindow() };
        if front.is_null() {
            return;
        }
        let ours = unsafe { GetAncestor(front, GA_ROOTOWNER) } == self.w || class(front) == crate::tray::CLASS;
        if self.up == Up::Asked && front == self.was {
            return;
        }
        self.was = std::ptr::null_mut();
        if self.up != Up::No && !ours && !is_shell(front) && !(self.up == Up::Desktop && is_desktop(front)) {
            self.up = Up::No;
            self.lower();
        }
        if self.up == Up::No && self.under_desktop() {
            self.raise(Up::Desktop);
        }
    }
}

/// The board's window, for a program that wants to look at it from outside.
pub fn find(title: &str) -> HWND {
    // SAFETY: the string is null-terminated and outlives the call.
    unsafe { FindWindowW(std::ptr::null(), wide(title).as_ptr()) }
}

/// Whether other windows hide all of the board, or the PC is locked. Moving lights rest meanwhile.
pub fn covered() -> bool {
    let board = BOARD.load(Ordering::Relaxed) as HWND;
    // SAFETY: these only ask about windows, and cope with one that's gone.
    unsafe {
        let mut r: RECT = std::mem::zeroed();
        if board.is_null() || GetWindowRect(board, &mut r) == 0 {
            return false;
        }
        let at = |from: i32, to: i32, k: i32| from + 8 + (to - from - 16) * k / 24;
        !(0..=24).any(|i| (0..=24).any(|j| GetAncestor(WindowFromPoint(POINT { x: at(r.left, r.right, i), y: at(r.top, r.bottom, j) }), GA_ROOT) == board))
    }
}
