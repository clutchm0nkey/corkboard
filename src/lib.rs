pub mod layer;
pub mod os;
pub mod place;
pub mod store;
pub mod tray;

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
