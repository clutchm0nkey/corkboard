pub mod convert;
pub mod kinds;
pub mod layer;
pub mod os;
pub mod place;
pub mod store;
pub mod tray;
pub mod update;

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
