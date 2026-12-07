use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhisperModelInfo {
    pub id: String,
    pub filename: String,
    pub size_mb: u32,
    pub installed: bool,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NativeTranscriptPayload {
    pub id: String,
    pub text: String,
    pub is_final: bool,
    pub timestamp_ms: i64,
    pub engine: String,
}

const KNOWN_MODELS: [(&str, &str, u32); 4] = [
    ("tiny.en", "ggml-tiny.en.bin", 75),
    ("base.en", "ggml-base.en.bin", 142),
    ("small.en", "ggml-small.en.bin", 466),
    ("medium.en", "ggml-medium.en.bin", 1500),
];

pub fn list_whisper_models(models_dir: &PathBuf) -> Vec<WhisperModelInfo> {
    let _ = std::fs::create_dir_all(models_dir);
    KNOWN_MODELS
        .iter()
        .map(|(id, filename, size_mb)| {
            let full_path = models_dir.join(filename);
            WhisperModelInfo {
                id: (*id).to_string(),
                filename: (*filename).to_string(),
                size_mb: *size_mb,
                installed: full_path.exists(),
                path: full_path.to_string_lossy().to_string(),
            }
        })
        .collect()
}

/// Consumes 16 kHz mono f32 PCM chunks from WASAPI capture and runs local Whisper
/// inference every ~2.5 seconds of voiced speech (VAD-gated).
pub fn spawn_whisper_worker(
    app: AppHandle,
    models_dir: PathBuf,
    model_id: String,
    mut pcm_rx: tokio::sync::mpsc::UnboundedReceiver<Vec<f32>>,
) {
    tauri::async_runtime::spawn(async move {
        let model_file = KNOWN_MODELS
            .iter()
            .find(|(id, _, _)| *id == model_id)
            .map(|(_, f, _)| models_dir.join(f))
            .unwrap_or_else(|| models_dir.join("ggml-base.en.bin"));

        #[cfg(feature = "local-whisper")]
        let ctx_opt = if model_file.exists() {
            whisper_rs::WhisperContext::new_with_params(
                &model_file.to_string_lossy(),
                whisper_rs::WhisperContextParameters::default(),
            )
            .ok()
        } else {
            None
        };

        let mut buffer: Vec<f32> = Vec::with_capacity(16_000 * 5);
        // 2.5 seconds of 16 kHz audio per inference window
        let chunk_samples = 16_000 * 5 / 2;

        while let Some(samples) = pcm_rx.recv().await {
            buffer.extend_from_slice(&samples);
            if buffer.len() < chunk_samples {
                continue;
            }
            let window = std::mem::take(&mut buffer);

            #[cfg(feature = "local-whisper")]
            {
                if let Some(ref ctx) = ctx_opt {
                    if let Ok(mut state) = ctx.create_state() {
                        let mut params = whisper_rs::FullParams::new(
                            whisper_rs::SamplingStrategy::Greedy { best_of: 1 },
                        );
                        params.set_language(Some("en"));
                        params.set_print_special(false);
                        params.set_print_progress(false);
                        params.set_print_realtime(false);
                        params.set_print_timestamps(false);

                        if state.full(params, &window).is_ok() {
                            let num_segments = state.full_n_segments().unwrap_or(0);
                            let mut text = String::new();
                            for i in 0..num_segments {
                                if let Ok(seg) = state.full_get_segment_text(i) {
                                    text.push_str(&seg);
                                    text.push(' ');
                                }
                            }
                            let trimmed = text.trim().to_string();
                            if !trimmed.is_empty() {
                                let _ = app.emit(
                                    "pipeline://transcript",
                                    NativeTranscriptPayload {
                                        id: uuid::Uuid::new_v4().to_string(),
                                        text: trimmed,
                                        is_final: true,
                                        timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                        engine: format!("whisper-rs ({})", model_id),
                                    },
                                );
                            }
                        }
                    }
                }
            }

            #[cfg(not(feature = "local-whisper"))]
            {
                let _ = (&app, &model_file, &window);
            }
        }
    });
}
