//! Remembers the operator's last window size, position and state (Benedict,
//! Dec 10 2026: open exactly as it was last closed; maximized/fullscreen or
//! minimized last time -> the same next launch; first launch opens full-size).

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
pub struct SavedWindowState {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
    #[serde(default)]
    pub fullscreen: bool,
    #[serde(default)]
    pub minimized: bool,
}

impl SavedWindowState {
    fn fallback() -> Self {
        Self {
            x: 80,
            y: 60,
            width: 1440,
            height: 900,
            maximized: false,
            fullscreen: false,
            minimized: false,
        }
    }
}

pub fn state_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("window-state.json")
}

/// Applies the last-saved window geometry and state BEFORE the window is shown,
/// so the console never flashes at a wrong size. No saved state yet (first
/// launch): open full-size (maximized).
pub fn restore(window: &WebviewWindow, app_data_dir: &Path) {
    let saved = std::fs::read_to_string(state_path(app_data_dir))
        .ok()
        .and_then(|text| serde_json::from_str::<SavedWindowState>(&text).ok());

    if let Some(s) = saved {
        // Guard against impossible placements (e.g. Windows' off-screen -32000 coords).
        if s.x > -200 && s.y > -200 && s.width >= 400 && s.height >= 300 {
            let _ = window.set_position(PhysicalPosition::new(s.x, s.y));
            let _ = window.set_size(PhysicalSize::new(s.width, s.height));
        }
        if s.maximized {
            let _ = window.maximize();
        }
        if s.fullscreen {
            let _ = window.set_fullscreen(true);
        }
        if s.minimized {
            let _ = window.minimize();
        }
    } else {
        let _ = window.maximize();
    }
    let _ = window.show();
}

/// Records the operator's last window state so the next launch reopens the
/// same way: normal bounds while the window is normal (not maximized,
/// fullscreen or minimized), plus the maximized/fullscreen/minimized flags
/// captured at close time.
pub fn track(window: &WebviewWindow, app_data_dir: PathBuf) {
    let normal_bounds: Mutex<Option<SavedWindowState>> = Mutex::new(None);
    let w = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            if w.is_minimized().unwrap_or(true)
                || w.is_maximized().unwrap_or(false)
                || w.is_fullscreen().unwrap_or(false)
            {
                // Keep the last normal (restored, on-screen) bounds only.
                return;
            }
            if let (Ok(pos), Ok(size)) = (w.outer_position(), w.inner_size()) {
                *normal_bounds.lock().unwrap() = Some(SavedWindowState {
                    x: pos.x,
                    y: pos.y,
                    width: size.width,
                    height: size.height,
                    maximized: false,
                    fullscreen: false,
                    minimized: false,
                });
            }
        }
        WindowEvent::CloseRequested { .. } => {
            let saved = normal_bounds
                .lock()
                .unwrap()
                .clone()
                .unwrap_or_else(SavedWindowState::fallback);
            let saved = SavedWindowState {
                maximized: w.is_maximized().unwrap_or(false),
                fullscreen: w.is_fullscreen().unwrap_or(false),
                minimized: w.is_minimized().unwrap_or(false),
                ..saved
            };
            let _ = std::fs::write(
                state_path(&app_data_dir),
                serde_json::to_string(&saved).unwrap_or_default(),
            );
        }
        _ => {}
    });
}
