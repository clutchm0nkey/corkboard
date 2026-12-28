//! Puts WebView2Loader.dll next to the program, which can't start without it. The
//! webview2-com-sys crate ships the file but leaves copying it to the application.
//! Also puts assets/icon.ico in the program: there is no resource compiler here, so `object`
//! writes the object file one would have made.

use std::{env, fs, path::{Path, PathBuf}};

const ICON: u32 = 3;
const GROUP: u32 = 14;
const ENGLISH: u32 = 0x409;

fn main() {
    println!("cargo::rerun-if-changed=assets/icon.ico");
    let icon = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("icon.o");
    fs::write(&icon, object(&fs::read("assets/icon.ico").expect("assets/icon.ico"))).unwrap();
    println!("cargo::rustc-link-arg-bins={}", icon.display());
    println!("cargo::rerun-if-changed=build.rs");
    println!("cargo::rerun-if-changed=Cargo.lock");
    let home = env::var_os("CARGO_HOME")
        .map(PathBuf::from)
        .or_else(|| Some(PathBuf::from(env::var_os("USERPROFILE")?).join(".cargo")))
        .expect("a cargo home");
    let lock = fs::read_to_string("Cargo.lock").expect("Cargo.lock");
    let version = lock
        .split("name = \"webview2-com-sys\"")
        .nth(1)
        .and_then(|s| s.split('"').nth(1))
        .expect("webview2-com-sys in Cargo.lock");
    let dll = fs::read_dir(home.join("registry/src"))
        .expect("crate sources")
        .flatten()
        .map(|d| d.path().join(format!("webview2-com-sys-{version}/x64/WebView2Loader.dll")))
        .find(|p| p.exists())
        .expect("WebView2Loader.dll in the webview2-com-sys crate");
    let profile = env::var("PROFILE").unwrap();
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let dir: &Path = out.ancestors().find(|p| p.ends_with(&profile)).expect("the target folder");
    let to = dir.join("WebView2Loader.dll");
    // A running copy of the program keeps the file locked, which only matters if it has changed.
    if fs::read(&to).ok() != fs::read(&dll).ok() {
        fs::copy(&dll, &to).expect("copy WebView2Loader.dll");
    }
}

fn object(ico: &[u8]) -> Vec<u8> {
    // The .ico's own list, with the file offsets swapped for resource numbers.
    let count = u16::from_le_bytes([ico[4], ico[5]]) as usize;
    let mut group = ico[..6].to_vec();
    let mut data = vec![];
    for i in 0..count {
        let e = &ico[6 + i * 16..22 + i * 16];
        let at = |o: usize| u32::from_le_bytes(e[o..o + 4].try_into().unwrap()) as usize;
        group.extend(&e[..12]);
        group.extend((i as u16 + 1).to_le_bytes());
        data.push(ico[at(12)..at(12) + at(8)].to_vec());
    }
    data.push(group);

    // Three levels of folders (type, number, language), then where each piece is.
    let folder = |entries: &[(u32, u32)]| {
        let mut b = vec![0; 12];
        b.extend(0u16.to_le_bytes());
        b.extend((entries.len() as u16).to_le_bytes());
        for (id, to) in entries {
            b.extend(id.to_le_bytes());
            b.extend(to.to_le_bytes());
        }
        b
    };
    const SUB: u32 = 1 << 31;
    let n = count as u32;
    let icons = 16 + 2 * 8;
    let groups = icons + 16 + n * 8;
    let langs = groups + 16 + 8;
    let leaves = langs + (n + 1) * 24;
    let mut s = folder(&[(ICON, icons | SUB), (GROUP, groups | SUB)]);
    s.extend(folder(&(0..n).map(|i| (i + 1, (langs + i * 24) | SUB)).collect::<Vec<_>>()));
    s.extend(folder(&[(1, (langs + n * 24) | SUB)]));
    for i in 0..=n {
        s.extend(folder(&[(ENGLISH, leaves + i * 16)]));
    }
    let mut at = leaves + (n + 1) * 16;
    for d in &data {
        for v in [at, d.len() as u32, 0, 0] {
            s.extend(v.to_le_bytes());
        }
        at += (d.len() as u32).next_multiple_of(8);
    }
    for d in &data {
        s.extend(d);
        s.resize(s.len().next_multiple_of(8), 0);
    }

    // One .rsrc section; the linker turns each piece's offset into its final address.
    let relocs = 60 + s.len() as u32;
    let mut o = vec![];
    o.extend(0x8664u16.to_le_bytes());
    o.extend(1u16.to_le_bytes());
    for v in [0, relocs + (n + 1) * 10, 1] {
        o.extend(u32::to_le_bytes(v));
    }
    o.extend([0; 4]);
    o.extend(b".rsrc\0\0\0");
    for v in [0, 0, s.len() as u32, 60, relocs, 0, n + 1, 0x4030_0040] {
        o.extend(u32::to_le_bytes(v));
    }
    o.extend(s);
    for i in 0..=n {
        o.extend((leaves + i * 16).to_le_bytes());
        o.extend(0u32.to_le_bytes());
        o.extend(3u16.to_le_bytes()); // relative to the start of the program
    }
    o.extend(b".rsrc\0\0\0");
    o.extend(0u32.to_le_bytes());
    o.extend(1u16.to_le_bytes());
    o.extend(0u16.to_le_bytes());
    o.extend([3, 0]);
    o.extend(4u32.to_le_bytes());
    o
}
