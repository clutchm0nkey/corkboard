#![windows_subsystem = "windows"]

use corkboard::{
    layer::Layer,
    os,
    place::{Mode, Placement, Rect},
    store::{write_whole, Loaded, Res, Store},
    tray::{self, Action},
    update::{self, Updater},
};
use serde_json::{json, Value};
use std::{
    borrow::Cow,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tao::{
    event::Event,
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{WindowBuilderExtWindows, WindowExtWindows},
    window::WindowBuilder,
};
use windows_sys::Win32::{
    Foundation::HWND,
    UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER},
};
use wry::{
    http::{Request, Response},
    NewWindowResponse, WebContext, WebViewBuilder, WebViewBuilderExtWindows,
};

const ICON: &[u8] = include_bytes!("../assets/icon.rgba");
const PAGES: [(&str, &str, &str); 4] = [
    ("/", "text/html", include_str!("../ui/index.html")),
    ("/style.css", "text/css", include_str!("../ui/style.css")),
    ("/app.js", "text/javascript", include_str!("../ui/app.js")),
    ("/stickers.js", "text/javascript", include_str!("../ui/stickers.js")),
];
// Nothing in a note can run, or reach the internet.
const POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'";

enum Msg {
    Tray(Action),
    /// Another window came to the front.
    Front,
    Page(String),
    /// A new version is in place.
    Update,
}

struct App {
    dir: PathBuf,
    store: Mutex<Store>,
    place: Mutex<Placement>,
    updater: Arc<Updater>,
}

type Reply = Response<Cow<'static, [u8]>>;

fn reply(status: u16, kind: &str, body: impl Into<Cow<'static, [u8]>>) -> Reply {
    Response::builder().status(status).header("Content-Type", kind).header("Content-Security-Policy", POLICY).body(body.into()).unwrap()
}

impl App {
    fn window(&self) -> Value {
        let (screens, place) = (os::monitors(), self.place.lock().unwrap().clone());
        json!({ "at": place.on(&screens), "on": corkboard::place::find(&place.monitor, &screens).map(|m| &m.name), "mode": place.mode, "screens": screens, "startup": os::starts_with_windows(),
            "version": update::VERSION, "auto": self.updater.auto(), "ready": self.updater.ready(), "news": self.updater.news() })
    }

    fn set_place(&self, p: Placement) {
        let _ = write_whole(&self.dir.join("window.json"), &serde_json::to_vec(&p).unwrap_or_default());
        *self.place.lock().unwrap() = p;
    }

    fn api(&self, what: &str, body: &[u8]) -> Res<Value> {
        let store = || self.store.lock().unwrap();
        match what {
            "board" => Ok(match store().load() {
                Loaded::New => json!({}),
                Loaded::Board(b) => json!({ "board": b }),
                Loaded::Backup(b) => json!({ "board": b, "backup": true }),
            }),
            "save" => store().save(body).map(|()| json!({})),
            "picture" => store().add_picture(body).map(|n| json!({ "name": n })),
            "covered" => Ok(json!(corkboard::layer::covered())),
            "window" => Ok(self.window()),
            "startup" => os::start_with_windows(body == b"true").map(|()| self.window()),
            "auto" => self.updater.set_auto(body == b"true").map(|()| self.window()),
            "seen" => self.updater.seen().map(|()| self.window()),
            "check" => self.updater.check().map(|_| self.window()),
            _ => Err("No such thing".into()),
        }
    }

    fn serve(&self, req: Request<Vec<u8>>) -> Reply {
        let path = req.uri().path();
        if let Some(what) = path.strip_prefix("/api/") {
            if req.method() != "POST" {
                return reply(405, "text/plain", &b""[..]);
            }
            if what == "convert" {
                return match corkboard::convert::to_png(req.body(), req.uri().query().unwrap_or("")) {
                    Ok(png) => reply(200, "image/png", png),
                    Err(e) => reply(400, "application/json", json!({ "error": e }).to_string().into_bytes()),
                };
            }
            if what == "fetch" {
                let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
                return match os::fetch(&String::from_utf8_lossy(req.body()), &self.dir.join(format!("fetch-{n}.tmp"))) {
                    Ok(data) => reply(200, "application/octet-stream", data),
                    Err(e) => reply(400, "application/json", json!({ "error": e }).to_string().into_bytes()),
                };
            }
            let (status, v) = match self.api(what, req.body()) {
                Ok(v) => (200, v),
                Err(e) => (400, json!({ "error": e })),
            };
            return reply(status, "application/json", v.to_string().into_bytes());
        }
        if let Some((data, kind)) = path.strip_prefix("/images/").and_then(|n| self.store.lock().unwrap().picture(n)) {
            return reply(200, &kind, data);
        }
        match PAGES.iter().find(|p| p.0 == path) {
            Some((_, kind, text)) => reply(200, &format!("{kind}; charset=utf-8"), text.as_bytes()),
            None => reply(404, "text/plain", &b""[..]),
        }
    }
}

fn main() {
    update::arrive();
    let dir = os::data_dir();
    let quit = std::env::args().any(|a| a == "--quit");
    if quit {
        tray::signal(&dir, Action::Quit);
        return;
    }
    if os::settle_in() || tray::signal(&dir, Action::Show) {
        return;
    }
    let store = match Store::open(&dir) {
        Ok(s) => s,
        Err(e) => return os::error_box(&format!("Corkboard can't start.\n\n{e}")),
    };
    // Two copies saving to one board would undo each other's work.
    let lock = std::fs::File::create(dir.join("lock"));
    if lock.as_ref().is_ok_and(|f| f.try_lock().is_err()) {
        return;
    }
    // The first time, it's set to start with Windows. After that, only if it still is: the entry
    // may have been switched off, and Corkboard may have moved.
    let place: Option<Placement> = std::fs::read(dir.join("window.json")).ok().and_then(|b| serde_json::from_slice(&b).ok());
    if !cfg!(debug_assertions) && (place.is_none() || os::starts_with_windows()) {
        let _ = os::start_with_windows(true);
    }
    let first = place.is_none();
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let proxy = Mutex::new(event_loop.create_proxy());
    let updater = Arc::new(Updater::new(&dir, move || {
        let _ = proxy.lock().unwrap().send_event(Msg::Update);
    }));
    updater.settled(!first);
    let app = Arc::new(App { dir: dir.clone(), store: Mutex::new(store), place: Mutex::new(place.unwrap_or_default()), updater: updater.clone() });
    if first {
        app.set_place(Placement::default());
    }
    let window = WindowBuilder::new()
        .with_title("Corkboard")
        .with_decorations(false)
        .with_undecorated_shadow(false)
        .with_transparent(true)
        .with_resizable(false)
        .with_skip_taskbar(true)
        // The page takes drops itself.
        .with_drag_and_drop(false)
        .with_focused(false)
        .with_inner_size(tao::dpi::PhysicalSize::new(800, 600))
        .build(&event_loop)
        .expect("a window");
    let hwnd = window.hwnd() as HWND;
    let sender = || {
        let p = Mutex::new(event_loop.create_proxy());
        move |m| {
            let _ = p.lock().unwrap().send_event(m);
        }
    };

    let send = sender();
    let mut layer = Layer::new(hwnd, move || send(Msg::Front));
    let fit = move |app: &App| {
        if let Some(r) = app.place.lock().unwrap().on(&os::monitors()) {
            // SAFETY: `hwnd` is the board's own window, which lives as long as the event loop.
            unsafe { SetWindowPos(hwnd, std::ptr::null_mut(), r.x, r.y, r.w, r.h, SWP_NOACTIVATE | SWP_NOZORDER) };
        }
    };
    fit(&app);

    let send = sender();
    tray::start(&dir, ICON, 32, move |a| send(Msg::Tray(a)));
    let mut context = WebContext::new(Some(dir.join("webview")));
    let (handler, send) = (app.clone(), sender());
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_transparent(true)
        .with_asynchronous_custom_protocol("corkboard".into(), move |_, req, responder| {
            let app = handler.clone();
            std::thread::spawn(move || responder.respond(app.serve(req)));
        })
        .with_ipc_handler(move |r| send(Msg::Page(r.into_body())))
        .with_url("corkboard://localhost/")
        // A link or file dropped in the wrong place mustn't replace the board.
        .with_navigation_handler(|url| url.starts_with("http://corkboard.localhost/") || url.starts_with("corkboard://localhost/"))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_browser_accelerator_keys(false)
        .with_default_context_menus(false)
        .with_hotkeys_zoom(false)
        .with_focused(false)
        .with_devtools(cfg!(debug_assertions))
        .build(&window);
    let webview = match webview {
        Ok(w) => w,
        Err(e) => {
            tray::stop();
            return os::error_box(&format!("Corkboard needs the Microsoft Edge WebView2 runtime, a free download from Microsoft.\n\n{e}"));
        }
    };

    update::watch(updater);

    // After a switch Windows takes a moment to put every window in its place.
    let mut settling: Option<Instant> = None;
    let mut closing: Option<Instant> = None;
    let mut again = false;
    event_loop.run(move |event, _, flow| {
        let _ = (&lock, &window, &context);
        let now = Instant::now();
        if settling.is_some() {
            layer.check();
            settling = settling.filter(|t| *t > now);
        }
        match event {
            Event::UserEvent(Msg::Front) => {
                settling = Some(now + Duration::from_millis(700));
                layer.check();
            }
            Event::UserEvent(Msg::Tray(Action::Quit)) => {
                // The page saves what it has, then asks to quit.
                closing = Some(now + Duration::from_secs(3));
                let _ = webview.evaluate_script("window.onClosing?onClosing():ipc.postMessage('{\"do\":\"quit\"}')");
            }
            Event::UserEvent(Msg::Tray(Action::Screens)) => {
                fit(&app);
                settling = Some(now + Duration::from_millis(700));
                let _ = webview.evaluate_script("window.onScreens?.()");
            }
            Event::UserEvent(Msg::Tray(a)) => {
                layer.show();
                let _ = webview.focus();
                let _ = webview.evaluate_script(&format!("window.onTray?.('{a:?}')"));
            }
            Event::UserEvent(Msg::Update) => {
                let _ = webview.evaluate_script("window.onUpdate?.()");
            }
            Event::UserEvent(Msg::Page(m)) => {
                let m: Value = serde_json::from_str(&m).unwrap_or_default();
                let screens = os::monitors();
                match m["do"].as_str() {
                    Some("quit") => closing = Some(now),
                    // The page has saved what it had.
                    Some("restart") => {
                        again = true;
                        closing = Some(now);
                    }
                    Some("place") => {
                        let mode = serde_json::from_value::<Mode>(m["mode"].clone()).unwrap_or_default();
                        app.set_place(Placement { monitor: m["screen"].as_str().unwrap_or("").into(), mode, rect: Rect::default() });
                        fit(&app);
                        let _ = webview.evaluate_script("window.onScreens?.()");
                    }
                    Some("bounds") => {
                        if let Some(p) = serde_json::from_value(m["at"].clone()).ok().and_then(|r| Placement::custom(r, &screens)) {
                            // Kept in memory while it's being dragged.
                            if m["done"] == true { app.set_place(p) } else { *app.place.lock().unwrap() = p }
                            fit(&app);
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
        *flow = match (closing, settling) {
            (Some(t), _) if t <= Instant::now() => {
                tray::stop();
                if std::mem::take(&mut again) {
                    update::restart();
                }
                ControlFlow::Exit
            }
            (Some(t), _) => ControlFlow::WaitUntil(t),
            (_, Some(_)) => ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(100)),
            _ => ControlFlow::Wait,
        };
    });
}
