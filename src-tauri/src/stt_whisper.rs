use crate::audio_capture::SharedVadState;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperModelInfo {
    pub id: String,
    pub filename: String,
    pub size_mb: u32,
    pub installed: bool,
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
    /// The model the ACTIVE running worker is actually executing (`None` when stopped/failed)
    pub active_worker_model_id: Option<String>,
    pub worker_active: bool,
    pub model_path: String,
    pub model_exists: bool,
    pub model_size_bytes: u64,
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
    pub speech_windows_detected: u64,
    pub inference_attempts: u64,
    pub transcripts_emitted: u64,
    pub last_rms_db: f32,
    pub last_error: Option<String>,
    pub transcript_topic: String,
    pub log_path: String,
}

const KNOWN_MODELS: [(&str, &str, u32); 4] = [
    ("tiny.en", "ggml-tiny.en.bin", 75),
    ("base.en", "ggml-base.en.bin", 142),
    ("small.en", "ggml-small.en.bin", 466),
    ("medium.en", "ggml-medium.en.bin", 1500),
];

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
        .find(|(id, _, _)| *id == model_id)
        .map(|(_, f, _)| models_dir.join(f))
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

/// Immediately inspects active Cargo features, exact model path/existence, and active worker model.
pub fn probe_whisper_diagnostics(
    library_dir: &Path,
    model_id: &str,
    active_worker_model_id: Option<String>,
) -> WorkerDiagnosticsPayload {
    let models_dir = library_dir.join("models");
    let model_file = resolve_model_file(&models_dir, model_id);
    let model_size_bytes = fs::metadata(&model_file).map(|m| m.len()).unwrap_or(0);
    let model_exists = model_size_bytes > 1_000_000;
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
        active_worker_model_id,
        worker_active,
        model_path: model_file.to_string_lossy().to_string(),
        model_exists,
        model_size_bytes,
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
        .map(|(id, filename, size_mb)| {
            let full_path = models_dir.join(filename);
            let installed = fs::metadata(&full_path)
                .map(|m| m.len() > 1_000_000)
                .unwrap_or(false);
            WhisperModelInfo {
                id: (*id).to_string(),
                filename: (*filename).to_string(),
                size_mb: *size_mb,
                installed,
                path: full_path.to_string_lossy().to_string(),
                compiled,
            }
        })
        .collect()
}

/// Downloads the EXACT requested `whisper.cpp` GGML model into `<library_dir>\models\` atomically,
/// streaming live MB download progress on `pipeline://model_download_progress`.
pub fn download_whisper_model(
    app: &AppHandle,
    models_dir: &Path,
    model_id: &str,
) -> Result<WhisperModelInfo, String> {
    let (_, filename, size_mb) = KNOWN_MODELS
        .iter()
        .find(|(id, _, _)| *id == model_id)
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
    let expected_total_bytes = (*size_mb as u64) * 1_048_576;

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
                total_mb: *size_mb as f32,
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
    if downloaded_size < 1_000_000 {
        let _ = fs::remove_file(&tmp);
        emit_progress(downloaded_size, "error");
        return Err(format!(
            "Downloaded model file {} was incomplete ({} bytes). Please retry.",
            filename, downloaded_size
        ));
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
        installed: true,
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
/// percentile RMS, then triggers speech at `noise_floor + 6.0 dB` with a `2.5 dB` release hysteresis
/// so quiet booth feeds still transcribe reliably while ambient room hum stays suppressed.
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

    /// Evaluates one chunk against the adaptive gate and updates the rolling noise floor.
    fn evaluate(&mut self, rms_db: f32, sample_count: usize, currently_in_speech: bool) -> bool {
        if !self.calibrated {
            self.calibration_rms.push(rms_db);
            self.calibration_samples += sample_count;

            // Track provisional low percentile even during calibration so immediate speech isn't dropped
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

        // Smoothly adapt noise floor on non-speech chunks so changing room/PA ambient level stays tracked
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
    let lower = trimmed.to_lowercase();
    const ARTIFACTS: [&str; 10] = [
        "[blank_audio]",
        "(blank audio)",
        "[silence]",
        "(silence)",
        "[music]",
        "(music)",
        "[applause]",
        "(applause)",
        "[inaudible]",
        "(inaudible)",
    ];
    if ARTIFACTS.iter().any(|a| lower == *a) {
        return String::new();
    }
    let cleaned = trimmed
        .replace("[BLANK_AUDIO]", "")
        .replace("(blank audio)", "")
        .replace("[MUSIC]", "")
        .replace("(music)", "");
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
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
    logger.log(&format!("ERROR [{}]: {}", stage, message));
    diag.last_error = Some(message.clone());
    if stage == "model_load" || stage == "state_init" || stage == "model_missing" {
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
/// running adaptive-VAD-gated `whisper.cpp` inference with separate raw vs gated counters,
/// loud error reporting, and never silently draining when a model is missing or fails to load.
pub fn spawn_whisper_worker(
    app: AppHandle,
    library_dir: PathBuf,
    model_id: String,
    shared_vad: Arc<SharedVadState>,
    mut pcm_rx: tokio::sync::mpsc::UnboundedReceiver<Vec<f32>>,
) {
    std::thread::spawn(move || {
        let logger = PipelineLogger::new(&library_dir);
        let models_dir = library_dir.join("models");
        let model_file = resolve_model_file(&models_dir, &model_id);
        let engine_label = format!("whisper.cpp ({})", model_id);

        let mut diag = probe_whisper_diagnostics(&library_dir, &model_id, Some(model_id.clone()));
        logger.log(&format!(
            "=== WORKER START features=[{}] model_id={} path={} exists={} bytes={} topic={} ===",
            diag.active_cargo_features,
            diag.model_id,
            diag.model_path,
            diag.model_exists,
            diag.model_size_bytes,
            diag.transcript_topic
        ));
        emit_diagnostics(&app, &diag);

        #[cfg(not(feature = "local-whisper"))]
        {
            diag.worker_active = false;
            diag.active_worker_model_id = None;
            emit_loud_error(
                &app,
                &logger,
                &mut diag,
                "feature_check",
                "Offline whisper.cpp is NOT compiled into this build (Cargo feature `local-whisper` disabled).".to_string(),
            );
            let _ = (&model_file, &shared_vad, &mut pcm_rx);
            // Explicitly drop receiver (never drain silently) so any active capture immediately logs pcm_channel failures
            return;
        }

        #[cfg(feature = "local-whisper")]
        {
            if !diag.model_exists {
                diag.worker_active = false;
                diag.active_worker_model_id = None;
                let missing_msg = format!(
                    "Whisper model {} is missing at {} ({} bytes). Download {} or pick an installed model.",
                    diag.model_id, diag.model_path, diag.model_size_bytes, diag.model_id
                );
                emit_loud_error(&app, &logger, &mut diag, "model_missing", missing_msg);
                // Explicitly return & drop pcm_rx — NEVER silently drain audio forever!
                return;
            }

            logger.log(&format!(
                "Loading WhisperContext ({}) from {}...",
                model_id,
                model_file.display()
            ));
            let mut ctx_params = whisper_rs::WhisperContextParameters::default();
            ctx_params.use_gpu(false);
            let ctx = match whisper_rs::WhisperContext::new_with_params(
                &model_file.to_string_lossy(),
                ctx_params,
            ) {
                Ok(c) => {
                    logger.log("WhisperContext loaded successfully (CPU mode).");
                    c
                }
                Err(e) => {
                    diag.worker_active = false;
                    diag.active_worker_model_id = None;
                    emit_loud_error(
                        &app,
                        &logger,
                        &mut diag,
                        "model_load",
                        format!(
                            "Failed to load Whisper model {} from {}: {:?}",
                            model_id,
                            model_file.display(),
                            e
                        ),
                    );
                    return;
                }
            };

            let mut state = match ctx.create_state() {
                Ok(s) => s,
                Err(e) => {
                    diag.worker_active = false;
                    diag.active_worker_model_id = None;
                    emit_loud_error(
                        &app,
                        &logger,
                        &mut diag,
                        "state_init",
                        format!("Failed to create Whisper inference state: {:?}", e),
                    );
                    return;
                }
            };

            let threads = std::thread::available_parallelism()
                .map(|n| (n.get().clamp(2, 6)) as i32)
                .unwrap_or(4);

            let mut vad = AdaptiveVad::new();
            shared_vad.update_gate(vad.noise_floor_db, vad.trigger_threshold_db, false);

            diag.model_loaded = true;
            diag.worker_active = true;
            diag.active_worker_model_id = Some(model_id.clone());
            diag.model_load_error = None;
            diag.last_error = None;
            diag.noise_floor_db = vad.noise_floor_db;
            diag.vad_threshold_db = vad.trigger_threshold_db;
            diag.vad_calibrated = false;
            emit_diagnostics(&app, &diag);

            logger.log(&format!(
                "Worker READY: model={} threads={} initial_floor={:.1}dB initial_gate={:.1}dB topic={}",
                model_id, threads, vad.noise_floor_db, vad.trigger_threshold_db, TRANSCRIPT_TOPIC
            ));

            let _ = app.emit(
                "pipeline://status",
                NativePipelineStatusPayload {
                    message: format!(
                        "Offline whisper.cpp ({}) loaded ({} threads) — calibrating adaptive noise floor...",
                        model_id, threads
                    ),
                    engine: engine_label.clone(),
                    ready: true,
                },
            );

            const MIN_FINALIZE_SAMPLES: usize = 5_600; // 0.35s minimum spoken phrase (padded to 1.05s)
            const MIN_PARTIAL_SAMPLES: usize = 16_000; // 1.0s minimum before emitting partial
            const PARTIAL_STEP_SAMPLES: usize = 19_200; // emit streaming partial every ~1.2s
            const PAUSE_FINALIZE_SAMPLES: usize = 10_400; // finalize after ~0.65s pause
            const MAX_UTTERANCE_SAMPLES: usize = 16_000 * 5; // finalize every 5s max

            let mut utterance_buf: Vec<f32> = Vec::with_capacity(MAX_UTTERANCE_SAMPLES + 8_000);
            let mut utterance_id = uuid::Uuid::new_v4().to_string();
            let mut has_voiced_speech = false;
            let mut silent_tail_samples = 0usize;
            let mut samples_since_partial = 0usize;
            let mut last_emitted_partial = String::new();
            let mut logged_calibration_complete = false;

            let mut rate_window_start = Instant::now();
            let mut raw_in_window = 0u64;
            let mut gated_in_window = 0u64;

            while let Some(samples) = pcm_rx.blocking_recv() {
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
                    logger.log(&format!(
                        "ADAPTIVE VAD CALIBRATED: noise_floor={:.1}dB trigger_gate={:.1}dB release={:.1}dB",
                        vad.noise_floor_db, vad.trigger_threshold_db, vad.release_threshold_db
                    ));
                    let _ = app.emit(
                        "pipeline://status",
                        NativePipelineStatusPayload {
                            message: format!(
                                "Offline whisper.cpp ({}) ready — adaptive voice gate {:.0} dBFS (floor {:.0} dBFS)",
                                model_id, vad.trigger_threshold_db, vad.noise_floor_db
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
                        logger.log(&format!(
                            "STATS: raw={} ({:.1}/s) gated={} ({:.1}/s) floor={:.1}dB gate={:.1}dB rms={:.1}dB windows={} inf={} out={} send_fail={}",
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
                } else if has_voiced_speech {
                    utterance_buf.extend_from_slice(&samples);
                    silent_tail_samples += samples.len();
                } else {
                    continue;
                }

                let should_finalize = has_voiced_speech
                    && (silent_tail_samples >= PAUSE_FINALIZE_SAMPLES
                        || utterance_buf.len() >= MAX_UTTERANCE_SAMPLES);

                if should_finalize {
                    if utterance_buf.len() >= MIN_FINALIZE_SAMPLES {
                        diag.inference_attempts += 1;
                        let inf_t0 = Instant::now();
                        match run_whisper_inference(&mut state, &utterance_buf, threads) {
                            Ok(Some(text)) => {
                                diag.transcripts_emitted += 1;
                                diag.last_error = None;
                                logger.log(&format!(
                                    "EMIT FINAL [{}] ({}ms, {} samples): \"{}\"",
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
                                        is_final: true,
                                        timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                        engine: engine_label.clone(),
                                    },
                                );
                                emit_diagnostics(&app, &diag);
                            }
                            Ok(None) => {
                                logger.log(&format!(
                                    "INFERENCE FINAL empty/artifact ({}ms, {} samples)",
                                    inf_t0.elapsed().as_millis(),
                                    utterance_buf.len()
                                ));
                                emit_diagnostics(&app, &diag);
                            }
                            Err(err) => {
                                emit_loud_error(&app, &logger, &mut diag, "inference", err);
                            }
                        }
                    }
                    utterance_buf.clear();
                    utterance_id = uuid::Uuid::new_v4().to_string();
                    has_voiced_speech = false;
                    silent_tail_samples = 0;
                    samples_since_partial = 0;
                    last_emitted_partial.clear();
                    continue;
                }

                if has_voiced_speech
                    && utterance_buf.len() >= MIN_PARTIAL_SAMPLES
                    && samples_since_partial >= PARTIAL_STEP_SAMPLES
                {
                    samples_since_partial = 0;
                    diag.inference_attempts += 1;
                    let inf_t0 = Instant::now();
                    match run_whisper_inference(&mut state, &utterance_buf, threads) {
                        Ok(Some(text)) => {
                            if text != last_emitted_partial {
                                last_emitted_partial = text.clone();
                                diag.transcripts_emitted += 1;
                                diag.last_error = None;
                                logger.log(&format!(
                                    "EMIT PARTIAL [{}] ({}ms, {} samples): \"{}\"",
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
                            emit_loud_error(&app, &logger, &mut diag, "inference", err);
                        }
                    }
                }
            }

            diag.worker_active = false;
            diag.active_worker_model_id = None;
            diag.chunks_raw_per_sec = 0.0;
            diag.chunks_per_sec = 0.0;
            diag.chunks_gated_per_sec = 0.0;
            emit_diagnostics(&app, &diag);
            logger.log("Whisper worker stopped cleanly (PCM channel closed).");
        }
    });
}
