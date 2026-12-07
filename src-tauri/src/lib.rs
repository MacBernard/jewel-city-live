mod audio_capture;
mod db;
mod displays;
mod event_bus;
mod ew_importer;
mod pipeline;
mod remote_server;
mod stt_whisper;

use audio_capture::{
    list_audio_input_devices, spawn_wasapi_capture, ActiveCaptureHandle, AudioInputDeviceInfo,
};
use db::{AuditLogEntry, Database};
use displays::{close_output_window, list_displays, open_output_window, DisplayInfo};
use event_bus::{EventBus, DEFAULT_BUS_PORT};
use ew_importer::{
    execute_ew_import, is_easyworship_running, run_ew_dry_run, EwDryRunReport,
    EwExecuteImportResult,
};
use pipeline::{PipelineCoordinator, PipelineStatus};
use remote_server::{build_remote_info, spawn_mobile_remote_http, RemoteServerInfo};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use stt_whisper::{list_whisper_models, spawn_whisper_worker, WhisperModelInfo};
use tauri::{AppHandle, Manager, State};

pub struct AppState {
    pub db: Database,
    pub bus: EventBus,
    pub pipeline: PipelineCoordinator,
    pub app_data_dir: PathBuf,
    pub models_dir: PathBuf,
    pub active_capture: Mutex<Option<ActiveCaptureHandle>>,
}

#[tauri::command]
fn db_get_collection(state: State<'_, AppState>, namespace: String) -> Result<Vec<String>, String> {
    state.db.get_collection(&namespace).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_upsert_item(
    state: State<'_, AppState>,
    namespace: String,
    key: String,
    value_json: String,
) -> Result<(), String> {
    state
        .db
        .upsert_item(&namespace, &key, &value_json)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_item(state: State<'_, AppState>, namespace: String, key: String) -> Result<(), String> {
    state
        .db
        .delete_item(&namespace, &key)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn db_backup(state: State<'_, AppState>, destination_path: String) -> Result<String, String> {
    state.db.backup_to(PathBuf::from(destination_path))
}

#[tauri::command]
fn audit_append(state: State<'_, AppState>, entry: AuditLogEntry) -> Result<(), String> {
    state.db.append_audit_log(&entry).map_err(|e| e.to_string())
}

#[tauri::command]
fn audit_list(state: State<'_, AppState>, limit: Option<i64>) -> Result<Vec<AuditLogEntry>, String> {
    state
        .db
        .list_audit_log(limit.unwrap_or(100))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn bus_publish(state: State<'_, AppState>, event: Value) -> Result<(), String> {
    state.bus.publish(&event);
    Ok(())
}

#[tauri::command]
fn bus_port(state: State<'_, AppState>) -> u16 {
    state.bus.port
}

#[tauri::command]
fn remote_get_info(state: State<'_, AppState>) -> RemoteServerInfo {
    build_remote_info(state.bus.port)
}

#[tauri::command]
fn displays_list(app: AppHandle) -> Result<Vec<DisplayInfo>, String> {
    list_displays(&app)
}

#[tauri::command]
fn display_open(
    app: AppHandle,
    kind: String,
    monitor_index: Option<usize>,
    fullscreen: Option<bool>,
) -> Result<bool, String> {
    let fs = fullscreen.unwrap_or(true);
    match kind.as_str() {
        "output" => open_output_window(
            &app,
            "main-output",
            "Jewel City Live — Main Output",
            "output",
            monitor_index,
            fs,
        ),
        "stage" => open_output_window(
            &app,
            "stage-display",
            "Jewel City Live — Stage Display",
            "stage",
            monitor_index,
            fs,
        ),
        "obs" => open_output_window(
            &app,
            "obs-overlay",
            "Jewel City Live — OBS Alpha Lower Thirds",
            "obs",
            monitor_index,
            false,
        ),
        _ => Err(format!("Unknown display kind: {}", kind)),
    }
}

#[tauri::command]
fn display_close(app: AppHandle, kind: String) -> Result<bool, String> {
    let label = match kind.as_str() {
        "output" => "main-output",
        "stage" => "stage-display",
        _ => return Err(format!("Unknown display kind: {}", kind)),
    };
    close_output_window(&app, label)
}

#[tauri::command]
fn pipeline_status(state: State<'_, AppState>) -> PipelineStatus {
    state.pipeline.get_status()
}

#[tauri::command]
fn pipeline_set_mode(
    state: State<'_, AppState>,
    stt_mode: String,
    confirm_mode: String,
) -> PipelineStatus {
    state.pipeline.set_mode(stt_mode, confirm_mode)
}

#[tauri::command]
fn audio_list_devices() -> Result<Vec<AudioInputDeviceInfo>, String> {
    list_audio_input_devices()
}

#[tauri::command]
fn whisper_list_models(state: State<'_, AppState>) -> Vec<WhisperModelInfo> {
    list_whisper_models(&state.models_dir)
}

#[tauri::command]
fn audio_start_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    device_name: Option<String>,
    gain: Option<f32>,
    whisper_model: Option<String>,
) -> Result<String, String> {
    let mut guard = state.active_capture.lock().map_err(|e| e.to_string())?;
    if let Some(prev) = guard.take() {
        prev.stop();
    }
    let (pcm_tx, pcm_rx) = tokio::sync::mpsc::unbounded_channel();
    spawn_whisper_worker(
        app.clone(),
        state.models_dir.clone(),
        whisper_model.unwrap_or_else(|| "base.en".to_string()),
        pcm_rx,
    );
    let handle = spawn_wasapi_capture(app, device_name, gain.unwrap_or(1.0), pcm_tx)?;
    let chosen = handle.device_name.clone();
    *guard = Some(handle);
    Ok(chosen)
}

#[tauri::command]
fn audio_stop_capture(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.active_capture.lock().map_err(|e| e.to_string())?;
    if let Some(prev) = guard.take() {
        prev.stop();
    }
    Ok(())
}

#[tauri::command]
fn audio_set_gain(state: State<'_, AppState>, gain: f32) -> Result<(), String> {
    let guard = state.active_capture.lock().map_err(|e| e.to_string())?;
    if let Some(ref handle) = *guard {
        handle.set_gain(gain);
    }
    Ok(())
}

#[tauri::command]
fn ew_check_process() -> bool {
    is_easyworship_running()
}

#[tauri::command]
fn ew_dry_run(
    source_dir: String,
    existing_song_titles: Vec<String>,
) -> Result<EwDryRunReport, String> {
    run_ew_dry_run(&source_dir, &existing_song_titles)
}

#[tauri::command]
fn ew_execute_import(
    state: State<'_, AppState>,
    source_dir: String,
    existing_song_titles: Vec<String>,
    import_songs: bool,
    import_media: bool,
    import_presentations: bool,
) -> Result<EwExecuteImportResult, String> {
    execute_ew_import(
        &source_dir,
        &state.app_data_dir,
        &existing_song_titles,
        import_songs,
        import_media,
        import_presentations,
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let db_path = app_data_dir.join("jewel_city_live.db");
            let models_dir = app_data_dir.join("models");
            let db = Database::open(db_path).expect("Failed to open Jewel City Live SQLite database");

            let bus = EventBus::new(DEFAULT_BUS_PORT);
            // Bind LAN event bus + mobile remote HTTP server for hall Wi-Fi phone remote & Stage PC
            bus.spawn_server(true);
            spawn_mobile_remote_http(DEFAULT_BUS_PORT);

            app.manage(AppState {
                db,
                bus,
                pipeline: PipelineCoordinator::new(),
                app_data_dir,
                models_dir,
                active_capture: Mutex::new(None),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_get_collection,
            db_upsert_item,
            db_delete_item,
            db_backup,
            audit_append,
            audit_list,
            bus_publish,
            bus_port,
            remote_get_info,
            displays_list,
            display_open,
            display_close,
            pipeline_status,
            pipeline_set_mode,
            audio_list_devices,
            whisper_list_models,
            audio_start_capture,
            audio_stop_capture,
            audio_set_gain,
            ew_check_process,
            ew_dry_run,
            ew_execute_import,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Jewel City Live");
}
