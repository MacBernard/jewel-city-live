use serde::{Deserialize, Serialize};
use std::sync::Mutex;

/// Module 1 Boundary Rule:
/// Every audio capture, STT, and verse detection backend implements these traits
/// so engines (WASAPI, whisper-rs, Deepgram, Gemini) swap cleanly without touching UI.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioSignalHealth {
    pub device_name: String,
    pub rms_db: f32,
    pub peak_db: f32,
    pub status: String, // "idle" | "good" | "low" | "clipping" | "disconnected"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub id: String,
    pub text: String,
    pub is_final: bool,
    pub timestamp_ms: i64,
    pub engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerseDetectionEvent {
    pub id: String,
    pub book: String,
    pub chapter: u32,
    pub verse_start: u32,
    pub verse_end: Option<u32>,
    pub reference_label: String,
    pub pass: String, // "pass_a_offline" | "pass_b_gemini"
    pub confidence: f64,
    pub transcript_snippet: String,
    pub detected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipelineStatus {
    pub running: bool,
    pub stt_mode: String, // "offline_whisper" | "online_deepgram" | "online_gemini"
    pub confirm_mode: String, // "operator_confirm" | "auto_project"
    pub signal: AudioSignalHealth,
    pub phase_note: String,
}

pub trait AudioCaptureEngine: Send + Sync {
    fn id(&self) -> &'static str;
    fn start(&mut self) -> Result<(), String>;
    fn stop(&mut self);
}

pub trait TranscriptionEngine: Send + Sync {
    fn id(&self) -> &'static str;
    fn is_offline(&self) -> bool;
}

pub trait VerseDetector: Send + Sync {
    fn id(&self) -> &'static str;
    fn detect(&self, transcript: &str) -> Option<VerseDetectionEvent>;
}

pub struct PipelineCoordinator {
    status: Mutex<PipelineStatus>,
}

impl PipelineCoordinator {
    pub fn new() -> Self {
        Self {
            status: Mutex::new(PipelineStatus {
                running: false,
                stt_mode: "offline_whisper".to_string(),
                confirm_mode: "operator_confirm".to_string(),
                signal: AudioSignalHealth {
                    device_name: "Mixer Line-In (Phase 2 WASAPI Ready)".to_string(),
                    rms_db: -60.0,
                    peak_db: -60.0,
                    status: "idle".to_string(),
                },
                phase_note: "Phase 1 boundary ready — Pass A offline detector active for simulator & manual testing; WASAPI + whisper-rs plug in during Phase 2.".to_string(),
            }),
        }
    }

    pub fn get_status(&self) -> PipelineStatus {
        self.status.lock().expect("pipeline lock poisoned").clone()
    }

    pub fn set_mode(&self, stt_mode: String, confirm_mode: String) -> PipelineStatus {
        let mut status = self.status.lock().expect("pipeline lock poisoned");
        status.stt_mode = stt_mode;
        status.confirm_mode = confirm_mode;
        status.clone()
    }
}
