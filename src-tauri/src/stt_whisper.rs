use crate::audio_capture::SharedVadState;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    mpsc::{self, RecvTimeoutError},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use std::process::{Command, Stdio};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const TRANSCRIPT_TOPIC: &str = "pipeline://transcript";
pub const DIAGNOSTICS_TOPIC: &str = "pipeline://diagnostics";
pub const TRANSCRIPT_ERROR_TOPIC: &str = "pipeline://transcript_error";
pub const MODEL_DOWNLOAD_PROGRESS_TOPIC: &str = "pipeline://model_download_progress";

/// Bug 16: Hard watchdog timeout (90s) for WhisperContext::new_with_params + create_state.
pub const MODEL_LOAD_WATCHDOG_SECS: u64 = 90;
/// Bug 16: Post-READY capture-wiring guard window (10s with 0.0 raw chunks/s while meter is active).
pub const POST_READY_ZERO_CHUNKS_WARN_SECS: u64 = 10;

static WORKER_SEQ: AtomicU64 = AtomicU64::new(0);

#[cfg(feature = "local-whisper")]
static CACHED_WHISPER_CTX: std::sync::OnceLock<
    Mutex<Option<(String, Arc<whisper_rs::WhisperContext>)>>,
> = std::sync::OnceLock::new();

/// Generates a short unique, monotonically numbered worker instance ID (e.g. `w1-a4f2`)
/// so diagnostics emitted by two workers can never be mixed into one readout.
pub fn next_worker_instance_id() -> String {
    let seq = WORKER_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    let short_hex = &uuid::Uuid::new_v4().simple().to_string()[..4];
    format!("w{}-{}", seq, short_hex)
}

#[derive(Debug, Clone)]
pub struct LastCalibrationRecord {
    pub noise_floor_db: f32,
    pub calibrated_at: Instant,
    pub worker_instance_id: String,
    pub model_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperModelInfo {
    pub id: String,
    pub filename: String,
    pub size_mb: u32,
    pub expected_bytes: u64,
    pub actual_bytes: u64,
    pub installed: bool,
    pub integrity_ok: bool,
    pub path: String,
    pub compiled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelDownloadProgressPayload {
    pub model_id: String,
    pub filename: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub downloaded_mb: f32,
    pub total_mb: f32,
    pub percent: f32,
    pub status: String, // "downloading" | "completed" | "error"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeTranscriptPayload {
    pub id: String,
    pub text: String,
    pub is_final: bool,
    pub timestamp_ms: i64,
    pub engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativePipelineStatusPayload {
    pub message: String,
    pub engine: String,
    pub ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTranscriptErrorPayload {
    pub stage: String,
    pub message: String,
    pub model_id: String,
    pub model_path: String,
    pub timestamp_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerDiagnosticsPayload {
    pub active_cargo_features: String,
    pub local_whisper_compiled: bool,
    /// Selected model id being inspected or started
    pub model_id: String,
    /// Unique instance ID of the worker emitting this telemetry (e.g. `w1-a4f2`)
    pub worker_instance_id: Option<String>,
    /// The model the ACTIVE running worker is actually executing (`None` when stopped/failed)
    pub active_worker_model_id: Option<String>,
    pub worker_active: bool,
    /// Explicit load lifecycle state (Bug 16): "idle" | "loading" | "ready" | "stuck" | "failed"
    pub load_state: String,
    /// Elapsed milliseconds spent loading the current model
    pub load_elapsed_ms: u64,
    pub model_path: String,
    pub model_exists: bool,
    pub model_size_bytes: u64,
    pub model_expected_bytes: u64,
    pub model_integrity_ok: bool,
    pub model_loaded: bool,
    pub model_load_error: Option<String>,
    /// Legacy alias for `chunks_raw_total`
    pub chunks_total: u64,
    /// Legacy alias for `chunks_raw_per_sec`
    pub chunks_per_sec: f32,
    /// Raw PCM chunks received by the worker off the channel
    pub chunks_raw_total: u64,
    pub chunks_raw_per_sec: f32,
    /// Chunks that cleared the adaptive VAD voice gate
    pub chunks_gated_total: u64,
    pub chunks_gated_per_sec: f32,
    /// PCM channel send failures observed by WASAPI capture
    pub pcm_send_failures: u64,
    /// Adaptive VAD calibrated noise floor (dBFS)
    pub noise_floor_db: f32,
    /// Adaptive VAD trigger threshold = noise_floor + ~6 dB (dBFS)
    pub vad_threshold_db: f32,
    pub vad_calibrated: bool,
    /// Loud calibration sanity warning if noise floor jumped > 12 dB within 60s
    pub calibration_warning: Option<String>,
    /// Count of near-silence utterances dropped before inference to prevent Whisper hallucinations
    pub utterances_dropped_silence: u64,
    pub speech_windows_detected: u64,
    pub inference_attempts: u64,
    pub transcripts_emitted: u64,
    pub last_rms_db: f32,
    pub last_error: Option<String>,
    pub transcript_topic: String,
    pub log_path: String,
}

/// Official `ggerganov/whisper.cpp` GGML model size-integrity table (Bug 16).
/// Tuple: (model_id, filename, display_size_mb, exact_known_good_bytes)
pub const KNOWN_MODELS: [(&str, &str, u32, u64); 4] = [
    ("tiny.en", "ggml-tiny.en.bin", 75, 77_704_715),
    ("base.en", "ggml-base.en.bin", 142, 147_964_211),
    ("small.en", "ggml-small.en.bin", 466, 487_614_201),
    ("medium.en", "ggml-medium.en.bin", 1500, 1_533_774_781),
];

/// Looks up the known-good exact byte size for a model in `KNOWN_MODELS`.
pub fn expected_model_size_bytes(model_id: &str) -> Option<u64> {
    KNOWN_MODELS
        .iter()
        .find(|(id, _, _, _)| *id == model_id)
        .map(|(_, _, _, bytes)| *bytes)
}

/// Bug 16 #1: Validates a ggml model file's byte size against the known-good table BEFORE load.
/// Fails loudly on missing, truncated, or corrupt files so WhisperContext never hangs on bad data.
pub fn validate_model_file_size(model_id: &str, actual_bytes: u64) -> Result<(), String> {
    if actual_bytes == 0 {
        return Err(format!(
            "Whisper model {} file is missing or empty (0 bytes) — download the model first.",
            model_id
        ));
    }
    if let Some(expected) = expected_model_size_bytes(model_id) {
        if actual_bytes != expected {
            return Err(format!(
                "Whisper model {} file is incomplete/corrupt ({} bytes on disk, expected {} bytes) — re-download the model.",
                model_id, actual_bytes, expected
            ));
        }
        return Ok(());
    }
    if actual_bytes < 1_000_000 {
        return Err(format!(
            "Whisper model {} file is incomplete/corrupt ({} bytes) — re-download the model.",
            model_id, actual_bytes
        ));
    }
    Ok(())
}

pub fn is_whisper_compiled() -> bool {
    cfg!(feature = "local-whisper")
}

pub fn active_cargo_features_label() -> String {
    if cfg!(feature = "local-whisper") {
        "local-whisper".to_string()
    } else {
        "default (local-whisper OFF)".to_string()
    }
}

pub fn resolve_model_file(models_dir: &Path, model_id: &str) -> PathBuf {
    KNOWN_MODELS
        .iter()
        .find(|(id, _, _, _)| *id == model_id)
        .map(|(_, f, _, _)| models_dir.join(f))
        .unwrap_or_else(|| models_dir.join("ggml-base.en.bin"))
}

struct PipelineLogger {
    path: PathBuf,
    started_at: Instant,
}

impl PipelineLogger {
    fn new(library_dir: &Path) -> Self {
        let log_dir = library_dir.join("logs");
        let _ = fs::create_dir_all(&log_dir);
        Self {
            path: log_dir.join("transcription_pipeline.log"),
            started_at: Instant::now(),
        }
    }

    fn log(&self, line: &str) {
        let ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
        let elapsed = self.started_at.elapsed().as_millis();
        if let Ok(mut file) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
        {
            let _ = writeln!(file, "[{}] (+{}ms) {}", ts, elapsed, line);
        }
    }
}

/// Appends a standalone diagnostic line to `logs/transcription_pipeline.log`.
pub fn append_pipeline_log(library_dir: &Path, line: &str) {
    let logger = PipelineLogger::new(library_dir);
    logger.log(line);
}

/// RAII exit guard guaranteeing EVERY worker thread logs `WORKER EXIT` with its reason
/// and flips `worker_exited = true` even on early error return or unwind.
struct WorkerExitGuard {
    logger: PipelineLogger,
    worker_id: String,
    model_id: String,
    reason: String,
    exited_flag: Arc<AtomicBool>,
}

impl WorkerExitGuard {
    fn set_reason(&mut self, reason: impl Into<String>) {
        self.reason = reason.into();
    }
}

impl Drop for WorkerExitGuard {
    fn drop(&mut self) {
        self.logger.log(&format!(
            "=== WORKER EXIT [worker={} model={}] reason={} ===",
            self.worker_id, self.model_id, self.reason
        ));
        self.exited_flag.store(true, Ordering::SeqCst);
    }
}

/// Immediately inspects active Cargo features, exact model path/integrity, and active worker model/id.
pub fn probe_whisper_diagnostics(
    library_dir: &Path,
    model_id: &str,
    active_worker_model_id: Option<String>,
    worker_instance_id: Option<String>,
) -> WorkerDiagnosticsPayload {
    let models_dir = library_dir.join("models");
    let model_file = resolve_model_file(&models_dir, model_id);
    let model_size_bytes = fs::metadata(&model_file).map(|m| m.len()).unwrap_or(0);
    let model_expected_bytes = expected_model_size_bytes(model_id).unwrap_or(0);
    let model_exists = model_size_bytes > 0;
    let model_integrity_ok = validate_model_file_size(model_id, model_size_bytes).is_ok();
    let log_path = library_dir
        .join("logs")
        .join("transcription_pipeline.log")
        .to_string_lossy()
        .to_string();
    let worker_active = active_worker_model_id.is_some();

    WorkerDiagnosticsPayload {
        active_cargo_features: active_cargo_features_label(),
        local_whisper_compiled: is_whisper_compiled(),
        model_id: model_id.to_string(),
        worker_instance_id,
        active_worker_model_id,
        worker_active,
        load_state: if worker_active { "loading" } else { "idle" }.to_string(),
        load_elapsed_ms: 0,
        model_path: model_file.to_string_lossy().to_string(),
        model_exists,
        model_size_bytes,
        model_expected_bytes,
        model_integrity_ok,
        model_loaded: false,
        model_load_error: None,
        chunks_total: 0,
        chunks_per_sec: 0.0,
        chunks_raw_total: 0,
        chunks_raw_per_sec: 0.0,
        chunks_gated_total: 0,
        chunks_gated_per_sec: 0.0,
        pcm_send_failures: 0,
        noise_floor_db: -54.0,
        vad_threshold_db: -48.0,
        vad_calibrated: false,
        calibration_warning: None,
        utterances_dropped_silence: 0,
        speech_windows_detected: 0,
        inference_attempts: 0,
        transcripts_emitted: 0,
        last_rms_db: -60.0,
        last_error: None,
        transcript_topic: TRANSCRIPT_TOPIC.to_string(),
        log_path,
    }
}

pub fn list_whisper_models(models_dir: &Path) -> Vec<WhisperModelInfo> {
    let _ = fs::create_dir_all(models_dir);
    let compiled = is_whisper_compiled();
    KNOWN_MODELS
        .iter()
        .map(|(id, filename, size_mb, expected_bytes)| {
            let full_path = models_dir.join(filename);
            let actual_bytes = fs::metadata(&full_path).map(|m| m.len()).unwrap_or(0);
            let integrity_ok = validate_model_file_size(id, actual_bytes).is_ok();
            WhisperModelInfo {
                id: (*id).to_string(),
                filename: (*filename).to_string(),
                size_mb: *size_mb,
                expected_bytes: *expected_bytes,
                actual_bytes,
                installed: integrity_ok,
                integrity_ok,
                path: full_path.to_string_lossy().to_string(),
                compiled,
            }
        })
        .collect()
}

/// Downloads the EXACT requested `whisper.cpp` GGML model into `<library_dir>\models\` atomically,
/// verifies exact byte-size integrity before finalizing, and streams live MB progress.
pub fn download_whisper_model(
    app: &AppHandle,
    models_dir: &Path,
    model_id: &str,
) -> Result<WhisperModelInfo, String> {
    let (_, filename, size_mb, expected_bytes) = KNOWN_MODELS
        .iter()
        .find(|(id, _, _, _)| *id == model_id)
        .ok_or_else(|| format!("Unknown Whisper model id: {}", model_id))?;

    fs::create_dir_all(models_dir)
        .map_err(|e| format!("Failed to create models folder: {}", e))?;

    let target = models_dir.join(filename);
    let tmp = models_dir.join(format!("{}.downloading", filename));
    if tmp.exists() {
        let _ = fs::remove_file(&tmp);
    }

    let url = format!(
        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/{}",
        filename
    );
    let expected_total_bytes = (*expected_bytes).max((*size_mb as u64) * 1_048_576);

    let emit_progress = |downloaded_bytes: u64, status: &str| {
        let total = expected_total_bytes.max(downloaded_bytes).max(1);
        let pct = ((downloaded_bytes as f64 / total as f64) * 100.0).clamp(0.0, 100.0) as f32;
        let _ = app.emit(
            MODEL_DOWNLOAD_PROGRESS_TOPIC,
            ModelDownloadProgressPayload {
                model_id: model_id.to_string(),
                filename: (*filename).to_string(),
                downloaded_bytes,
                total_bytes: total,
                downloaded_mb: downloaded_bytes as f32 / 1_048_576.0,
                total_mb: total as f32 / 1_048_576.0,
                percent: if status == "completed" { 100.0 } else { pct },
                status: status.to_string(),
            },
        );
    };

    emit_progress(0, "downloading");

    #[cfg(target_os = "windows")]
    {
        let mut child = Command::new("curl.exe")
            .args([
                "-L",
                "--fail",
                "--silent",
                "--show-error",
                "-o",
                &tmp.to_string_lossy(),
                &url,
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| {
                emit_progress(0, "error");
                format!("Failed to launch curl.exe to download {}: {}", filename, e)
            })?;

        loop {
            match child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) => {
                    let bytes_so_far = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
                    emit_progress(bytes_so_far, "downloading");
                    std::thread::sleep(Duration::from_millis(250));
                }
                Err(e) => {
                    let _ = child.kill();
                    let _ = fs::remove_file(&tmp);
                    emit_progress(0, "error");
                    return Err(format!("Error monitoring download for {}: {}", filename, e));
                }
            }
        }

        let output = child.wait_with_output().map_err(|e| {
            let _ = fs::remove_file(&tmp);
            emit_progress(0, "error");
            format!("Failed reading download exit status for {}: {}", filename, e)
        })?;

        if !output.status.success() {
            let _ = fs::remove_file(&tmp);
            emit_progress(0, "error");
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "Download failed for {} (check internet connection): {}",
                filename,
                stderr.trim()
            ));
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = &url;
        emit_progress(0, "error");
        return Err("Model download via curl.exe is configured for Windows builds.".to_string());
    }

    let downloaded_size = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
    if let Err(integrity_err) = validate_model_file_size(model_id, downloaded_size) {
        let _ = fs::remove_file(&tmp);
        emit_progress(downloaded_size, "error");
        return Err(integrity_err);
    }

    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&tmp, &target).map_err(|e| {
        emit_progress(downloaded_size, "error");
        format!("Failed to save downloaded model {}: {}", filename, e)
    })?;

    emit_progress(downloaded_size, "completed");

    Ok(WhisperModelInfo {
        id: model_id.to_string(),
        filename: (*filename).to_string(),
        size_mb: *size_mb,
        expected_bytes: *expected_bytes,
        actual_bytes: downloaded_size,
        installed: true,
        integrity_ok: true,
        path: target.to_string_lossy().to_string(),
        compiled: is_whisper_compiled(),
    })
}

fn chunk_rms_db(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return -60.0;
    }
    let sum_sq: f64 = samples.iter().map(|&s| (s as f64) * (s as f64)).sum();
    let rms = (sum_sq / samples.len() as f64).sqrt() as f32;
    if rms > 1e-6 {
        (20.0 * rms.log10()).clamp(-60.0, 0.0)
    } else {
        -60.0
    }
}

/// Adaptive voice-activity detector (Bug 13.1):
/// Calibrates a rolling ambient noise floor during the first ~1.2s of audio using the 30th
/// percentile RMS, then triggers speech at `noise_floor + 6.0 dB` with a `2.5 dB` release hysteresis.
struct AdaptiveVad {
    calibration_rms: Vec<f32>,
    calibration_samples: usize,
    calibrated: bool,
    noise_floor_db: f32,
    trigger_threshold_db: f32,
    release_threshold_db: f32,
}

impl AdaptiveVad {
    const CALIBRATION_TARGET_SAMPLES: usize = 16_000 + 3_200; // ~1.2 seconds
    const TRIGGER_MARGIN_DB: f32 = 6.0;
    const RELEASE_HYSTERESIS_DB: f32 = 2.5;
    const FLOOR_MIN_DB: f32 = -58.0;
    const FLOOR_MAX_DB: f32 = -28.0;
    const GATE_MIN_DB: f32 = -52.0;
    const GATE_MAX_DB: f32 = -22.0;

    fn new() -> Self {
        let floor = -54.0;
        let trigger = (floor + Self::TRIGGER_MARGIN_DB).clamp(Self::GATE_MIN_DB, Self::GATE_MAX_DB);
        Self {
            calibration_rms: Vec::with_capacity(64),
            calibration_samples: 0,
            calibrated: false,
            noise_floor_db: floor,
            trigger_threshold_db: trigger,
            release_threshold_db: (trigger - Self::RELEASE_HYSTERESIS_DB).max(-55.0),
        }
    }

    fn recompute_gates(&mut self) {
        self.noise_floor_db = self
            .noise_floor_db
            .clamp(Self::FLOOR_MIN_DB, Self::FLOOR_MAX_DB);
        self.trigger_threshold_db = (self.noise_floor_db + Self::TRIGGER_MARGIN_DB)
            .clamp(Self::GATE_MIN_DB, Self::GATE_MAX_DB);
        self.release_threshold_db =
            (self.trigger_threshold_db - Self::RELEASE_HYSTERESIS_DB).max(-55.0);
    }

    fn evaluate(&mut self, rms_db: f32, sample_count: usize, currently_in_speech: bool) -> bool {
        if !self.calibrated {
            self.calibration_rms.push(rms_db);
            self.calibration_samples += sample_count;

            let mut sorted = self.calibration_rms.clone();
            sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let p30_idx = ((sorted.len() as f32) * 0.30).floor() as usize;
            self.noise_floor_db = sorted
                .get(p30_idx.min(sorted.len().saturating_sub(1)))
                .copied()
                .unwrap_or(-54.0);
            self.recompute_gates();

            if self.calibration_samples >= Self::CALIBRATION_TARGET_SAMPLES {
                self.calibrated = true;
            }
        }

        let gate = if currently_in_speech {
            self.release_threshold_db
        } else {
            self.trigger_threshold_db
        };
        let is_speech = rms_db >= gate;

        if self.calibrated && !currently_in_speech && !is_speech {
            self.noise_floor_db = self.noise_floor_db * 0.96 + rms_db * 0.04;
            self.recompute_gates();
        }

        is_speech
    }
}

#[cfg(feature = "local-whisper")]
fn clean_whisper_text(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let mut stripped = String::with_capacity(trimmed.len());
    let mut paren_depth = 0u32;
    let mut bracket_depth = 0u32;
    for ch in trimmed.chars() {
        match ch {
            '(' => paren_depth += 1,
            ')' if paren_depth > 0 => paren_depth -= 1,
            '[' => bracket_depth += 1,
            ']' if bracket_depth > 0 => bracket_depth -= 1,
            _ if paren_depth == 0 && bracket_depth == 0 => stripped.push(ch),
            _ => {}
        }
    }

    let cleaned = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
    let lower = cleaned.to_lowercase();
    const ARTIFACTS: [&str; 8] = [
        "blank audio",
        "silence",
        "music",
        "applause",
        "inaudible",
        "water rushing",
        "thank you.",
        "you",
    ];
    if cleaned.len() < 2 || ARTIFACTS.iter().any(|a| lower == *a) {
        return String::new();
    }
    cleaned
}

#[cfg(feature = "local-whisper")]
fn run_whisper_inference(
    state: &mut whisper_rs::WhisperState,
    audio: &[f32],
    threads: i32,
) -> Result<Option<String>, String> {
    let mut padded: Vec<f32>;
    let slice: &[f32] = if audio.len() < 16_800 {
        padded = Vec::with_capacity(16_800);
        padded.extend_from_slice(audio);
        padded.resize(16_800, 0.0);
        &padded
    } else {
        audio
    };

    let mut params =
        whisper_rs::FullParams::new(whisper_rs::SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(Some("en"));
    params.set_n_threads(threads);
    params.set_no_context(true);
    params.set_single_segment(true);
    params.set_no_timestamps(true);
    params.set_max_tokens(64);
    params.set_temperature(0.0);
    params.set_temperature_inc(0.0);
    params.set_suppress_blank(true);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);

    state.full(params, slice).map_err(|e| {
        format!(
            "whisper state.full failed ({} samples): {:?}",
            slice.len(),
            e
        )
    })?;

    let num_segments = state
        .full_n_segments()
        .map_err(|e| format!("whisper full_n_segments failed: {:?}", e))?;
    let mut text = String::new();
    for i in 0..num_segments {
        match state.full_get_segment_text(i) {
            Ok(seg) => {
                text.push_str(&seg);
                text.push(' ');
            }
            Err(e) => {
                return Err(format!(
                    "whisper full_get_segment_text({}) failed: {:?}",
                    i, e
                ));
            }
        }
    }
    let cleaned = clean_whisper_text(&text);
    if cleaned.is_empty() {
        Ok(None)
    } else {
        Ok(Some(cleaned))
    }
}

pub fn emit_diagnostics(app: &AppHandle, diag: &WorkerDiagnosticsPayload) {
    let _ = app.emit(DIAGNOSTICS_TOPIC, diag);
}

pub fn emit_loud_error_public(
    app: &AppHandle,
    library_dir: &Path,
    diag: &mut WorkerDiagnosticsPayload,
    stage: &str,
    message: String,
) {
    let logger = PipelineLogger::new(library_dir);
    emit_loud_error(app, &logger, diag, stage, message);
}

fn emit_loud_error(
    app: &AppHandle,
    logger: &PipelineLogger,
    diag: &mut WorkerDiagnosticsPayload,
    stage: &str,
    message: String,
) {
    let wid = diag.worker_instance_id.as_deref().unwrap_or("none");
    logger.log(&format!("ERROR [worker={} stage={}]: {}", wid, stage, message));
    diag.last_error = Some(message.clone());
    if stage == "model_load"
        || stage == "state_init"
        || stage == "model_missing"
        || stage == "model_corrupt"
        || stage == "load_watchdog_timeout"
    {
        diag.model_load_error = Some(message.clone());
    }
    emit_diagnostics(app, diag);
    let _ = app.emit(
        TRANSCRIPT_ERROR_TOPIC,
        NativeTranscriptErrorPayload {
            stage: stage.to_string(),
            message: message.clone(),
            model_id: diag.model_id.clone(),
            model_path: diag.model_path.clone(),
            timestamp_ms: chrono::Utc::now().timestamp_millis(),
        },
    );
    let _ = app.emit(
        "pipeline://status",
        NativePipelineStatusPayload {
            message,
            engine: format!("whisper.cpp ({})", diag.model_id),
            ready: false,
        },
    );
}

/// Consumes 16 kHz mono f32 PCM chunks from WASAPI capture on a dedicated worker thread,
/// with Bug 16 hardening:
/// 1. Pre-load byte-size integrity check against `KNOWN_MODELS`
/// 2. 90-second load watchdog running `WhisperContext::new_with_params + create_state` on `spawn_blocking`
/// 3. Live `loadState` (`loading` / `ready` / `stuck` / `failed`) + elapsed ms logging
/// 4. Post-READY 10s CAPTURE-WIRING guard via 1-second `recv_timeout` polling
pub fn spawn_whisper_worker(
    app: AppHandle,
    library_dir: PathBuf,
    model_id: String,
    worker_instance_id: String,
    worker_exited: Arc<AtomicBool>,
    last_calibration: Arc<Mutex<Option<LastCalibrationRecord>>>,
    shared_vad: Arc<SharedVadState>,
    pcm_rx: mpsc::Receiver<Vec<f32>>,
) {
    std::thread::spawn(move || {
        let mut exit_guard = WorkerExitGuard {
            logger: PipelineLogger::new(&library_dir),
            worker_id: worker_instance_id.clone(),
            model_id: model_id.clone(),
            reason: "unexpected_unwind".to_string(),
            exited_flag: worker_exited,
        };
        let models_dir = library_dir.join("models");
        let model_file = resolve_model_file(&models_dir, &model_id);
        let engine_label = format!("whisper.cpp ({})", model_id);

        let mut diag = probe_whisper_diagnostics(
            &library_dir,
            &model_id,
            Some(model_id.clone()),
            Some(worker_instance_id.clone()),
        );
        exit_guard.logger.log(&format!(
            "=== WORKER START [worker={}] features=[{}] model_id={} path={} exists={} bytes={} expected={} integrity={} topic={} ===",
            worker_instance_id,
            diag.active_cargo_features,
            diag.model_id,
            diag.model_path,
            diag.model_exists,
            diag.model_size_bytes,
            diag.model_expected_bytes,
            diag.model_integrity_ok,
            diag.transcript_topic
        ));
        emit_diagnostics(&app, &diag);

        #[cfg(not(feature = "local-whisper"))]
        {
            diag.worker_active = false;
            diag.active_worker_model_id = None;
            diag.load_state = "failed".to_string();
            emit_loud_error(
                &app,
                &exit_guard.logger,
                &mut diag,
                "feature_check",
                "Offline whisper.cpp is NOT compiled into this build (Cargo feature `local-whisper` disabled).".to_string(),
            );
            let _ = (&model_file, &shared_vad, &last_calibration, &pcm_rx);
            exit_guard.set_reason("feature_disabled");
            return;
        }

        #[cfg(feature = "local-whisper")]
        {
            // Bug 16 #1: Integrity check BEFORE any WhisperContext load attempt
            if !diag.model_exists {
                diag.worker_active = false;
                diag.active_worker_model_id = None;
                diag.load_state = "failed".to_string();
                let missing_msg = format!(
                    "Whisper model {} is missing at {} ({} bytes). Download {} or pick an installed model.",
                    diag.model_id, diag.model_path, diag.model_size_bytes, diag.model_id
                );
                emit_loud_error(&app, &exit_guard.logger, &mut diag, "model_missing", missing_msg);
                exit_guard.set_reason("model_missing");
                return;
            }
            if let Err(corrupt_msg) = validate_model_file_size(&model_id, diag.model_size_bytes) {
                diag.worker_active = false;
                diag.active_worker_model_id = None;
                diag.load_state = "failed".to_string();
                emit_loud_error(&app, &exit_guard.logger, &mut diag, "model_corrupt", corrupt_msg);
                exit_guard.set_reason("model_corrupt");
                return;
            }

            // Runtime CPU SIMD capability check (Bug 17 addendum #4):
            // CI builds compile whisper.cpp with AVX2+FMA; fail cleanly with an explicit banner
            // instead of risking SIGILL / crash on pre-2013 CPUs without AVX2.
            #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
            {
                let has_avx2 = std::is_x86_feature_detected!("avx2");
                let has_fma = std::is_x86_feature_detected!("fma");
                exit_guard.logger.log(&format!(
                    "[worker={}] CPU SIMD check: avx2={} fma={}",
                    worker_instance_id, has_avx2, has_fma
                ));
                if !has_avx2 {
                    diag.worker_active = false;
                    diag.active_worker_model_id = None;
                    diag.load_state = "failed".to_string();
                    emit_loud_error(
                        &app,
                        &exit_guard.logger,
                        &mut diag,
                        "cpu_unsupported",
                        "This PC's CPU lacks AVX2 required by this Offline Whisper build — switch to Online mode (Gemini / Deepgram) or use a generic build.".to_string(),
                    );
                    exit_guard.set_reason("cpu_unsupported");
                    return;
                }
            }

            // Bug 16 #2 & #4: Load WhisperContext + create_state on spawn_blocking under a 90s watchdog,
            // logging exact elapsed ms on both start and completion.
            let load_started = Instant::now();
            diag.load_state = "loading".to_string();
            diag.load_elapsed_ms = 0;
            emit_diagnostics(&app, &diag);

            exit_guard.logger.log(&format!(
                "[worker={}] Loading WhisperContext ({}) from {} (elapsed=0ms, watchdog={}s)...",
                worker_instance_id,
                model_id,
                model_file.display(),
                MODEL_LOAD_WATCHDOG_SECS
            ));

            let (load_tx, load_rx) = mpsc::channel::<
                Result<(Arc<whisper_rs::WhisperContext>, whisper_rs::WhisperState, bool), String>,
            >();
            let model_path_for_loader = model_file.to_string_lossy().to_string();
            let model_id_for_loader = model_id.clone();

            tauri::async_runtime::spawn_blocking(move || {
                let cache = CACHED_WHISPER_CTX.get_or_init(|| Mutex::new(None));
                let cached_ctx = {
                    let guard = cache.lock().unwrap_or_else(|p| p.into_inner());
                    guard
                        .as_ref()
                        .filter(|(p, _)| *p == model_path_for_loader)
                        .map(|(_, c)| c.clone())
                };

                let res = if let Some(ctx_arc) = cached_ctx {
                    match ctx_arc.create_state() {
                        Ok(state) => Ok((ctx_arc, state, true)),
                        Err(e) => {
                            // Invalidate broken/stale cached context on state init error
                            let mut guard = cache.lock().unwrap_or_else(|p| p.into_inner());
                            *guard = None;
                            Err(format!(
                                "Failed to create Whisper inference state from cache (cache cleared): {:?}",
                                e
                            ))
                        }
                    }
                } else {
                    let mut ctx_params = whisper_rs::WhisperContextParameters::default();
                    ctx_params.use_gpu(false);
                    whisper_rs::WhisperContext::new_with_params(&model_path_for_loader, ctx_params)
                        .map_err(|e| {
                            format!(
                                "Failed to load Whisper model {} from {}: {:?}",
                                model_id_for_loader, model_path_for_loader, e
                            )
                        })
                        .and_then(|ctx| {
                            let ctx_arc = Arc::new(ctx);
                            // Validate create_state() BEFORE caching so a half-initialized context can NEVER enter RAM cache
                            let state = ctx_arc.create_state().map_err(|e| {
                                format!("Failed to create Whisper inference state: {:?}", e)
                            })?;
                            let mut guard = cache.lock().unwrap_or_else(|p| p.into_inner());
                            *guard = Some((model_path_for_loader.clone(), ctx_arc.clone()));
                            Ok((ctx_arc, state, false))
                        })
                };
                let _ = load_tx.send(res);
            });

            let watchdog_limit = Duration::from_secs(MODEL_LOAD_WATCHDOG_SECS);
            let (_ctx, mut state) = loop {
                match load_rx.recv_timeout(Duration::from_secs(1)) {
                    Ok(Ok((ctx_arc, st, from_cache))) => {
                        let elapsed_ms = load_started.elapsed().as_millis() as u64;
                        diag.load_elapsed_ms = elapsed_ms;
                        exit_guard.logger.log(&format!(
                            "[worker={}] WhisperContext {} ({} CPU mode) in {}ms.",
                            worker_instance_id,
                            if from_cache { "reused from RAM cache" } else { "loaded" },
                            model_id,
                            elapsed_ms
                        ));
                        break (ctx_arc, st);
                    }
                    Ok(Err(load_err)) => {
                        let elapsed_ms = load_started.elapsed().as_millis() as u64;
                        diag.load_elapsed_ms = elapsed_ms;
                        diag.worker_active = false;
                        diag.active_worker_model_id = None;
                        diag.load_state = "failed".to_string();
                        emit_loud_error(
                            &app,
                            &exit_guard.logger,
                            &mut diag,
                            "model_load",
                            format!("{} (failed after {}ms)", load_err, elapsed_ms),
                        );
                        exit_guard.set_reason("model_load_failed");
                        return;
                    }
                    Err(RecvTimeoutError::Disconnected) => {
                        let elapsed_ms = load_started.elapsed().as_millis() as u64;
                        diag.load_elapsed_ms = elapsed_ms;
                        diag.worker_active = false;
                        diag.active_worker_model_id = None;
                        diag.load_state = "failed".to_string();
                        emit_loud_error(
                            &app,
                            &exit_guard.logger,
                            &mut diag,
                            "model_load",
                            format!(
                                "Whisper model loader thread crashed for {} after {}ms — re-download the model.",
                                model_id, elapsed_ms
                            ),
                        );
                        exit_guard.set_reason("model_loader_panicked");
                        return;
                    }
                    Err(RecvTimeoutError::Timeout) => {
                        let elapsed = load_started.elapsed();
                        let elapsed_ms = elapsed.as_millis() as u64;
                        diag.load_elapsed_ms = elapsed_ms;
                        if elapsed >= watchdog_limit {
                            diag.worker_active = false;
                            diag.active_worker_model_id = None;
                            diag.load_state = "stuck".to_string();
                            let timeout_msg = format!(
                                "model load hung for {} after {}s ({}ms) — restart Listen or re-download the model",
                                model_id, MODEL_LOAD_WATCHDOG_SECS, elapsed_ms
                            );
                            if let Some(cache) = CACHED_WHISPER_CTX.get() {
                                let mut guard = cache.lock().unwrap_or_else(|p| p.into_inner());
                                *guard = None;
                            }
                            emit_loud_error(
                                &app,
                                &exit_guard.logger,
                                &mut diag,
                                "load_watchdog_timeout",
                                timeout_msg,
                            );
                            exit_guard.set_reason("load_watchdog_timeout");
                            return;
                        }
                        // Update UI elapsed load time every second so LOADING -> STUCK is always honest
                        if elapsed >= Duration::from_secs(60) {
                            diag.load_state = "stuck".to_string();
                        }
                        emit_diagnostics(&app, &diag);
                    }
                }
            };

            // Use physical-core estimate (logical / 2) to avoid hyperthread thrashing on dual-core CPUs
            let threads = std::thread::available_parallelism()
                .map(|n| ((n.get() / 2).clamp(1, 4)) as i32)
                .unwrap_or(2);

            let mut vad = AdaptiveVad::new();
            shared_vad.update_gate(vad.noise_floor_db, vad.trigger_threshold_db, false);

            diag.model_loaded = true;
            diag.load_state = "ready".to_string();
            diag.worker_active = true;
            diag.active_worker_model_id = Some(model_id.clone());
            diag.model_load_error = None;
            diag.last_error = None;
            diag.noise_floor_db = vad.noise_floor_db;
            diag.vad_threshold_db = vad.trigger_threshold_db;
            diag.vad_calibrated = false;
            emit_diagnostics(&app, &diag);

            exit_guard.logger.log(&format!(
                "[worker={}] Worker READY: model={} load_ms={} threads={} initial_floor={:.1}dB initial_gate={:.1}dB topic={}",
                worker_instance_id, model_id, diag.load_elapsed_ms, threads, vad.noise_floor_db, vad.trigger_threshold_db, TRANSCRIPT_TOPIC
            ));

            let _ = app.emit(
                "pipeline://status",
                NativePipelineStatusPayload {
                    message: format!(
                        "Offline whisper.cpp ({} • {}) loaded in {}ms ({} threads) — calibrating adaptive noise floor...",
                        model_id, worker_instance_id, diag.load_elapsed_ms, threads
                    ),
                    engine: engine_label.clone(),
                    ready: true,
                },
            );

            const MIN_FINALIZE_SAMPLES: usize = 4_800;
            const MIN_PARTIAL_SAMPLES: usize = 12_800;
            const PARTIAL_STEP_SAMPLES: usize = 16_000;
            const PAUSE_FINALIZE_SAMPLES: usize = 8_000;
            const MAX_UTTERANCE_SAMPLES: usize = 16_000 * 4;
            const HALLUCINATION_FLOOR_MARGIN_DB: f32 = 4.0;
            const HALLUCINATION_PEAK_MARGIN_DB: f32 = 5.0;
            const HALLUCINATION_MIN_VOICED_RATIO: f32 = 0.35;

            let mut utterance_buf: Vec<f32> = Vec::with_capacity(MAX_UTTERANCE_SAMPLES + 8_000);
            let mut utterance_id = uuid::Uuid::new_v4().to_string();
            let mut has_voiced_speech = false;
            let mut silent_tail_samples = 0usize;
            let mut samples_since_partial = 0usize;
            let mut last_emitted_partial = String::new();
            let mut utterance_total_chunks = 0u64;
            let mut utterance_above_floor_chunks = 0u64;
            let mut utterance_peak_rms_db = -60.0_f32;
            let mut logged_calibration_complete = false;

            let mut rate_window_start = Instant::now();
            let mut raw_in_window = 0u64;
            let mut gated_in_window = 0u64;

            // Discard stale PCM chunks queued during model load so VAD calibrates on live audio
            let mut drained_preload = 0usize;
            while pcm_rx.try_recv().is_ok() {
                drained_preload += 1;
            }
            if drained_preload > 0 {
                exit_guard.logger.log(&format!(
                    "[worker={}] Discarded {} stale pre-load PCM chunks before VAD calibration.",
                    worker_instance_id, drained_preload
                ));
            }

            // Bug 16 #5: Post-READY capture-wiring guard state
            let mut zero_raw_since: Option<Instant> = Some(Instant::now());
            let mut capture_wiring_warned = false;
            let mut last_inference_ms: u128 = 0;

            loop {
                let samples = match pcm_rx.recv_timeout(Duration::from_secs(1)) {
                    Ok(s) => {
                        zero_raw_since = None;
                        capture_wiring_warned = false;
                        s
                    }
                    Err(RecvTimeoutError::Timeout) => {
                        // 1 second elapsed with zero PCM chunks arriving at the worker
                        diag.chunks_raw_per_sec = 0.0;
                        diag.chunks_per_sec = 0.0;
                        diag.chunks_gated_per_sec = 0.0;
                        diag.pcm_send_failures = shared_vad.send_failures();

                        let started_zero = *zero_raw_since.get_or_insert_with(Instant::now);
                        let capture_frames = shared_vad.capture_frames_sent();
                        let capture_rms = shared_vad.capture_last_rms_db();

                        if !capture_wiring_warned
                            && started_zero.elapsed() >= Duration::from_secs(POST_READY_ZERO_CHUNKS_WARN_SECS)
                            && capture_frames > 0
                        {
                            capture_wiring_warned = true;
                            let warn_msg = format!(
                                "CAPTURE-WIRING warning: Worker [{} • {}] is READY but received 0.0 raw chunks/s for {}s while WASAPI capture meter is active ({} frames sent, last {:.1} dBFS). Restart Listen.",
                                worker_instance_id,
                                model_id,
                                started_zero.elapsed().as_secs(),
                                capture_frames,
                                capture_rms
                            );
                            exit_guard.logger.log(&format!("WARNING [CAPTURE-WIRING]: {}", warn_msg));
                            let _ = app.emit(
                                TRANSCRIPT_ERROR_TOPIC,
                                NativeTranscriptErrorPayload {
                                    stage: "capture_wiring".to_string(),
                                    message: warn_msg,
                                    model_id: diag.model_id.clone(),
                                    model_path: diag.model_path.clone(),
                                    timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                },
                            );
                        }
                        emit_diagnostics(&app, &diag);
                        continue;
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                };

                diag.chunks_raw_total += 1;
                diag.chunks_total = diag.chunks_raw_total;
                raw_in_window += 1;

                let rms = chunk_rms_db(&samples);
                diag.last_rms_db = rms;

                let is_speech = vad.evaluate(rms, samples.len(), has_voiced_speech);
                shared_vad.update_gate(vad.noise_floor_db, vad.trigger_threshold_db, vad.calibrated);
                diag.noise_floor_db = vad.noise_floor_db;
                diag.vad_threshold_db = vad.trigger_threshold_db;
                diag.vad_calibrated = vad.calibrated;
                diag.pcm_send_failures = shared_vad.send_failures();

                if vad.calibrated && !logged_calibration_complete {
                    logged_calibration_complete = true;
                    exit_guard.logger.log(&format!(
                        "[worker={}] ADAPTIVE VAD CALIBRATED: noise_floor={:.1}dB trigger_gate={:.1}dB release={:.1}dB",
                        worker_instance_id, vad.noise_floor_db, vad.trigger_threshold_db, vad.release_threshold_db
                    ));

                    if let Ok(mut prev_cal) = last_calibration.lock() {
                        if let Some(ref prev) = *prev_cal {
                            let elapsed_secs = prev.calibrated_at.elapsed().as_secs();
                            let delta_db = (vad.noise_floor_db - prev.noise_floor_db).abs();
                            if elapsed_secs <= 60 && delta_db > 12.0 {
                                let warn_msg = format!(
                                    "Calibration sanity warning: noise floor shifted by {:.1} dB in {}s ({}/{} {:.1} dBFS -> {}/{} {:.1} dBFS) — suspected second audio pipeline or audio device change.",
                                    delta_db,
                                    elapsed_secs,
                                    prev.worker_instance_id,
                                    prev.model_id,
                                    prev.noise_floor_db,
                                    worker_instance_id,
                                    model_id,
                                    vad.noise_floor_db
                                );
                                diag.calibration_warning = Some(warn_msg.clone());
                                exit_guard.logger.log(&format!("WARNING [calibration_anomaly]: {}", warn_msg));
                                let _ = app.emit(
                                    TRANSCRIPT_ERROR_TOPIC,
                                    NativeTranscriptErrorPayload {
                                        stage: "calibration_anomaly".to_string(),
                                        message: warn_msg,
                                        model_id: diag.model_id.clone(),
                                        model_path: diag.model_path.clone(),
                                        timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                    },
                                );
                            }
                        }
                        *prev_cal = Some(LastCalibrationRecord {
                            noise_floor_db: vad.noise_floor_db,
                            calibrated_at: Instant::now(),
                            worker_instance_id: worker_instance_id.clone(),
                            model_id: model_id.clone(),
                        });
                    }
                    emit_diagnostics(&app, &diag);

                    let _ = app.emit(
                        "pipeline://status",
                        NativePipelineStatusPayload {
                            message: format!(
                                "Offline whisper.cpp ({} • {}) ready — adaptive voice gate {:.0} dBFS (floor {:.0} dBFS)",
                                model_id, worker_instance_id, vad.trigger_threshold_db, vad.noise_floor_db
                            ),
                            engine: engine_label.clone(),
                            ready: true,
                        },
                    );
                }

                if is_speech {
                    diag.chunks_gated_total += 1;
                    gated_in_window += 1;
                }

                let elapsed = rate_window_start.elapsed();
                if elapsed >= Duration::from_secs(1) {
                    let secs = elapsed.as_secs_f32().max(0.001);
                    diag.chunks_raw_per_sec = raw_in_window as f32 / secs;
                    diag.chunks_per_sec = diag.chunks_raw_per_sec;
                    diag.chunks_gated_per_sec = gated_in_window as f32 / secs;
                    emit_diagnostics(&app, &diag);

                    if diag.chunks_raw_total % 150 < raw_in_window {
                        exit_guard.logger.log(&format!(
                            "[worker={}] STATS: raw={} ({:.1}/s) gated={} ({:.1}/s) floor={:.1}dB gate={:.1}dB rms={:.1}dB win={} inf={} out={} drop_sil={} send_fail={}",
                            worker_instance_id,
                            diag.chunks_raw_total,
                            diag.chunks_raw_per_sec,
                            diag.chunks_gated_total,
                            diag.chunks_gated_per_sec,
                            diag.noise_floor_db,
                            diag.vad_threshold_db,
                            diag.last_rms_db,
                            diag.speech_windows_detected,
                            diag.inference_attempts,
                            diag.transcripts_emitted,
                            diag.utterances_dropped_silence,
                            diag.pcm_send_failures
                        ));
                    }
                    raw_in_window = 0;
                    gated_in_window = 0;
                    rate_window_start = Instant::now();
                }

                if is_speech {
                    if !has_voiced_speech {
                        has_voiced_speech = true;
                        diag.speech_windows_detected += 1;
                        emit_diagnostics(&app, &diag);
                    }
                    silent_tail_samples = 0;
                    utterance_buf.extend_from_slice(&samples);
                    samples_since_partial += samples.len();
                    utterance_total_chunks += 1;
                    if rms >= vad.noise_floor_db + HALLUCINATION_FLOOR_MARGIN_DB {
                        utterance_above_floor_chunks += 1;
                    }
                    if rms > utterance_peak_rms_db {
                        utterance_peak_rms_db = rms;
                    }
                } else if has_voiced_speech {
                    utterance_buf.extend_from_slice(&samples);
                    silent_tail_samples += samples.len();
                    utterance_total_chunks += 1;
                    if rms >= vad.noise_floor_db + HALLUCINATION_FLOOR_MARGIN_DB {
                        utterance_above_floor_chunks += 1;
                    }
                    if rms > utterance_peak_rms_db {
                        utterance_peak_rms_db = rms;
                    }
                } else {
                    continue;
                }

                let should_finalize = has_voiced_speech
                    && (silent_tail_samples >= PAUSE_FINALIZE_SAMPLES
                        || utterance_buf.len() >= MAX_UTTERANCE_SAMPLES);

                if should_finalize {
                    if utterance_buf.len() >= MIN_FINALIZE_SAMPLES {
                        let voiced_ratio = utterance_above_floor_chunks as f32
                            / utterance_total_chunks.max(1) as f32;
                        let passes_energy_guard = voiced_ratio >= HALLUCINATION_MIN_VOICED_RATIO
                            && utterance_peak_rms_db >= vad.noise_floor_db + HALLUCINATION_PEAK_MARGIN_DB;

                        if !passes_energy_guard {
                            diag.utterances_dropped_silence += 1;
                            exit_guard.logger.log(&format!(
                                "[worker={}] DROP NEAR-SILENCE UTTERANCE (voiced_ratio={:.2}, peak={:.1}dB, floor={:.1}dB, samples={}) — hallucination guard",
                                worker_instance_id,
                                voiced_ratio,
                                utterance_peak_rms_db,
                                vad.noise_floor_db,
                                utterance_buf.len()
                            ));
                            emit_diagnostics(&app, &diag);
                        } else {
                            diag.inference_attempts += 1;
                            emit_diagnostics(&app, &diag);
                            let inf_t0 = Instant::now();
                            let inf_res = run_whisper_inference(&mut state, &utterance_buf, threads);
                            last_inference_ms = inf_t0.elapsed().as_millis();
                            match inf_res {
                                Ok(Some(text)) => {
                                    diag.transcripts_emitted += 1;
                                    diag.last_error = None;
                                    exit_guard.logger.log(&format!(
                                        "[worker={}] EMIT FINAL [{}] ({}ms, {} samples, voiced={:.0}%): \"{}\"",
                                        worker_instance_id,
                                        TRANSCRIPT_TOPIC,
                                        inf_t0.elapsed().as_millis(),
                                        utterance_buf.len(),
                                        voiced_ratio * 100.0,
                                        text
                                    ));
                                    let _ = app.emit(
                                        TRANSCRIPT_TOPIC,
                                        NativeTranscriptPayload {
                                            id: utterance_id.clone(),
                                            text,
                                            is_final: true,
                                            timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                            engine: engine_label.clone(),
                                        },
                                    );
                                    emit_diagnostics(&app, &diag);
                                }
                                Ok(None) => {
                                    exit_guard.logger.log(&format!(
                                        "[worker={}] INFERENCE FINAL empty/artifact ({}ms, {} samples)",
                                        worker_instance_id,
                                        inf_t0.elapsed().as_millis(),
                                        utterance_buf.len()
                                    ));
                                    emit_diagnostics(&app, &diag);
                                }
                                Err(err) => {
                                    emit_loud_error(&app, &exit_guard.logger, &mut diag, "inference", err);
                                }
                            }
                        }
                    }
                    utterance_buf.clear();
                    utterance_id = uuid::Uuid::new_v4().to_string();
                    has_voiced_speech = false;
                    silent_tail_samples = 0;
                    samples_since_partial = 0;
                    utterance_total_chunks = 0;
                    utterance_above_floor_chunks = 0;
                    utterance_peak_rms_db = -60.0;
                    last_emitted_partial.clear();
                    continue;
                }

                if has_voiced_speech
                    && last_inference_ms <= 1500
                    && utterance_buf.len() >= MIN_PARTIAL_SAMPLES
                    && samples_since_partial >= PARTIAL_STEP_SAMPLES
                {
                    samples_since_partial = 0;
                    let voiced_ratio = utterance_above_floor_chunks as f32
                        / utterance_total_chunks.max(1) as f32;
                    if voiced_ratio < HALLUCINATION_MIN_VOICED_RATIO
                        || utterance_peak_rms_db < vad.noise_floor_db + HALLUCINATION_PEAK_MARGIN_DB
                    {
                        continue;
                    }
                    diag.inference_attempts += 1;
                    emit_diagnostics(&app, &diag);
                    let inf_t0 = Instant::now();
                    let inf_res = run_whisper_inference(&mut state, &utterance_buf, threads);
                    last_inference_ms = inf_t0.elapsed().as_millis();
                    match inf_res {
                        Ok(Some(text)) => {
                            if text != last_emitted_partial {
                                last_emitted_partial = text.clone();
                                diag.transcripts_emitted += 1;
                                diag.last_error = None;
                                exit_guard.logger.log(&format!(
                                    "[worker={}] EMIT PARTIAL [{}] ({}ms, {} samples): \"{}\"",
                                    worker_instance_id,
                                    TRANSCRIPT_TOPIC,
                                    inf_t0.elapsed().as_millis(),
                                    utterance_buf.len(),
                                    text
                                ));
                                let _ = app.emit(
                                    TRANSCRIPT_TOPIC,
                                    NativeTranscriptPayload {
                                        id: utterance_id.clone(),
                                        text,
                                        is_final: false,
                                        timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                        engine: engine_label.clone(),
                                    },
                                );
                            }
                            emit_diagnostics(&app, &diag);
                        }
                        Ok(None) => {
                            emit_diagnostics(&app, &diag);
                        }
                        Err(err) => {
                            emit_loud_error(&app, &exit_guard.logger, &mut diag, "inference", err);
                        }
                    }
                }
            }

            diag.worker_active = false;
            diag.active_worker_model_id = None;
            diag.load_state = "idle".to_string();
            diag.chunks_raw_per_sec = 0.0;
            diag.chunks_per_sec = 0.0;
            diag.chunks_gated_per_sec = 0.0;
            emit_diagnostics(&app, &diag);
            exit_guard.set_reason("pcm_channel_closed");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn size_integrity_table_accepts_known_good_sizes() {
        assert_eq!(expected_model_size_bytes("base.en"), Some(147_964_211));
        for (id, _filename, _mb, exact_bytes) in KNOWN_MODELS {
            assert!(exact_bytes > 1_000_000);
            assert!(
                validate_model_file_size(id, exact_bytes).is_ok(),
                "Expected exact known-good size {} to pass for {}",
                exact_bytes,
                id
            );
        }
    }

    #[test]
    fn size_integrity_table_rejects_truncated_corrupt_or_empty_files() {
        assert!(validate_model_file_size("base.en", 0).is_err());
        let err = validate_model_file_size("base.en", 147_964_210).unwrap_err();
        assert!(err.contains("incomplete/corrupt"));
        assert!(err.contains("147964211"));

        assert!(validate_model_file_size("tiny.en", 50_000_000).is_err());
        assert!(validate_model_file_size("medium.en", 147_964_211).is_err());
    }
}
