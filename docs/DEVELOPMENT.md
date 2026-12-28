# Working on Corkboard

Rust (tao + wry), with the board drawn in WebView2.

- `src/layer.rs` keeps the window at the back, and visible through "Show desktop". `src/place.rs`: which screen, how much of it. `src/store.rs`: saving. `src/os.rs`: installing itself, starting with Windows. `src/tray.rs`: the icon by the clock.
- `ui/app.js` is the board; `ui/stickers.js` the drawn stickers.
- The board is in `%LOCALAPPDATA%\Corkboard`: `board.json`, `board.bak` (up to 10 minutes or more older) and `images\`.

- `src/update.rs`: every copy installs the latest GitHub release by itself. It only accepts one signed with `%USERPROFILE%\.corkboard\release-key.pem`, which must never be uploaded. Without it, existing copies can't be updated any more, so keep a backup.

To release: raise `version` in Cargo.toml, write `docs/notes.md` (its bullets are shown in the app), then `./test.sh`, `./package.sh` and `./publish.sh`.

First time on a PC: `setup.ps1`. Then `./test.sh`, and `./package.sh` for the zip to give away.

Set `CORKBOARD_DATA` to a folder for a trial copy that doesn't touch the real board, install itself or start with Windows. With one running, `cargo run --example desktop_check` checks the window order on the real desktop (it presses Show desktop and back).

`tests/power.mjs` measures what moving lights cost, and checks that they rest while the board is covered. It opens small windows on the real desktop, so leave the PC unlocked and alone meanwhile.

The pictures on the GitHub page come from `node tests/pictures.mjs <Corkboard.exe> <work folder> <folder of .svg scenes>`. Without the scenes, it takes only the ones of the lights and decorations.
