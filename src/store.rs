//! What's on the board, kept in a folder: board.json, the copy before it, and the pictures.

use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

pub type Res<T> = Result<T, String>;
pub const BIGGEST_PICTURE: usize = 60 << 20;
const BACKUP_EVERY: Duration = Duration::from_secs(600);
const KEEP_UNUSED: Duration = Duration::from_secs(30 * 24 * 3600);

pub struct Store {
    dir: PathBuf,
}

#[derive(Debug, PartialEq)]
pub enum Loaded {
    /// Nothing saved yet.
    New,
    Board(Value),
    /// board.json couldn't be read, so this is the copy before it.
    Backup(Value),
}

fn read_board(path: &Path) -> Option<Value> {
    let v: Value = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    v["items"].is_array().then_some(v)
}

fn age(path: &Path) -> Option<Duration> {
    SystemTime::now().duration_since(fs::metadata(path).ok()?.modified().ok()?).ok()
}

/// Writes beside the file and then swaps, so a power cut leaves the old one or the new one.
pub fn write_whole(path: &Path, data: &[u8]) -> Res<()> {
    let tmp = path.with_extension("tmp");
    let go = || -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, path)
    };
    go().map_err(|e| format!("Couldn't save {}: {e}", path.display()))
}

/// Goes by what the file holds, not by its name.
pub fn picture_type(b: &[u8]) -> Option<&'static str> {
    Some(match b {
        [0x89, b'P', b'N', b'G', ..] => "png",
        [0xFF, 0xD8, 0xFF, ..] => "jpg",
        [b'G', b'I', b'F', b'8', ..] => "gif",
        [b'B', b'M', ..] => "bmp",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "webp",
        [_, _, _, _, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f' | b's', ..] => "avif",
        _ => return None,
    })
}

impl Store {
    pub fn open(dir: &Path) -> Res<Store> {
        fs::create_dir_all(dir.join("images")).map_err(|e| format!("Couldn't open {}: {e}", dir.display()))?;
        Ok(Store { dir: dir.into() })
    }

    pub fn load(&self) -> Loaded {
        let (now, before) = (self.dir.join("board.json"), self.dir.join("board.bak"));
        if let Some(v) = read_board(&now) {
            self.tidy(&v);
            return Loaded::Board(v);
        }
        if now.exists() {
            let _ = fs::copy(&now, self.dir.join("board.unreadable.json"));
        }
        read_board(&before).map_or(Loaded::New, Loaded::Backup)
    }

    pub fn save(&self, body: &[u8]) -> Res<()> {
        let v: Value = serde_json::from_slice(body).map_err(|e| format!("Not a board: {e}"))?;
        if !v["items"].is_array() {
            return Err("Not a board".into());
        }
        let (now, before) = (self.dir.join("board.json"), self.dir.join("board.bak"));
        if age(&before).is_none_or(|a| a > BACKUP_EVERY) && read_board(&now).is_some() {
            let _ = fs::copy(&now, &before);
            // A copied file keeps its old date, which would have this done on every save.
            let _ = fs::File::options().write(true).open(&before).and_then(|f| f.set_modified(SystemTime::now()));
        }
        write_whole(&now, body)
    }

    /// Keeps a picture, and says what it's called. The same picture twice is kept once.
    pub fn add_picture(&self, data: &[u8]) -> Res<String> {
        if data.len() > BIGGEST_PICTURE {
            return Err("That picture is too big.".into());
        }
        let ext = picture_type(data).ok_or("That isn't a picture Corkboard can show.")?;
        let name: String = Sha256::digest(data).iter().take(12).map(|b| format!("{b:02x}")).collect::<String>() + "." + ext;
        let path = self.dir.join("images").join(&name);
        if path.exists() {
            // In use again, so not to be tidied away as old.
            let _ = fs::File::options().write(true).open(&path).and_then(|f| f.set_modified(SystemTime::now()));
        } else {
            write_whole(&path, data)?;
        }
        Ok(name)
    }

    pub fn picture(&self, name: &str) -> Option<(Vec<u8>, String)> {
        let (stem, ext) = name.split_once('.')?;
        if !stem.chars().all(|c| c.is_ascii_hexdigit()) || !ext.chars().all(|c| c.is_ascii_alphanumeric()) {
            return None;
        }
        let kind = if ext == "jpg" { "jpeg" } else { ext };
        Some((fs::read(self.dir.join("images").join(name)).ok()?, format!("image/{kind}")))
    }

    /// Deletes pictures that were taken off the board long ago.
    fn tidy(&self, board: &Value) {
        let used = board.to_string() + &read_board(&self.dir.join("board.bak")).unwrap_or_default().to_string();
        for f in fs::read_dir(self.dir.join("images")).into_iter().flatten().flatten() {
            let old = age(&f.path()).is_some_and(|a| a > KEEP_UNUSED);
            if old && !used.contains(&*f.file_name().to_string_lossy()) {
                let _ = fs::remove_file(f.path());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Tmp(PathBuf);
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn store(name: &str) -> (Tmp, Store) {
        let d = std::env::temp_dir().join(format!("corkboard-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        (Tmp(d.clone()), Store::open(&d).unwrap())
    }
    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    #[test]
    fn a_board_comes_back() {
        let (_t, s) = store("back");
        assert_eq!(s.load(), Loaded::New);
        s.save(br#"{"items":[1]}"#).unwrap();
        assert_eq!(s.load(), Loaded::Board(serde_json::json!({"items":[1]})));
        assert!(s.save(b"{").is_err());
        assert!(s.save(b"{}").is_err());
        assert_eq!(s.load(), Loaded::Board(serde_json::json!({"items":[1]})), "a bad save changes nothing");
    }

    #[test]
    fn a_damaged_board_falls_back_to_the_copy() {
        let (t, s) = store("damaged");
        s.save(br#"{"items":[1]}"#).unwrap();
        s.save(br#"{"items":[1,2]}"#).unwrap();
        fs::write(t.0.join("board.json"), "\0\0\0").unwrap();
        assert_eq!(s.load(), Loaded::Backup(serde_json::json!({"items":[1]})));
        assert!(t.0.join("board.unreadable.json").exists());
        s.save(br#"{"items":[3]}"#).unwrap();
        assert_eq!(read_board(&t.0.join("board.bak")).unwrap()["items"][0], 1, "damage never replaces the copy");
    }

    #[test]
    fn pictures_are_kept_once_and_only_pictures() {
        let (t, s) = store("pictures");
        let n = s.add_picture(PNG).unwrap();
        assert_eq!(s.add_picture(PNG).unwrap(), n);
        assert_eq!(fs::read_dir(t.0.join("images")).unwrap().count(), 1);
        assert_eq!(s.picture(&n).unwrap(), (PNG.to_vec(), "image/png".into()));
        assert!(s.add_picture(b"<html>").is_err());
        for bad in ["../board.json", "..\\board.json", "board.json", "a/b.png", ""] {
            assert!(s.picture(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn only_old_unused_pictures_are_tidied() {
        let (t, s) = store("tidy");
        let (used, unused, fresh) = (s.add_picture(PNG).unwrap(), s.add_picture(b"GIF89a1").unwrap(), s.add_picture(b"GIF89a2").unwrap());
        let long_ago = SystemTime::now() - KEEP_UNUSED * 2;
        for n in [&used, &unused] {
            fs::File::options().write(true).open(t.0.join("images").join(n)).unwrap().set_modified(long_ago).unwrap();
        }
        s.save(format!(r#"{{"items":[{{"src":"{used}"}}]}}"#).as_bytes()).unwrap();
        s.load();
        assert!(s.picture(&used).is_some() && s.picture(&fresh).is_some());
        assert!(s.picture(&unused).is_none());
    }
}
