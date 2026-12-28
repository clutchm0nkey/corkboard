//! Pictures the browser can't show, such as iPhone photos (HEIC) and scans (TIFF), read with
//! whatever Windows has for them.

use crate::store::Res;
use windows::{
    core::{Interface, Result},
    Win32::{
        Graphics::Imaging::*,
        System::Com::{CoCreateInstance, CoInitializeEx, IStream, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, STATFLAG_NONAME, STREAM_SEEK_SET},
        UI::Shell::SHCreateMemStream,
    },
};

const BIGGEST_SIDE: u32 = 2560;

/// The picture as PNG, no larger than the board has use for.
pub fn to_png(data: &[u8]) -> Res<Vec<u8>> {
    let heic = data.get(4..8) == Some(b"ftyp");
    // SAFETY: COM is started on this thread first, and every object is used on this thread only.
    unsafe { convert(data, &GUID_ContainerFormatPng) }.map_err(|_| {
        if heic {
            "Windows can't open this iPhone photo (HEIC) yet. Install \"HEIF Image Extensions\" and \"HEVC Video Extensions\" from the Microsoft Store, or send the photo to this PC as a JPG.".into()
        } else {
            "isn't a picture Corkboard can show. Try JPG, PNG, GIF, WebP or HEIC.".into()
        }
    })
}

unsafe fn convert(data: &[u8], kind: &windows::core::GUID) -> Result<Vec<u8>> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    let f: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
    let none = || windows::core::Error::from(windows::Win32::Foundation::E_FAIL);
    let from = SHCreateMemStream(Some(data)).ok_or_else(none)?;
    let frame = f.CreateDecoderFromStream(&from, std::ptr::null(), WICDecodeMetadataCacheOnDemand)?.GetFrame(0)?;
    let (mut w, mut h) = (0, 0);
    frame.GetSize(&mut w, &mut h)?;
    let k = (f64::from(BIGGEST_SIDE) / f64::from(w.max(h).max(1))).min(1.0);
    let (w, h) = (((f64::from(w) * k) as u32).max(1), ((f64::from(h) * k) as u32).max(1));
    let small = f.CreateBitmapScaler()?;
    small.Initialize(&frame, w, h, WICBitmapInterpolationModeFant)?;
    let plain = f.CreateFormatConverter()?;
    plain.Initialize(&small, &GUID_WICPixelFormat32bppBGRA, WICBitmapDitherTypeNone, None, 0.0, WICBitmapPaletteTypeCustom)?;

    let to: IStream = SHCreateMemStream(None).ok_or_else(none)?;
    let enc = f.CreateEncoder(kind, std::ptr::null())?;
    enc.Initialize(&to, WICBitmapEncoderNoCache)?;
    let mut out = None;
    enc.CreateNewFrame(&mut out, std::ptr::null_mut())?;
    let out = out.ok_or_else(none)?;
    out.Initialize(None)?;
    out.SetSize(w, h)?;
    out.WriteSource(&plain.cast::<IWICBitmapSource>()?, std::ptr::null())?;
    out.Commit()?;
    enc.Commit()?;

    let mut about = Default::default();
    to.Stat(&mut about, STATFLAG_NONAME)?;
    let mut png = vec![0u8; about.cbSize as usize];
    to.Seek(0, STREAM_SEEK_SET, None)?;
    let mut n = 0;
    to.Read(png.as_mut_ptr().cast(), png.len() as u32, Some(&mut n)).ok()?;
    png.truncate(n as usize);
    Ok(png)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 3 by 2 picture, uncompressed.
    fn tiff() -> Vec<u8> {
        let mut t = b"II*\0\x1a\0\0\0".to_vec();
        t.extend([200u8; 18]);
        let tags: [(u16, u16, u32, u32); 9] = [(256, 3, 1, 3), (257, 3, 1, 2), (258, 3, 1, 8), (259, 3, 1, 1), (262, 3, 1, 2), (273, 4, 1, 8), (277, 3, 1, 3), (278, 3, 1, 2), (279, 4, 1, 18)];
        t.extend((tags.len() as u16).to_le_bytes());
        for (a, b, c, d) in tags {
            t.extend(a.to_le_bytes());
            t.extend(b.to_le_bytes());
            t.extend(c.to_le_bytes());
            t.extend(d.to_le_bytes());
        }
        t.extend([0; 4]);
        t
    }

    #[test]
    fn a_scan_becomes_a_png() {
        let p = to_png(&tiff()).unwrap();
        assert_eq!(crate::store::picture_type(&p), Some("png"));
        assert_eq!((&p[16..20], &p[20..24]), (&[0, 0, 0, 3][..], &[0, 0, 0, 2][..]));
    }

    /// Only on a PC with Windows' HEIC extensions, so it's asked for by name.
    #[test]
    #[ignore]
    fn an_iphone_photo_becomes_a_png() {
        let big = include_bytes!("../docs/board.png");
        let heic = unsafe { convert(big, &GUID_ContainerFormatHeif) }.expect("no HEIC encoder on this PC");
        assert_eq!(&heic[4..8], b"ftyp");
        let _ = std::fs::write("target/photo.heic", &heic);
        assert!(to_png(&heic).unwrap().len() > 10_000);
    }

    #[test]
    fn anything_else_says_why_not() {
        assert!(to_png(b"hello").unwrap_err().contains("Try JPG"));
        assert!(to_png(b"\0\0\0\x18ftypheic....").unwrap_err().contains("iPhone"));
    }
}
