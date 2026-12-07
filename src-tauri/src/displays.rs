use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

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
        .visible(true);

    if let Ok(monitors) = app.available_monitors() {
        let target = monitor_index
            .and_then(|idx| monitors.get(idx))
            .or_else(|| monitors.get(1))
            .or_else(|| monitors.first());

        if let Some(m) = target {
            let scale = m.scale_factor();
            let pos = m.position();
            let size = m.size();
            builder = builder
                .position(pos.x as f64 / scale, pos.y as f64 / scale)
                .inner_size(size.width as f64 / scale, size.height as f64 / scale);
        }
    }

    let window = builder.build().map_err(|e| e.to_string())?;
    if fullscreen {
        let _ = window.set_fullscreen(true);
    }

    Ok(true)
}

pub fn close_output_window(app: &AppHandle, label: &str) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window(label) {
        existing.close().map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Ok(false)
}
