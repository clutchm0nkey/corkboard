//! Picture types that neither the browser nor Windows reads by itself: camera RAW, Photoshop,
//! JPEG XL, JPEG 2000, and those the `image` crate knows (TGA, EXR, HDR, DDS, QOI, PNM and so on).

use image::{metadata::Orientation, DynamicImage, ImageFormat, RgbaImage};
use std::io::Cursor;

/// `ext` helps only with types that can't be told from what's in the file.
pub fn read(data: &[u8], ext: &str) -> Option<DynamicImage> {
    // These parse files from anywhere. One that trips up on a damaged file mustn't take the board with it.
    std::panic::catch_unwind(|| read_any(data, ext)).ok().flatten()
}

fn read_any(data: &[u8], ext: &str) -> Option<DynamicImage> {
    if data.starts_with(b"8BPS") {
        return photoshop(data).or_else(|| largest_jpeg(data));
    }
    if data.starts_with(&[0xFF, 0x0A]) || data.starts_with(b"\0\0\0\x0cJXL ") {
        return DynamicImage::from_decoder(jxl_oxide::integration::JxlDecoder::new(Cursor::new(data)).ok()?).ok();
    }
    if data.starts_with(b"\0\0\0\x0cjP  ") || data.starts_with(&[0xFF, 0x4F, 0xFF, 0x51]) {
        return jpeg2000(data);
    }
    if let Ok(p) = image::load_from_memory(data) {
        return Some(p);
    }
    let by_name = ImageFormat::from_extension(ext).and_then(|f| image::load_from_memory_with_format(data, f).ok());
    by_name.or_else(|| camera_raw(data))
}

/// Every camera puts a finished JPEG in its RAW files, to show on its own screen.
pub fn camera_raw(data: &[u8]) -> Option<DynamicImage> {
    let mut p = largest_jpeg(data)?;
    if let Some(o) = orientation(data) {
        p.apply_orientation(o);
    }
    Some(p)
}

fn largest_jpeg(data: &[u8]) -> Option<DynamicImage> {
    let mut found: Vec<(u64, usize)> = data
        .windows(3)
        .enumerate()
        .filter(|(_, w)| *w == [0xFF, 0xD8, 0xFF])
        .filter_map(|(i, _)| Some((jpeg_size(&data[i..])?, i)))
        .collect();
    found.sort_unstable_by(|a, b| b.cmp(a));
    found.iter().take(4).find_map(|(_, i)| image::load_from_memory_with_format(&data[*i..], ImageFormat::Jpeg).ok())
}

/// Dots in a JPEG, if it's of an ordinary kind. RAW data itself is often a JPEG of a kind nothing shows.
fn jpeg_size(d: &[u8]) -> Option<u64> {
    let mut at = 2;
    loop {
        let m = d.get(at..at + 4)?;
        let len = usize::from(u16::from_be_bytes([m[2], m[3]]));
        match (m[0], m[1]) {
            (0xFF, 0xFF) => at += 1,
            (0xFF, 0xC0..=0xC2) => {
                let s = d.get(at + 5..at + 9)?;
                return Some(u64::from(u16::from_be_bytes([s[0], s[1]])) * u64::from(u16::from_be_bytes([s[2], s[3]])));
            }
            (0xFF, 0xC4 | 0xCC | 0xD0..=0xFE) if len >= 2 && m[1] != 0xD9 && m[1] != 0xDA => at += 2 + len,
            _ => return None,
        }
    }
}

/// Which way up the camera was held. Most RAW files, and TIFF, begin with the same kind of list.
pub fn orientation(d: &[u8]) -> Option<Orientation> {
    let little = match d.get(..2)? {
        b"II" => true,
        b"MM" => false,
        _ => return None,
    };
    let n16 = |i: usize| d.get(i..i + 2).map(|b| if little { u16::from_le_bytes([b[0], b[1]]) } else { u16::from_be_bytes([b[0], b[1]]) });
    let n32 = |i: usize| d.get(i..i + 4).and_then(|b| b.try_into().ok()).map(|b| if little { u32::from_le_bytes(b) } else { u32::from_be_bytes(b) });
    let list = n32(4)? as usize;
    let entry = (0..usize::from(n16(list)?)).map(|i| list + 2 + i * 12).find(|e| n16(*e) == Some(274))?;
    Orientation::from_exif(n16(entry + 8)? as u8)
}

fn jpeg2000(data: &[u8]) -> Option<DynamicImage> {
    DynamicImage::from_decoder(hayro_jpeg2000::Image::new(data, &Default::default()).ok()?).ok()
}

/// The finished picture that Photoshop saves along with the layers.
fn photoshop(d: &[u8]) -> Option<DynamicImage> {
    let n = |i: usize, len: usize| d.get(i..i + len).map(|b| b.iter().fold(0usize, |a, b| a << 8 | usize::from(*b)));
    // The second version, .psb, has room for larger pictures.
    let big = n(4, 2)? == 2;
    let (channels, h, w, depth, mode) = (n(12, 2)?, n(14, 4)?, n(18, 4)?, n(22, 2)?, n(24, 2)?);
    let colours = match mode {
        1 | 2 | 8 => 1,
        3 => 3,
        4 => 4,
        _ => return None,
    };
    if !matches!(depth, 8 | 16) || channels < colours || channels > 56 || w == 0 || h == 0 || w.checked_mul(h)? > 400_000_000 {
        return None;
    }
    let mut at = 26;
    let palette = at + 4;
    at = palette + n(at, 4)?;
    at += 4 + n(at, 4)?;
    at += if big { 8 + n(at, 8)? } else { 4 + n(at, 4)? };
    let (packed, row, used) = (n(at, 2)?, w * depth / 8, channels.min(colours + 1));
    at += 2;
    let mut planes = vec![vec![]; used];
    let entry = if big { 4 } else { 2 };
    let mut from = if packed == 1 { at + channels * h * entry } else { at };
    for (c, plane) in planes.iter_mut().enumerate() {
        for y in 0..h {
            let line = if packed == 1 {
                let len = n(at + (c * h + y) * entry, entry)?;
                from += len;
                unpack(d.get(from - len..from)?, row)?
            } else if packed == 0 {
                from += row;
                d.get(from - row..from)?.to_vec()
            } else {
                return None;
            };
            plane.extend(line.iter().step_by(depth / 8));
        }
    }
    let mut out = RgbaImage::new(w as u32, h as u32);
    for (i, p) in out.pixels_mut().enumerate() {
        let v = |c: usize| planes[c][i];
        let mix = |c: usize| (u16::from(v(c)) * u16::from(v(3)) / 255) as u8;
        // A channel more than the colours need is how see-through it is. With CMYK it's a spot ink.
        let a = if used > colours && colours != 4 { v(colours) } else { 255 };
        p.0 = match mode {
            2 => {
                let at = |k: usize| d.get(palette + k * 256 + usize::from(v(0))).copied().unwrap_or(0);
                [at(0), at(1), at(2), 255]
            }
            3 => [v(0), v(1), v(2), a],
            4 => [mix(0), mix(1), mix(2), 255],
            _ => [v(0), v(0), v(0), a],
        };
    }
    Some(out.into())
}

/// Runs of the same value are stored once, with a count.
fn unpack(mut d: &[u8], want: usize) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(want);
    while out.len() < want {
        let (k, rest) = d.split_first()?;
        d = match *k as i8 {
            -128 => rest,
            k if k >= 0 => {
                out.extend(rest.get(..k as usize + 1)?);
                &rest[k as usize + 1..]
            }
            k => {
                out.extend(std::iter::repeat_n(*rest.first()?, (1 - isize::from(k)) as usize));
                &rest[1..]
            }
        };
    }
    out.truncate(want);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture() -> DynamicImage {
        RgbaImage::from_fn(40, 20, |x, _| image::Rgba([if x < 20 { 250 } else { 5 }, 60, 60, 255])).into()
    }
    fn save(p: &DynamicImage, f: ImageFormat) -> Vec<u8> {
        let mut b = Cursor::new(vec![]);
        p.write_to(&mut b, f).unwrap();
        b.into_inner()
    }

    #[test]
    fn types_of_the_image_crate() {
        let p = picture();
        for (f, ext) in [(ImageFormat::Tga, "TGA"), (ImageFormat::Qoi, "qoi"), (ImageFormat::Pnm, "ppm"), (ImageFormat::Ico, "ico"), (ImageFormat::OpenExr, "exr"), (ImageFormat::Hdr, "hdr"), (ImageFormat::Farbfeld, "ff")] {
            let made = match f {
                ImageFormat::OpenExr | ImageFormat::Hdr => save(&p.to_rgb32f().into(), f),
                ImageFormat::Farbfeld => save(&p.to_rgba16().into(), f),
                _ => save(&p, f),
            };
            let got = read(&made, ext).unwrap_or_else(|| panic!("{ext}")).to_rgb8();
            assert_eq!(got.dimensions(), (40, 20), "{ext}");
            assert!(got.get_pixel(2, 2)[0] > 200 && got.get_pixel(37, 2)[0] < 60, "{ext}");
        }
    }

    #[test]
    fn a_camera_raw_shows_its_largest_picture_the_right_way_up() {
        // A list that says "turned a quarter", then a small preview, a large one, and unreadable data.
        let mut raw = b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0".to_vec();
        raw.extend(save(&picture().thumbnail(10, 5).to_rgb8().into(), ImageFormat::Jpeg));
        raw.extend(save(&picture().to_rgb8().into(), ImageFormat::Jpeg));
        raw.extend(b"\xFF\xD8\xFF\xC3\0\x0b\x08\x40\0\x40\0 not one of those");
        let got = read(&raw, "nef").unwrap().to_rgb8();
        assert_eq!(got.dimensions(), (20, 40));
        assert!(got.get_pixel(2, 2)[0] > 200 && got.get_pixel(2, 37)[0] < 60);
    }

    #[test]
    fn photoshop_plain_and_packed() {
        for (packed, depth) in [(0u16, 8u16), (1, 8), (0, 16)] {
            let mut d = b"8BPS\0\x01\0\0\0\0\0\0\0\x03\0\0\0\x02\0\0\0\x04".to_vec();
            d.extend(depth.to_be_bytes());
            d.extend([0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            d.extend(packed.to_be_bytes());
            if packed == 1 {
                d.extend([0, 2].repeat(6));
            }
            for v in [200u8, 200, 100, 100, 0, 0] {
                match (packed, depth) {
                    (1, _) => d.extend([-3i8 as u8, v]),
                    (_, 16) => d.extend([v, 7].repeat(4)),
                    _ => d.extend([v; 4]),
                }
            }
            let got = read(&d, "psd").unwrap().to_rgba8();
            assert_eq!((got.dimensions(), got.get_pixel(3, 1).0), ((4, 2), [200, 100, 0, 255]), "{packed} {depth}");
            assert!(read(&d[..d.len() - 3], "psd").is_none(), "cut short");
        }
    }

    #[test]
    fn nonsense_is_not_a_picture() {
        for d in [&b""[..], b"hello", b"8BPS\0\x01", b"\xFF\x0Anope", b"II*\0\xFF\xFF\xFF\xFF", b"\0\0\0\x0cjP  \r\n", b"\xFF\xD8\xFF"] {
            assert!(read(d, "nef").is_none());
        }
    }
}
