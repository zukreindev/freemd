use std::io::Error;
use std::mem;

use tauri::{Monitor, WebviewWindow};
use windows_sys::Win32::Foundation::RECT;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetWindowPlacement, SW_HIDE, SW_SHOWMAXIMIZED, SW_SHOWMINIMIZED, SetWindowPlacement,
    WINDOWPLACEMENT, WPF_RESTORETOMAXIMIZED,
};

use crate::error::AppError;
use crate::settings::WindowBox;

const MIN_WIDTH: f64 = 400.0;
const MIN_HEIGHT: f64 = 480.0;
const TITLE_BAR_HEIGHT: f64 = 44.0;
// enough of the title bar to drag the window back
const MIN_VISIBLE: f64 = 100.0;

struct Screen {
    area: RECT,
    scale: f64,
}

impl Screen {
    fn new(monitor: &Monitor) -> Self {
        let area = monitor.work_area();

        Self {
            area: rect(
                area.position.x,
                area.position.y,
                area.size.width as i32,
                area.size.height as i32,
            ),
            scale: monitor.scale_factor(),
        }
    }

    fn size(&self, stored: &WindowBox) -> (i32, i32) {
        let RECT {
            left,
            top,
            right,
            bottom,
        } = self.area;
        let width = f64::from(stored.width).max(MIN_WIDTH) * self.scale;
        let height = f64::from(stored.height).max(MIN_HEIGHT) * self.scale;

        (
            (width.round() as i32).min(right - left),
            (height.round() as i32).min(bottom - top),
        )
    }

    fn visible_width(&self, stored: &WindowBox) -> f64 {
        let left = f64::from(stored.x);
        let right = left + f64::from(self.size(stored).0);

        right.min(self.area.right.into()) - left.max(self.area.left.into())
    }

    fn is_in_reach(&self, stored: &WindowBox) -> bool {
        let title_bottom = f64::from(stored.y) + TITLE_BAR_HEIGHT * self.scale;

        self.visible_width(stored) >= MIN_VISIBLE * self.scale
            && title_bottom > self.area.top.into()
            && title_bottom <= self.area.bottom.into()
    }

    fn center(&self, stored: &WindowBox) -> RECT {
        let (width, height) = self.size(stored);
        let RECT {
            left,
            top,
            right,
            bottom,
        } = self.area;

        rect(
            left + (right - left - width) / 2,
            top + (bottom - top - height) / 2,
            width,
            height,
        )
    }
}

// the size is stored without the scale of the screen, the position as it is
pub fn read(window: &WebviewWindow) -> Result<WindowBox, AppError> {
    let placement = placement_of(window)?;
    let RECT {
        left,
        top,
        right,
        bottom,
    } = placement.rcNormalPosition;
    let scale = window.scale_factor().map_err(AppError::other)?;
    let unscaled = |length: i32| (f64::from(length) / scale).round() as u32;

    Ok(WindowBox {
        x: left,
        y: top,
        width: unscaled(right - left),
        height: unscaled(bottom - top),
        maximized: match placement.showCmd as i32 {
            SW_SHOWMAXIMIZED => true,
            SW_SHOWMINIMIZED => placement.flags & WPF_RESTORETOMAXIMIZED != 0,
            _ => false,
        },
    })
}

pub fn restore(window: &WebviewWindow, stored: Option<&WindowBox>) -> Result<(), AppError> {
    let primary = window.primary_monitor().map_err(AppError::other)?;
    let monitors = window.available_monitors().map_err(AppError::other)?;
    let screens: Vec<_> = primary.iter().chain(&monitors).map(Screen::new).collect();
    let Some(primary) = screens.first() else {
        return Ok(());
    };

    let target = match stored {
        Some(stored) => place(stored, &screens),
        None => primary.center(&read(window)?),
    };
    let placement = WINDOWPLACEMENT {
        showCmd: SW_HIDE as u32,
        rcNormalPosition: target,
        ..placement_of(window)?
    };
    let handle = window.hwnd().map_err(AppError::other)?.0;

    // moving to a screen with another scale changes the size, so it is set again there
    for _ in 0..2 {
        // SAFETY: the window is alive and the structure outlives the call
        if unsafe { SetWindowPlacement(handle, &placement) } == 0 {
            return Err(AppError::other(Error::last_os_error()));
        }
    }

    if stored.is_some_and(|stored| stored.maximized) {
        window.maximize().map_err(AppError::other)?;
    }

    Ok(())
}

fn placement_of(window: &WebviewWindow) -> Result<WINDOWPLACEMENT, AppError> {
    let handle = window.hwnd().map_err(AppError::other)?.0;
    let mut placement = WINDOWPLACEMENT {
        length: mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };

    // SAFETY: the window is alive and the structure has its own length in it
    if unsafe { GetWindowPlacement(handle, &mut placement) } == 0 {
        return Err(AppError::other(Error::last_os_error()));
    }

    Ok(placement)
}

fn place(stored: &WindowBox, screens: &[Screen]) -> RECT {
    let screen = screens
        .iter()
        .filter(|screen| screen.is_in_reach(stored))
        .max_by(|a, b| {
            let widths = [a, b].map(|screen| screen.visible_width(stored));
            widths[0].total_cmp(&widths[1])
        });

    screen.map_or_else(
        || screens[0].center(stored),
        |screen| {
            let (width, height) = screen.size(stored);
            rect(stored.x, stored.y, width, height)
        },
    )
}

fn rect(left: i32, top: i32, width: i32, height: i32) -> RECT {
    RECT {
        left,
        top,
        right: left + width,
        bottom: top + height,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAPTOP: Screen = screen([0, 0, 1920, 1040], 1.0);
    const LEFT: Screen = screen([-2560, 0, 0, 1392], 1.0);
    const DENSE: Screen = screen([1920, 0, 4800, 1752], 1.5);

    const fn screen([left, top, right, bottom]: [i32; 4], scale: f64) -> Screen {
        let area = RECT {
            left,
            top,
            right,
            bottom,
        };

        Screen { area, scale }
    }

    fn placed(stored: [i32; 4], screens: &[Screen]) -> [i32; 4] {
        let [x, y, width, height] = stored;
        let stored = WindowBox {
            x,
            y,
            width: width as u32,
            height: height as u32,
            maximized: false,
        };
        let RECT {
            left,
            top,
            right,
            bottom,
        } = place(&stored, screens);

        [left, top, right - left, bottom - top]
    }

    #[test]
    fn visible_window_stays_where_it_was() {
        for stored in [
            [100, 50, 1200, 820],
            [-8, 0, 900, 700],
            [-700, 300, 800, 600],
            [1820, 996, 800, 600],
        ] {
            assert_eq!(placed(stored, &[LAPTOP]), stored);
        }
        let on_second = [-2000, 100, 1200, 820];
        assert_eq!(placed(on_second, &[LAPTOP, LEFT]), on_second);
    }

    #[test]
    fn window_out_of_reach_is_centered() {
        let centered = [560, 220, 800, 600];
        for [x, y] in [
            [-2000, 100],
            [-701, 300],
            [1821, 300],
            [100, 997],
            [100, -45],
            [5000, 5000],
            [i32::MIN, i32::MAX],
        ] {
            assert_eq!(placed([x, y, 800, 600], &[LAPTOP]), centered);
        }
    }

    #[test]
    fn size_fits_the_minimum_and_the_screen() {
        assert_eq!(placed([10, 10, 0, 0], &[LAPTOP]), [10, 10, 400, 480]);
        assert_eq!(placed([0, 0, 9000, 9000], &[LAPTOP]), [0, 0, 1920, 1040]);
        assert_eq!(placed([-9999, 0, 9000, 9000], &[LAPTOP])[2..], [1920, 1040]);
    }

    #[test]
    fn size_follows_the_scale_of_its_screen() {
        assert_eq!(
            placed([2000, 100, 1200, 820], &[LAPTOP, DENSE]),
            [2000, 100, 1800, 1230]
        );
        assert_eq!(placed([2000, 0, 0, 0], &[DENSE])[2..], [600, 720]);
        assert_eq!(placed([0, 0, 1000, 800], &[DENSE])[2..], [1500, 1200]);
    }
}
