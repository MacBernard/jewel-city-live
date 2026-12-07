use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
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
    pub model_id: String,
    pub model_path: String,
    pub model_exists: bool,
    pub model_size_bytes: u64,
    pub model_loaded: bool,
    pub model_load_error: Option<String>,
    pub chunks_total: u64,
    pub chunks_per_sec: f32,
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

/// Immediately inspects active Cargo features and whether the selected Whisper model
/// exists on disk, so the UI can show persistent banners even before Listen is clicked.
pub fn probe_whisper_diagnostics(
    library_dir: &Path,
    model_id: &str,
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

    WorkerDiagnosticsPayload {
        active_cargo_features: active_cargo_features_label(),
        local_whisper_compiled: is_whisper_compiled(),
        model_id: model_id.to_string(),
        model_path: model_file.to_string_lossy().to_string(),
        model_exists,
        model_size_bytes,
        model_loaded: false,
        model_load_error: None,
        chunks_total: 0,
        chunks_per_sec: 0.0,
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

/// Downloads an official `whisper.cpp` GGML model into `<library_dir>\models\` atomically.
pub fn download_whisper_model(models_dir: &Path, model_id: &str) -> Result<WhisperModelInfo, String> {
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

    #[cfg(target_os = "windows")]
    {
        let output = Command::new("curl.exe")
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
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to launch curl.exe to download model: {}", e))?;

        if !output.status.success() {
            let _ = fs::remove_file(&tmp);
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
        return Err("Model download via curl.exe is configured for Windows builds.".to_string());
    }

    let downloaded_size = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
    if downloaded_size < 1_000_000 {
        let _ = fs::remove_file(&tmp);
        return Err(format!(
            "Downloaded model file was incomplete ({} bytes). Please retry.",
            downloaded_size
        ));
    }

    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&tmp, &target)
        .map_err(|e| format!("Failed to save downloaded model {}: {}", filename, e))?;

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
    // whisper.cpp requires at least ~1.0s of 16 kHz audio; pad shorter spoken utterances with silence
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

    state
        .full(params, slice)
        .map_err(|e| format!("whisper state.full failed ({} samples): {:?}", slice.len(), e))?;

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
                return Err(format!("whisper full_get_segment_text({}) failed: {:?}", i, e));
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

fn emit_diagnostics(app: &AppHandle, diag: &WorkerDiagnosticsPayload) {
    let _ = app.emit(DIAGNOSTICS_TOPIC, diag);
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
    if stage == "model_load" || stage == "state_init" {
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
/// running VAD-gated `whisper.cpp` inference with loud error reporting, step-by-step disk
/// logging (`logs/transcription_pipeline.log`), and 1 Hz live worker diagnostics.
pub fn spawn_whisper_worker(
    app: AppHandle,
    library_dir: PathBuf,
    model_id: String,
    mut pcm_rx: tokio::sync::mpsc::UnboundedReceiver<Vec<f32>>,
) {
    std::thread::spawn(move || {
        let logger = PipelineLogger::new(&library_dir);
        let models_dir = library_dir.join("models");
        let model_file = resolve_model_file(&models_dir, &model_id);
        let engine_label = format!("whisper.cpp ({})", model_id);

        let mut diag = probe_whisper_diagnostics(&library_dir, &model_id);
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

        let drain_with_chunk_telemetry = |pcm_rx: &mut tokio::sync::mpsc::UnboundedReceiver<Vec<f32>>,
                                          diag: &mut WorkerDiagnosticsPayload,
                                          app: &AppHandle,
                                          logger: &PipelineLogger| {
            let mut rate_window_start = Instant::now();
            let mut chunks_in_window = 0u64;
            while let Some(samples) = pcm_rx.blocking_recv() {
                diag.chunks_total += 1;
                chunks_in_window += 1;
                diag.last_rms_db = chunk_rms_db(&samples);
                let elapsed = rate_window_start.elapsed();
                if elapsed >= Duration::from_secs(1) {
                    diag.chunks_per_sec = chunks_in_window as f32 / elapsed.as_secs_f32();
                    emit_diagnostics(app, diag);
                    if diag.chunks_total % 200 < chunks_in_window {
                        logger.log(&format!(
                            "DRAIN (worker not ready): chunks_total={} ch/s={:.1} rms={:.1}dB",
                            diag.chunks_total, diag.chunks_per_sec, diag.last_rms_db
                        ));
                    }
                    chunks_in_window = 0;
                    rate_window_start = Instant::now();
                }
            }
            logger.log("PCM channel closed — worker stopping.");
        };

        #[cfg(not(feature = "local-whisper"))]
        {
            emit_loud_error(
                &app,
                &logger,
                &mut diag,
                "feature_check",
                "Offline whisper.cpp is NOT compiled into this build (Cargo feature `local-whisper` disabled). Install the GitHub Actions Windows build compiled with `--features local-whisper` or select an online STT engine.".to_string(),
            );
            let _ = &model_file;
            drain_with_chunk_telemetry(&mut pcm_rx, &mut diag, &app, &logger);
            return;
        }

        #[cfg(feature = "local-whisper")]
        {
            if !diag.model_exists {
                emit_loud_error(
                    &app,
                    &logger,
                    &mut diag,
                    "model_missing",
                    format!(
                        "Whisper model file missing at {} ({} bytes). Click 'Download Model' to install {}.",
                        diag.model_path, diag.model_size_bytes, diag.model_id
                    ),
                );
                drain_with_chunk_telemetry(&mut pcm_rx, &mut diag, &app, &logger);
                return;
            }

            // Use CPU-safe context params first (`use_gpu = false`) so booth PCs without Vulkan/CUDA
            // drivers NEVER fail silently during model initialization.
            logger.log(&format!("Loading WhisperContext from {}...", model_file.display()));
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
                    drain_with_chunk_telemetry(&mut pcm_rx, &mut diag, &app, &logger);
                    return;
                }
            };

            let mut state = match ctx.create_state() {
                Ok(s) => s,
                Err(e) => {
                    emit_loud_error(
                        &app,
                        &logger,
                        &mut diag,
                        "state_init",
                        format!("Failed to create Whisper inference state: {:?}", e),
                    );
                    drain_with_chunk_telemetry(&mut pcm_rx, &mut diag, &app, &logger);
                    return;
                }
            };

            let threads = std::thread::available_parallelism()
                .map(|n| (n.get().clamp(2, 6)) as i32)
                .unwrap_or(4);

            diag.model_loaded = true;
            diag.model_load_error = None;
            diag.last_error = None;
            emit_diagnostics(&app, &diag);
            logger.log(&format!(
                "Worker READY: model={} threads={} topic={}",
                model_id, threads, TRANSCRIPT_TOPIC
            ));

            let _ = app.emit(
                "pipeline://status",
                NativePipelineStatusPayload {
                    message: format!(
                        "Offline whisper.cpp ({}) loaded ({} threads) — listening for sermon speech",
                        model_id, threads
                    ),
                    engine: engine_label.clone(),
                    ready: true,
                },
            );

            // -48 dBFS catches both direct hall mixer feeds AND quieter laptop test mics
            const SPEECH_RMS_THRESHOLD_DB: f32 = -48.0;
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

            let mut rate_window_start = Instant::now();
            let mut chunks_in_window = 0u64;

            while let Some(samples) = pcm_rx.blocking_recv() {
                diag.chunks_total += 1;
                chunks_in_window += 1;
                let rms = chunk_rms_db(&samples);
                diag.last_rms_db = rms;

                let elapsed = rate_window_start.elapsed();
                if elapsed >= Duration::from_secs(1) {
                    diag.chunks_per_sec = chunks_in_window as f32 / elapsed.as_secs_f32();
                    emit_diagnostics(&app, &diag);
                    if diag.chunks_total % 250 < chunks_in_window {
                        logger.log(&format!(
                            "STATS: chunks={} ({:.1}/s) rms={:.1}dB windows={} inf={} out={}",
                            diag.chunks_total,
                            diag.chunks_per_sec,
                            diag.last_rms_db,
                            diag.speech_windows_detected,
                            diag.inference_attempts,
                            diag.transcripts_emitted
                        ));
                    }
                    chunks_in_window = 0;
                    rate_window_start = Instant::now();
                }

                let is_speech = rms > SPEECH_RMS_THRESHOLD_DB;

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

            logger.log("Whisper worker stopped cleanly (PCM channel closed).");
        }
    });
}
