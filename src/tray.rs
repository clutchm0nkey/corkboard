//! The icon by the clock. Its hidden window also hears from a second copy of the program, and
//! from Windows when the screens change.

use crate::wide;
use std::{
    mem::{size_of, zeroed},
    path::Path,
    ptr::null_mut,
    sync::{
        atomic::{AtomicIsize, AtomicU32, Ordering},
        OnceLock,
    },
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::{Shell::*, WindowsAndMessaging::*},
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
    Show = 1,
    Quit = 2,
    Note = 3,
    Settings = 4,
    /// Screens or the taskbar changed.
    Screens = 5,
}

pub const CLASS: &str = "CorkboardTray";
const FROM_ICON: u32 = WM_APP + 1;
const FROM_COPY: u32 = WM_APP + 2;
static ON: OnceLock<Box<dyn Fn(Action) + Send + Sync>> = OnceLock::new();
static WINDOW: AtomicIsize = AtomicIsize::new(0);
static ICON: AtomicIsize = AtomicIsize::new(0);
static TASKBAR_CREATED: AtomicU32 = AtomicU32::new(0);

fn tell(a: Action) {
    if let Some(f) = ON.get() {
        f(a)
    }
}

fn data() -> NOTIFYICONDATAW {
    // SAFETY: a plain C struct for which all zeroes is valid.
    let mut d: NOTIFYICONDATAW = unsafe { zeroed() };
    d.cbSize = size_of::<NOTIFYICONDATAW>() as u32;
    d.hWnd = WINDOW.load(Ordering::SeqCst) as HWND;
    d.uID = 1;
    d
}

fn add_icon() -> bool {
    let mut d = data();
    d.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
    d.uCallbackMessage = FROM_ICON;
    d.hIcon = ICON.load(Ordering::SeqCst) as HICON;
    for (to, c) in d.szTip.iter_mut().zip(wide("Corkboard")) {
        *to = c;
    }
    // SAFETY: `d` is filled in and outlives the call.
    unsafe { Shell_NotifyIconW(NIM_ADD, &d) != 0 }
}

unsafe fn show_menu(w: HWND) {
    let m = CreatePopupMenu();
    for (a, text) in [(Action::Show, "Bring the board forward"), (Action::Note, "New note"), (Action::Settings, "Settings"), (Action::Quit, "Exit")] {
        AppendMenuW(m, MF_STRING, a as usize, wide(text).as_ptr());
    }
    SetMenuDefaultItem(m, Action::Show as u32, 0);
    let mut p = POINT { x: 0, y: 0 };
    GetCursorPos(&mut p);
    // Without this the menu stays open when something else is clicked.
    SetForegroundWindow(w);
    let picked = TrackPopupMenu(m, TPM_RETURNCMD | TPM_RIGHTBUTTON, p.x, p.y, 0, w, null_mut());
    DestroyMenu(m);
    act(picked as usize);
}

fn act(n: usize) {
    for a in [Action::Show, Action::Quit, Action::Note, Action::Settings] {
        if a as usize == n {
            tell(a);
        }
    }
}

unsafe extern "system" fn proc(w: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        FROM_ICON => {
            match lp as u32 {
                WM_LBUTTONUP => tell(Action::Show),
                WM_RBUTTONUP => show_menu(w),
                _ => {}
            }
            0
        }
        // Meant for the board, and sent to every window by tools such as taskkill.
        WM_CLOSE => 0,
        FROM_COPY => {
            act(wp);
            0
        }
        WM_DISPLAYCHANGE => {
            tell(Action::Screens);
            0
        }
        WM_SETTINGCHANGE => {
            if wp as u32 == SPI_SETWORKAREA {
                tell(Action::Screens);
            }
            0
        }
        // Explorer restarted, and forgot every icon.
        m if m != 0 && m == TASKBAR_CREATED.load(Ordering::SeqCst) => {
            add_icon();
            tell(Action::Screens);
            0
        }
        _ => DefWindowProcW(w, msg, wp, lp),
    }
}

/// Call on the thread that runs the window. `rgba` is a square picture.
pub fn start(dir: &Path, rgba: &[u8], side: i32, on: impl Fn(Action) + Send + Sync + 'static) {
    let _ = ON.set(Box::new(on));
    let bgra: Vec<u8> = rgba.chunks(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
    let mask = vec![0u8; (side * side / 8) as usize];
    let (class, title) = (wide(CLASS), wide(&dir.to_string_lossy()));
    // SAFETY: strings are null-terminated, buffers match the sizes given, and all outlive the calls.
    unsafe {
        let me = GetModuleHandleW(std::ptr::null());
        let mut c: WNDCLASSW = zeroed();
        c.lpfnWndProc = Some(proc);
        c.hInstance = me;
        c.lpszClassName = class.as_ptr();
        RegisterClassW(&c);
        let w = CreateWindowExW(0, class.as_ptr(), title.as_ptr(), WS_POPUP, 0, 0, 0, 0, null_mut(), null_mut(), me, std::ptr::null());
        WINDOW.store(w as isize, Ordering::SeqCst);
        ICON.store(CreateIcon(me, side, side, 1, 32, mask.as_ptr(), bgra.as_ptr()) as isize, Ordering::SeqCst);
        TASKBAR_CREATED.store(RegisterWindowMessageW(wide("TaskbarCreated").as_ptr()), Ordering::SeqCst);
        add_icon();
    }
}

pub fn stop() {
    // SAFETY: as in `add_icon`.
    unsafe { Shell_NotifyIconW(NIM_DELETE, &data()) };
}

/// Passes a wish on to the copy already running with this data folder, if there is one.
pub fn signal(dir: &Path, a: Action) -> bool {
    // SAFETY: both strings are null-terminated and outlive the call.
    unsafe {
        let w = FindWindowW(wide(CLASS).as_ptr(), wide(&dir.to_string_lossy()).as_ptr());
        if w.is_null() {
            return false;
        }
        let mut pid = 0;
        GetWindowThreadProcessId(w, &mut pid);
        // Lets it come to the front.
        AllowSetForegroundWindow(pid);
        PostMessageW(w, FROM_COPY, a as usize, 0) != 0
    }
}
