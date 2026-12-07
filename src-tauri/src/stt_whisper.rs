use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use std::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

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

const KNOWN_MODELS: [(&str, &str, u32); 4] = [
    ("tiny.en", "ggml-tiny.en.bin", 75),
    ("base.en", "ggml-base.en.bin", 142),
    ("small.en", "ggml-small.en.bin", 466),
    ("medium.en", "ggml-medium.en.bin", 1500),
];

pub fn is_whisper_compiled() -> bool {
    cfg!(feature = "local-whisper")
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
/// Uses built-in `curl.exe` on Windows (zero extra crates, offline-safe once downloaded).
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

#[cfg(feature = "local-whisper")]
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
    // Filter common whisper.cpp silence/non-speech hallucination tokens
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
) -> Option<String> {
    let mut params =
        whisper_rs::FullParams::new(whisper_rs::SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(Some("en"));
    params.set_n_threads(threads);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);

    if state.full(params, audio).is_err() {
        return None;
    }
    let num_segments = state.full_n_segments().unwrap_or(0);
    let mut text = String::new();
    for i in 0..num_segments {
        if let Ok(seg) = state.full_get_segment_text(i) {
            text.push_str(&seg);
            text.push(' ');
        }
    }
    let cleaned = clean_whisper_text(&text);
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

/// Consumes 16 kHz mono f32 PCM chunks from WASAPI capture on a dedicated worker thread,
/// running VAD-gated `whisper.cpp` inference with streaming partial transcripts (~1.25s)
/// and finalized utterance transcripts on speech pause (~0.7s silence) or 5s max window.
pub fn spawn_whisper_worker(
    app: AppHandle,
    models_dir: PathBuf,
    model_id: String,
    mut pcm_rx: tokio::sync::mpsc::UnboundedReceiver<Vec<f32>>,
) {
    std::thread::spawn(move || {
        let model_file = KNOWN_MODELS
            .iter()
            .find(|(id, _, _)| *id == model_id)
            .map(|(_, f, _)| models_dir.join(f))
            .unwrap_or_else(|| models_dir.join("ggml-base.en.bin"));

        let engine_label = format!("whisper.cpp ({})", model_id);

        #[cfg(not(feature = "local-whisper"))]
        {
            let _ = app.emit(
                "pipeline://status",
                NativePipelineStatusPayload {
                    message: "Offline whisper.cpp was not compiled into this dev build — use the GitHub Actions Windows installer or an online engine.".to_string(),
                    engine: engine_label,
                    ready: false,
                },
            );
            let _ = &model_file;
            while pcm_rx.blocking_recv().is_some() {}
            return;
        }

        #[cfg(feature = "local-whisper")]
        {
            if !model_file.exists() {
                let _ = app.emit(
                    "pipeline://status",
                    NativePipelineStatusPayload {
                        message: format!(
                            "Whisper model {} not found in {}. Click 'Download Model' in Pipeline or Booth Settings to enable offline speech.",
                            model_id,
                            models_dir.display()
                        ),
                        engine: engine_label,
                        ready: false,
                    },
                );
                while pcm_rx.blocking_recv().is_some() {}
                return;
            }

            let ctx = match whisper_rs::WhisperContext::new_with_params(
                &model_file.to_string_lossy(),
                whisper_rs::WhisperContextParameters::default(),
            ) {
                Ok(c) => c,
                Err(e) => {
                    let _ = app.emit(
                        "pipeline://status",
                        NativePipelineStatusPayload {
                            message: format!("Failed to load Whisper model {}: {:?}", model_id, e),
                            engine: engine_label,
                            ready: false,
                        },
                    );
                    while pcm_rx.blocking_recv().is_some() {}
                    return;
                }
            };

            let mut state = match ctx.create_state() {
                Ok(s) => s,
                Err(e) => {
                    let _ = app.emit(
                        "pipeline://status",
                        NativePipelineStatusPayload {
                            message: format!("Failed to create Whisper inference state: {:?}", e),
                            engine: engine_label,
                            ready: false,
                        },
                    );
                    while pcm_rx.blocking_recv().is_some() {}
                    return;
                }
            };

            let threads = std::thread::available_parallelism()
                .map(|n| (n.get().clamp(2, 6)) as i32)
                .unwrap_or(4);

            let _ = app.emit(
                "pipeline://status",
                NativePipelineStatusPayload {
                    message: format!(
                        "Offline whisper.cpp ({}) ready ({} threads) — listening for sermon speech",
                        model_id, threads
                    ),
                    engine: engine_label.clone(),
                    ready: true,
                },
            );

            const SPEECH_RMS_THRESHOLD_DB: f32 = -40.0;
            const MIN_PARTIAL_SAMPLES: usize = 16_000; // 1.0s minimum before emitting partial
            const PARTIAL_STEP_SAMPLES: usize = 20_000; // emit streaming partial every ~1.25s
            const PAUSE_FINALIZE_SAMPLES: usize = 11_200; // finalize after ~0.7s silence
            const MAX_UTTERANCE_SAMPLES: usize = 16_000 * 5; // finalize every 5s max

            let mut utterance_buf: Vec<f32> = Vec::with_capacity(MAX_UTTERANCE_SAMPLES + 8_000);
            let mut utterance_id = uuid::Uuid::new_v4().to_string();
            let mut has_voiced_speech = false;
            let mut silent_tail_samples = 0usize;
            let mut samples_since_partial = 0usize;
            let mut last_emitted_partial = String::new();

            while let Some(samples) = pcm_rx.blocking_recv() {
                let rms = chunk_rms_db(&samples);
                let is_speech = rms > SPEECH_RMS_THRESHOLD_DB;

                if is_speech {
                    has_voiced_speech = true;
                    silent_tail_samples = 0;
                    utterance_buf.extend_from_slice(&samples);
                    samples_since_partial += samples.len();
                } else if has_voiced_speech {
                    utterance_buf.extend_from_slice(&samples);
                    silent_tail_samples += samples.len();
                } else {
                    continue;
                }

                // Finalize on natural speech pause or 5-second max window
                let should_finalize = has_voiced_speech
                    && (silent_tail_samples >= PAUSE_FINALIZE_SAMPLES
                        || utterance_buf.len() >= MAX_UTTERANCE_SAMPLES);

                if should_finalize {
                    if utterance_buf.len() >= 8_000 {
                        if let Some(text) = run_whisper_inference(&mut state, &utterance_buf, threads)
                        {
                            let _ = app.emit(
                                "pipeline://transcript",
                                NativeTranscriptPayload {
                                    id: utterance_id.clone(),
                                    text,
                                    is_final: true,
                                    timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                    engine: engine_label.clone(),
                                },
                            );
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

                // Emit streaming partial transcript while preacher is speaking
                if has_voiced_speech
                    && utterance_buf.len() >= MIN_PARTIAL_SAMPLES
                    && samples_since_partial >= PARTIAL_STEP_SAMPLES
                {
                    samples_since_partial = 0;
                    if let Some(text) = run_whisper_inference(&mut state, &utterance_buf, threads) {
                        if text != last_emitted_partial {
                            last_emitted_partial = text.clone();
                            let _ = app.emit(
                                "pipeline://transcript",
                                NativeTranscriptPayload {
                                    id: utterance_id.clone(),
                                    text,
                                    is_final: false,
                                    timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                    engine: engine_label.clone(),
                                },
                            );
                        }
                    }
                }
            }
        }
    });
}
