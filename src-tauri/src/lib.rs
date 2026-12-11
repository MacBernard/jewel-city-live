mod audio_capture;
mod db;
mod displays;
mod event_bus;
mod ew_importer;
mod library;
mod media_index;
mod pipeline;
mod remote_server;
mod stt_whisper;
mod transcripts;
mod window_state;

use audio_capture::{
    list_audio_input_devices, spawn_wasapi_capture, ActiveCaptureHandle, AudioInputDeviceInfo,
    SharedVadState,
};
use db::{AuditLogEntry, Database};
use displays::{
    close_all_secondary_windows, close_output_window, is_secondary_window, list_displays,
    open_output_window, open_window_devtools, DisplayInfo,
};
use event_bus::{EventBus, DEFAULT_BUS_PORT};
use ew_importer::{
    execute_ew_import, is_easyworship_running, run_ew_dry_run, EwDryRunReport,
    EwExecuteImportResult, EW_SCAN_TIMEOUT_SECS,
};
use library::{
    check_drive_location, get_library_info, load_app_api_keys, move_library_safely,
    pick_folder_dialog, probe_library_folder, resolve_and_initialize_library_dir,
    save_app_api_keys, select_library_folder, AppApiKeys, DriveCheckResult, LibraryFolderProbe,
    LibraryInfo, LibraryMoveResult, DB_FILENAME,
};
use media_index::{
    import_media_files_to_library, pick_media_files_dialog, reindex_library_media,
    MediaReindexResult,
};
use pipeline::{PipelineCoordinator, PipelineStatus};
use remote_server::{build_remote_info, spawn_mobile_remote_http, RemoteServerInfo};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use stt_whisper::{
    append_pipeline_log, download_whisper_model, emit_diagnostics, emit_loud_error_public,
    list_whisper_models, next_worker_instance_id, probe_whisper_diagnostics, spawn_whisper_worker,
    validate_model_file_size, LastCalibrationRecord, NativeTranscriptErrorPayload,
    WhisperModelInfo, WorkerDiagnosticsPayload, TRANSCRIPT_ERROR_TOPIC,
};
use transcripts::{
    list_transcript_days, load_transcript_day, upsert_transcript_session, DailyTranscriptFile,
    TranscriptDaySummary, TranscriptSessionRecord,
};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct AppState {
    pub db: Database,
    pub bus: EventBus,
    pub pipeline: PipelineCoordinator,
    /// AppData directory — strictly for lightweight app configuration (`config.json`).
    pub app_data_dir: PathBuf,
    /// Active Data Library directory — holds SQLite DB, song library, media/, backups/, models/.
    pub library_dir: Mutex<PathBuf>,
    pub active_capture: Mutex<Option<ActiveCaptureHandle>>,
    /// Strict single-worker gate: remembers the last stopped worker's exit flag so Stop -> Listen
    /// can NEVER overlap two Whisper workers on the CPU.
    pub last_worker_exited: Mutex<Option<(String, String, Arc<AtomicBool>)>>,
    /// Tracks the previous worker's calibrated noise floor for Dec 7 calibration sanity checks (> 12 dB within 60s).
    pub last_calibration: Arc<Mutex<Option<LastCalibrationRecord>>>,
}

impl AppState {
    pub fn current_library_dir(&self) -> PathBuf {
        self.library_dir.lock().expect("library_dir lock poisoned").clone()
    }
}

#[tauri::command]
fn set_output_web(app: tauri::AppHandle, url: Option<String>) -> Result<(), String> {
    // B38: most websites refuse to render inside an iframe, so while a non-YouTube web
    // link is live the Main Output webview navigates to the real page. The app URL is
    // remembered so the deck can bring the output back when the live item changes.
    use tauri::Manager;

    static WEB_NAV: std::sync::OnceLock<std::sync::Mutex<Option<String>>> =
        std::sync::OnceLock::new();
    let cell = WEB_NAV.get_or_init(|| std::sync::Mutex::new(None));
    let mut stored = cell.lock().map_err(|_| "web nav state poisoned".to_string())?;

    let Some(win) = app.get_webview_window("main-output") else {
        return Ok(());
    };
    let current = win.url().map(|u| u.to_string()).unwrap_or_default();

    match url {
        Some(target) => {
            let parsed = tauri::Url::parse(&target).map_err(|e| e.to_string())?;
            if parsed.scheme() != "http" && parsed.scheme() != "https" {
                return Err("only http(s) web links can be projected".to_string());
            }
            let looks_like_app = current.starts_with("tauri://")
                || current.contains("tauri.localhost")
                || current.contains("localhost");
            if stored.is_none() && looks_like_app {
                *stored = Some(current.clone());
            }
            if current != target {
                let js = format!(
                    "location.replace({});",
                    serde_json::to_string(&target).map_err(|e| e.to_string())?
                );
                win.eval(&js).map_err(|e| e.to_string())?;
            }
        }
        None => {
            if let Some(app_url) = stored.take() {
                if current != app_url {
                    let js = format!(
                        "location.replace({});",
                        serde_json::to_string(&app_url).map_err(|e| e.to_string())?
                    );
                    win.eval(&js).map_err(|e| e.to_string())?;
                }
            }
        }
    }
    Ok(())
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
fn db_backup(
    state: State<'_, AppState>,
    destination_path: Option<String>,
) -> Result<String, String> {
    let dest = match destination_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p.trim()),
        _ => {
            let stamp = chrono::Local::now().format("%Y-%m-%d_%H%M%S");
            state
                .current_library_dir()
                .join("backups")
                .join(format!("jewel_city_presenter_backup_{}.db", stamp))
        }
    };
    state.db.backup_to(dest)
}

#[tauri::command]
fn library_get_info(app: AppHandle, state: State<'_, AppState>) -> LibraryInfo {
    let lib_dir = state.current_library_dir();
    let doc_dir = app.path().document_dir().ok();
    get_library_info(&state.app_data_dir, &lib_dir, doc_dir)
}

#[tauri::command]
fn library_check_drive(path: String) -> DriveCheckResult {
    check_drive_location(&path)
}

#[tauri::command]
fn library_probe_folder(path: String) -> LibraryFolderProbe {
    probe_library_folder(&path)
}

#[tauri::command]
fn library_select_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    folder_path: String,
    allow_removable: bool,
) -> Result<LibraryInfo, String> {
    let mut lib_guard = state.library_dir.lock().map_err(|e| e.to_string())?;
    let doc_dir = app.path().document_dir().ok();
    let info = select_library_folder(
        &state.app_data_dir,
        &folder_path,
        allow_removable,
        &state.db,
        doc_dir,
    )?;
    let new_dir = PathBuf::from(&info.library_path);
    *lib_guard = new_dir.clone();
    let _ = app.asset_protocol_scope().allow_directory(&new_dir, true);
    Ok(info)
}

#[tauri::command]
fn library_move(
    app: AppHandle,
    state: State<'_, AppState>,
    destination_path: String,
    allow_removable: bool,
) -> Result<LibraryMoveResult, String> {
    let mut lib_guard = state.library_dir.lock().map_err(|e| e.to_string())?;
    let doc_dir = app.path().document_dir().ok();
    let result = move_library_safely(
        &state.app_data_dir,
        &lib_guard,
        &destination_path,
        allow_removable,
        &state.db,
        doc_dir,
    )?;
    let new_dir = PathBuf::from(&result.new_path);
    *lib_guard = new_dir.clone();
    let _ = app.asset_protocol_scope().allow_directory(&new_dir, true);
    Ok(result)
}

#[tauri::command]
async fn library_pick_folder(initial_dir: Option<String>) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || pick_folder_dialog(initial_dir.as_deref()))
        .await
        .map_err(|e| format!("Folder dialog task failed: {}", e))?
}

#[tauri::command]
fn app_config_get_api_keys(state: State<'_, AppState>) -> AppApiKeys {
    load_app_api_keys(&state.app_data_dir)
}

#[tauri::command]
fn app_config_set_api_keys(
    state: State<'_, AppState>,
    keys: AppApiKeys,
) -> Result<AppApiKeys, String> {
    let library_dir = state.current_library_dir();
    save_app_api_keys(&state.app_data_dir, &library_dir, keys)
}

#[tauri::command]
async fn media_reindex_thumbnails(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<MediaReindexResult, String> {
    let library_dir = state.current_library_dir();
    let _ = app.asset_protocol_scope().allow_directory(&library_dir, true);
    let db_path = library_dir.join(DB_FILENAME);
    tauri::async_runtime::spawn_blocking(move || {
        let db = Database::open(db_path).map_err(|e| format!("Failed to open DB: {}", e))?;
        reindex_library_media(&library_dir, &db)
    })
    .await
    .map_err(|e| format!("Media re-index task failed: {}", e))?
}

#[tauri::command]
async fn media_pick_files() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(pick_media_files_dialog)
        .await
        .map_err(|e| format!("Media picker task failed: {}", e))?
}

#[tauri::command]
async fn media_import_files(
    app: AppHandle,
    state: State<'_, AppState>,
    source_paths: Vec<String>,
    folder: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<Vec<Value>, String> {
    let library_dir = state.current_library_dir();
    let _ = app.asset_protocol_scope().allow_directory(&library_dir, true);
    let tag_list = tags.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        import_media_files_to_library(&library_dir, &source_paths, folder.as_deref(), &tag_list)
    })
    .await
    .map_err(|e| format!("Media import task failed: {}", e))?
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
async fn display_open(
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
            "Jewel City Presenter — Main Output",
            "output",
            monitor_index,
            fs,
        ),
        "stage" => open_output_window(
            &app,
            "stage-display",
            "Jewel City Presenter — Stage Display",
            "stage",
            monitor_index,
            fs,
        ),
        "obs" => open_output_window(
            &app,
            "obs-overlay",
            "Jewel City Presenter — OBS Alpha Lower Thirds",
            "obs",
            monitor_index,
            false,
        ),
        _ => Err(format!("Unknown display kind: {}", kind)),
    }
}

#[tauri::command]
async fn display_close(app: AppHandle, kind: String) -> Result<bool, String> {
    let label = match kind.as_str() {
        "output" => "main-output",
        "stage" => "stage-display",
        "obs" => "obs-overlay",
        _ => return Err(format!("Unknown display kind: {}", kind)),
    };
    close_output_window(&app, label)
}

#[tauri::command]
async fn display_open_devtools(app: AppHandle, kind: String) -> Result<bool, String> {
    let label = match kind.as_str() {
        "output" => "main-output",
        "stage" => "stage-display",
        "obs" => "obs-overlay",
        "main" => "main",
        _ => return Err(format!("Unknown display kind: {}", kind)),
    };
    open_window_devtools(&app, label)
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
    let models_dir = state.current_library_dir().join("models");
    list_whisper_models(&models_dir)
}

#[tauri::command]
fn whisper_diagnostics_probe(
    state: State<'_, AppState>,
    model_id: Option<String>,
) -> WorkerDiagnosticsPayload {
    let library_dir = state.current_library_dir();
    let (active_worker_model, active_worker_id) = state
        .active_capture
        .lock()
        .ok()
        .and_then(|g| {
            g.as_ref()
                .map(|h| (Some(h.model_id.clone()), Some(h.worker_instance_id.clone())))
        })
        .unwrap_or((None, None));
    probe_whisper_diagnostics(
        &library_dir,
        model_id.as_deref().unwrap_or("base.en"),
        active_worker_model,
        active_worker_id,
    )
}

#[tauri::command]
async fn whisper_download_model(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
) -> Result<WhisperModelInfo, String> {
    let models_dir = state.current_library_dir().join("models");
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        download_whisper_model(&app_clone, &models_dir, &model_id)
    })
    .await
    .map_err(|e| format!("Model download task failed: {}", e))?
}

#[tauri::command]
fn audio_start_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    device_name: Option<String>,
    gain: Option<f32>,
    whisper_model: Option<String>,
) -> Result<String, String> {
    let library_dir = state.current_library_dir();
    let mut guard = state.active_capture.lock().map_err(|e| e.to_string())?;
    if let Some(prev) = guard.take() {
        let prev_id = prev.worker_instance_id.clone();
        let prev_model = prev.model_id.clone();
        let prev_exited = prev.worker_exited.clone();
        prev.stop();
        if let Ok(mut last) = state.last_worker_exited.lock() {
            *last = Some((prev_id, prev_model, prev_exited));
        }
    }

    // Strict single-worker gate: wait up to 5s for ANY previous worker (from Stop or Restart) to exit,
    // and refuse to spawn an overlapping second Whisper worker if it is still busy.
    let pending_prev = state.last_worker_exited.lock().ok().and_then(|l| l.clone());
    if let Some((prev_id, prev_model, prev_exited)) = pending_prev {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !prev_exited.load(Ordering::SeqCst) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
        if !prev_exited.load(Ordering::SeqCst) {
            let timeout_msg = format!(
                "Previous Whisper worker [{} • {}] is still finishing shutdown — wait a few seconds and click Listen again (prevented overlapping workers).",
                prev_id, prev_model
            );
            append_pipeline_log(&library_dir, &format!("ERROR [worker_shutdown_timeout]: {}", timeout_msg));
            let _ = app.emit(
                TRANSCRIPT_ERROR_TOPIC,
                NativeTranscriptErrorPayload {
                    stage: "worker_shutdown_timeout".to_string(),
                    message: timeout_msg.clone(),
                    model_id: prev_model,
                    model_path: String::new(),
                    timestamp_ms: chrono::Utc::now().timestamp_millis(),
                },
            );
            return Err(timeout_msg);
        }
        if let Ok(mut last) = state.last_worker_exited.lock() {
            *last = None;
        }
    }

    let chosen_model = whisper_model.unwrap_or_else(|| "base.en".to_string());

    // Bug 13.2 & Bug 16 #1: Validate compiled feature, model presence, AND exact byte-size integrity
    // BEFORE starting WASAPI capture or attempting any WhisperContext load.
    let mut precheck = probe_whisper_diagnostics(&library_dir, &chosen_model, None, None);
    if !precheck.local_whisper_compiled {
        let msg = "Offline whisper.cpp is NOT compiled into this build (Cargo feature `local-whisper` disabled).".to_string();
        precheck.load_state = "failed".to_string();
        emit_loud_error_public(&app, &library_dir, &mut precheck, "feature_check", msg.clone());
        return Err(msg);
    }
    if !precheck.model_exists {
        let msg = format!(
            "Whisper model {} is not downloaded (expected at {}). Click Download {} or switch to an installed model.",
            precheck.model_id, precheck.model_path, precheck.model_id
        );
        precheck.load_state = "failed".to_string();
        emit_loud_error_public(&app, &library_dir, &mut precheck, "model_missing", msg.clone());
        return Err(msg);
    }
    if let Err(corrupt_msg) = validate_model_file_size(&chosen_model, precheck.model_size_bytes) {
        precheck.load_state = "failed".to_string();
        emit_loud_error_public(&app, &library_dir, &mut precheck, "model_corrupt", corrupt_msg.clone());
        return Err(corrupt_msg);
    }

    let worker_instance_id = next_worker_instance_id();
    let worker_exited = Arc::new(AtomicBool::new(false));
    let shared_vad = Arc::new(SharedVadState::new());
    let (pcm_tx, pcm_rx) = std::sync::mpsc::sync_channel(128);
    spawn_whisper_worker(
        app.clone(),
        library_dir,
        chosen_model.clone(),
        worker_instance_id.clone(),
        worker_exited.clone(),
        state.last_calibration.clone(),
        shared_vad.clone(),
        pcm_rx,
    );
    let handle = spawn_wasapi_capture(
        app,
        device_name,
        gain.unwrap_or(1.0),
        chosen_model,
        worker_instance_id,
        worker_exited,
        shared_vad,
        pcm_tx,
    )?;
    let chosen = handle.device_name.clone();
    *guard = Some(handle);
    Ok(chosen)
}

#[tauri::command]
fn audio_stop_capture(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.active_capture.lock().map_err(|e| e.to_string())?;
    let stopped_model = guard.as_ref().map(|h| h.model_id.clone());
    if let Some(prev) = guard.take() {
        let prev_id = prev.worker_instance_id.clone();
        let prev_model = prev.model_id.clone();
        let prev_exited = prev.worker_exited.clone();
        prev.stop();
        if let Ok(mut last) = state.last_worker_exited.lock() {
            *last = Some((prev_id, prev_model, prev_exited));
        }
    }
    drop(guard);
    if let Some(model_id) = stopped_model {
        let library_dir = state.current_library_dir();
        let stopped_diag = probe_whisper_diagnostics(&library_dir, &model_id, None, None);
        emit_diagnostics(&app, &stopped_diag);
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
fn transcript_upsert_session(
    state: State<'_, AppState>,
    session: TranscriptSessionRecord,
) -> Result<TranscriptDaySummary, String> {
    let library_dir = state.current_library_dir();
    upsert_transcript_session(&library_dir, session)
}

#[tauri::command]
fn transcript_list_days(state: State<'_, AppState>) -> Result<Vec<TranscriptDaySummary>, String> {
    let library_dir = state.current_library_dir();
    list_transcript_days(&library_dir)
}

#[tauri::command]
fn transcript_load_day(
    state: State<'_, AppState>,
    date: String,
) -> Result<Option<DailyTranscriptFile>, String> {
    let library_dir = state.current_library_dir();
    load_transcript_day(&library_dir, &date)
}

#[tauri::command]
async fn ew_check_process() -> bool {
    tauri::async_runtime::spawn_blocking(is_easyworship_running)
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn ew_dry_run(
    app: AppHandle,
    state: State<'_, AppState>,
    source_dir: String,
    existing_song_titles: Vec<String>,
) -> Result<EwDryRunReport, String> {
    let library_dir = state.current_library_dir();
    let task = tauri::async_runtime::spawn_blocking(move || {
        run_ew_dry_run(&app, &library_dir, &source_dir, &existing_song_titles)
    });
    match tokio::time::timeout(std::time::Duration::from_secs(EW_SCAN_TIMEOUT_SECS), task).await {
        Ok(Ok(res)) => res,
        Ok(Err(e)) => Err(format!("EasyWorship scan worker panicked: {}", e)),
        Err(_) => Err(format!(
            "EasyWorship scan timed out after {} minutes. Check Data Library\\logs\\easyworship_scan.log for the last recorded step.",
            EW_SCAN_TIMEOUT_SECS / 60
        )),
    }
}

#[tauri::command]
async fn ew_execute_import(
    app: AppHandle,
    state: State<'_, AppState>,
    source_dir: String,
    existing_song_titles: Vec<String>,
    import_songs: bool,
    import_media: bool,
    import_presentations: bool,
) -> Result<EwExecuteImportResult, String> {
    let library_dir = state.current_library_dir();
    let task = tauri::async_runtime::spawn_blocking(move || {
        execute_ew_import(
            &app,
            &source_dir,
            &library_dir,
            &existing_song_titles,
            import_songs,
            import_media,
            import_presentations,
        )
    });
    match tokio::time::timeout(std::time::Duration::from_secs(EW_SCAN_TIMEOUT_SECS), task).await {
        Ok(Ok(res)) => res,
        Ok(Err(e)) => Err(format!("EasyWorship import worker panicked: {}", e)),
        Err(_) => Err(format!(
            "EasyWorship import timed out after {} minutes. Check Data Library\\logs\\easyworship_scan.log.",
            EW_SCAN_TIMEOUT_SECS / 60
        )),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Dec 7 hardening #1: Single-instance Windows named mutex guard.
        // Launching a second copy focuses the existing window instead of opening a duplicate mic pipeline.
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.unminimize();
                let _ = main_win.show();
                let _ = main_win.set_focus();
            }
        }))
        .on_window_event(|window, event| {
            let label = window.label();
            match event {
                tauri::WindowEvent::CloseRequested { .. } if is_secondary_window(label) => {
                    // B19: Never call api.prevent_close() + destroy() synchronously inside
                    // CloseRequested (deadlocks Win32 WM_CLOSE on tao/wry). Exit fullscreen and
                    // let Tauri close the window naturally so X and Alt+F4 ALWAYS work!
                    let _ = window.set_fullscreen(false);
                }
                tauri::WindowEvent::Destroyed if is_secondary_window(label) => {
                    let _ = window.app_handle().emit(
                        "display://state",
                        serde_json::json!({ "label": label, "open": false }),
                    );
                }
                tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
                    if label == "main" =>
                {
                    close_all_secondary_windows(window.app_handle());
                }
                _ => {}
            }
        })
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let doc_dir = app.path().document_dir().ok();

            // Keep ONLY configuration (config.json) in AppData; store DB, media, backups & models in Data Library
            let (library_dir, _first_run_pending) =
                resolve_and_initialize_library_dir(&app_data_dir, doc_dir);
            let _ = app
                .asset_protocol_scope()
                .allow_directory(&library_dir, true);

            let db_path = library_dir.join(DB_FILENAME);
            let db =
                Database::open(db_path).expect("Failed to open Jewel City Presenter SQLite database");

            let bus = EventBus::new(DEFAULT_BUS_PORT);
            // Bind LAN event bus + mobile remote HTTP server for hall Wi-Fi phone remote & Stage PC
            bus.spawn_server(true);
            spawn_mobile_remote_http(DEFAULT_BUS_PORT);

            app.manage(AppState {
                db,
                bus,
                pipeline: PipelineCoordinator::new(),
                app_data_dir: app_data_dir.clone(),
                library_dir: Mutex::new(library_dir),
                active_capture: Mutex::new(None),
                last_worker_exited: Mutex::new(None),
                last_calibration: Arc::new(Mutex::new(None)),
            });

            // Dec 10 2026: reopen the operator deck exactly as it was last closed
            // (size, position, maximized/fullscreen/minimized) before it shows.
            if let Some(main_window) = app.get_webview_window("main") {
                window_state::restore(&main_window, &app_data_dir);
                window_state::track(&main_window, app_data_dir);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_get_collection,
            db_upsert_item,
            db_delete_item,
            db_backup,
            library_get_info,
            library_check_drive,
            library_probe_folder,
            library_select_folder,
            library_move,
            library_pick_folder,
            app_config_get_api_keys,
            app_config_set_api_keys,
            set_output_web,
            media_reindex_thumbnails,
            media_pick_files,
            media_import_files,
            audit_append,
            audit_list,
            bus_publish,
            bus_port,
            remote_get_info,
            displays_list,
            display_open,
            display_close,
            display_open_devtools,
            pipeline_status,
            pipeline_set_mode,
            audio_list_devices,
            whisper_list_models,
            whisper_diagnostics_probe,
            whisper_download_model,
            audio_start_capture,
            audio_stop_capture,
            audio_set_gain,
            transcript_upsert_session,
            transcript_list_days,
            transcript_load_day,
            ew_check_process,
            ew_dry_run,
            ew_execute_import,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Jewel City Presenter");
}
