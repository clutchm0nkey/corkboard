//! Which part of which screen the board covers.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Clone, Debug, Serialize)]
pub struct Monitor {
    pub name: String,
    /// Without the taskbar.
    pub work: Rect,
    pub main: bool,
    /// 1.0 at 96 dots per inch.
    pub scale: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Fill,
    /// Leaves the first column of desktop icons free.
    Icons,
    Custom,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Placement {
    pub monitor: String,
    pub mode: Mode,
    /// For `Custom`: measured from the corner of the monitor's work area.
    pub rect: Rect,
}

const SMALLEST: (i32, i32) = (360, 260);
const ICON_COLUMN: f64 = 112.0;

pub fn find<'a>(name: &str, all: &'a [Monitor]) -> Option<&'a Monitor> {
    all.iter().find(|m| m.name == name).or_else(|| all.iter().find(|m| m.main)).or(all.first())
}

impl Placement {
    /// Falls back to the main screen while the chosen one is unplugged.
    pub fn on(&self, all: &[Monitor]) -> Option<Rect> {
        let m = find(&self.monitor, all)?;
        let s = m.work;
        Some(match self.mode {
            Mode::Fill => s,
            Mode::Icons => {
                let gap = (ICON_COLUMN * m.scale) as i32;
                Rect { x: s.x + gap, w: s.w - gap, ..s }
            }
            Mode::Custom => {
                let (w, h) = (self.rect.w.max(SMALLEST.0).min(s.w), self.rect.h.max(SMALLEST.1).min(s.h));
                Rect { x: s.x + self.rect.x.clamp(0, s.w - w), y: s.y + self.rect.y.clamp(0, s.h - h), w, h }
            }
        })
    }

    /// A spot on the desktop, given to whichever screen holds its middle.
    pub fn custom(at: Rect, all: &[Monitor]) -> Option<Placement> {
        let (cx, cy) = (at.x + at.w / 2, at.y + at.h / 2);
        let far = |m: &&Monitor| {
            let s = m.work;
            let dx = i64::from((s.x - cx).max(cx - s.x - s.w).max(0));
            let dy = i64::from((s.y - cy).max(cy - s.y - s.h).max(0));
            dx * dx + dy * dy
        };
        let m = all.iter().min_by_key(far)?;
        Some(Placement { monitor: m.name.clone(), mode: Mode::Custom, rect: Rect { x: at.x - m.work.x, y: at.y - m.work.y, ..at } })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screens() -> Vec<Monitor> {
        let m = |name: &str, x, main| Monitor { name: name.into(), work: Rect { x, y: 0, w: 1920, h: 1040 }, main, scale: 1.0 };
        vec![m("left", -1920, false), m("mid", 0, true)]
    }

    #[test]
    fn fills_the_chosen_screen_or_the_main_one() {
        let mut p = Placement { monitor: "left".into(), ..Default::default() };
        assert_eq!(p.on(&screens()).unwrap().x, -1920);
        p.monitor = "unplugged".into();
        assert_eq!(p.on(&screens()).unwrap().x, 0);
        p.mode = Mode::Icons;
        assert_eq!(p.on(&screens()).unwrap(), Rect { x: 112, y: 0, w: 1808, h: 1040 });
        assert_eq!(p.on(&[]), None);
    }

    #[test]
    fn a_custom_spot_comes_back_and_stays_on_screen() {
        let at = Rect { x: -1000, y: 50, w: 800, h: 600 };
        let p = Placement::custom(at, &screens()).unwrap();
        assert_eq!(p.monitor, "left");
        assert_eq!(p.on(&screens()), Some(at));
        let off = Placement::custom(Rect { x: 5000, y: -900, w: 10, h: 9000 }, &screens()).unwrap();
        assert_eq!(off.on(&screens()), Some(Rect { x: 1560, y: 0, w: 360, h: 1040 }));
    }
}
