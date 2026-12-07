use serde::{Deserialize, Serialize};
use tauri::{window::Color, AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DisplayInfo {
    pub index: usize,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

pub const SECONDARY_WINDOW_LABELS: [&str; 3] = ["main-output", "stage-display", "obs-overlay"];

pub fn is_secondary_window(label: &str) -> bool {
    SECONDARY_WINDOW_LABELS.contains(&label)
}

pub fn list_displays(app: &AppHandle) -> Result<Vec<DisplayInfo>, String> {
    let primary = app.primary_monitor().map_err(|e| e.to_string())?;
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;

    let results = monitors
        .into_iter()
        .enumerate()
        .map(|(index, m)| {
            let pos = m.position();
            let size = m.size();
            let is_primary = primary
                .as_ref()
                .map(|p| p.position() == pos && p.size() == size)
                .unwrap_or(index == 0);
            DisplayInfo {
                index,
                name: m
                    .name()
                    .cloned()
                    .unwrap_or_else(|| format!("Display {}", index + 1)),
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                scale_factor: m.scale_factor(),
                is_primary,
            }
        })
        .collect();

    Ok(results)
}

/// Opens (or focuses) a secondary output/stage/OBS window.
/// IMPORTANT: Must ONLY be called from an `async` Tauri command or off the UI thread,
/// because calling `WebviewWindowBuilder::build()` synchronously inside a non-async
/// Tauri command deadlocks Windows WebView2 (producing a blank white frozen window).
pub fn open_output_window(
    app: &AppHandle,
    label: &str,
    title: &str,
    view_query: &str,
    monitor_index: Option<usize>,
    fullscreen: bool,
) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window(label) {
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(true);
    }

    let url = WebviewUrl::App(format!("index.html?view={}", view_query).into());
    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title(title)
        .decorations(!fullscreen)
        .always_on_top(fullscreen)
        .skip_taskbar(false)
        .disable_drag_drop_handler()
        .visible(true);

    // Paint pure black immediately on Output and Stage windows before the webview's first CSS frame
    // so the sanctuary projector NEVER flashes white.
    if view_query != "obs" {
        builder = builder.background_color(Color(0, 0, 0, 255));
    }

    if let Ok(monitors) = app.available_monitors() {
        let target = monitor_index
            .and_then(|idx| monitors.get(idx))
            .or_else(|| monitors.get(1))
            .or_else(|| monitors.first());

        if let Some(m) = target {
            let scale = m.scale_factor();
            let pos = m.position();
            let size = m.size();
            let logical_w = size.width as f64 / scale;
            let logical_h = size.height as f64 / scale;

            if fullscreen {
                builder = builder
                    .position(pos.x as f64 / scale, pos.y as f64 / scale)
                    .inner_size(logical_w, logical_h);
            } else {
                // Single-monitor windowed mode: size slightly inset so titlebar & close X are always reachable
                let w = (logical_w * 0.78).clamp(800.0, 1280.0);
                let h = (logical_h * 0.78).clamp(480.0, 760.0);
                builder = builder
                    .position(
                        pos.x as f64 / scale + 48.0,
                        pos.y as f64 / scale + 48.0,
                    )
                    .inner_size(w, h);
            }
        }
    }

    let window = builder.build().map_err(|e| e.to_string())?;
    if let Some(icon) = app.default_window_icon() {
        let _ = window.set_icon(icon.clone());
    }

    // Native CloseRequested -> set_fullscreen(false) + destroy() is enforced globally
    // in lib.rs Builder::on_window_event for all secondary windows so X always responds.
    if fullscreen {
        let _ = window.set_fullscreen(true);
    }

    Ok(true)
}

/// Reliably closes a secondary window even if its webview is dead/unresponsive,
/// exiting fullscreen first and using `destroy()` directly with a `close()` fallback.
pub fn close_output_window(app: &AppHandle, label: &str) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window(label) {
        let _ = existing.set_fullscreen(false);
        if existing.destroy().is_err() {
            existing.close().map_err(|e| e.to_string())?;
        }
        return Ok(true);
    }
    Ok(false)
}

/// Destroys all currently open secondary output/stage/overlay windows (called when main exits).
pub fn close_all_secondary_windows(app: &AppHandle) {
    for label in SECONDARY_WINDOW_LABELS {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.set_fullscreen(false);
            let _ = win.destroy();
        }
    }
}

pub fn open_window_devtools(app: &AppHandle, label: &str) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window(label) {
        win.open_devtools();
        return Ok(true);
    }
    Ok(false)
}
