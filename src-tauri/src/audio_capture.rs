use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering},
    Arc, Mutex,
};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioInputDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub sample_rate: u32,
    pub channels: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioTelemetryEvent {
    pub device_name: String,
    pub rms_db: f32,
    pub peak_db: f32,
    /// "idle" | "good" | "below_gate" | "low" | "clipping" | "disconnected"
    pub status: String,
    pub speech_active: bool,
    pub vad_threshold_db: f32,
    pub noise_floor_db: f32,
    pub pcm_send_failures: u64,
}

/// Lock-free shared adaptive VAD gate and channel health shared between WASAPI capture
/// and the Whisper worker so signal health is always honest against the active voice gate.
pub struct SharedVadState {
    noise_floor_db_x10: AtomicI32,
    vad_threshold_db_x10: AtomicI32,
    calibrated: AtomicBool,
    pcm_send_failures: AtomicU64,
    capture_frames_sent: AtomicU64,
    capture_last_rms_db_x10: AtomicI32,
}

impl SharedVadState {
    pub fn new() -> Self {
        Self {
            noise_floor_db_x10: AtomicI32::new(-540), // -54.0 dBFS default before calibration
            vad_threshold_db_x10: AtomicI32::new(-480), // -48.0 dBFS default before calibration
            calibrated: AtomicBool::new(false),
            pcm_send_failures: AtomicU64::new(0),
            capture_frames_sent: AtomicU64::new(0),
            capture_last_rms_db_x10: AtomicI32::new(-600),
        }
    }

    pub fn noise_floor_db(&self) -> f32 {
        self.noise_floor_db_x10.load(Ordering::Relaxed) as f32 / 10.0
    }

    pub fn vad_threshold_db(&self) -> f32 {
        self.vad_threshold_db_x10.load(Ordering::Relaxed) as f32 / 10.0
    }

    pub fn update_gate(&self, noise_floor_db: f32, vad_threshold_db: f32, calibrated: bool) {
        self.noise_floor_db_x10
            .store((noise_floor_db * 10.0).round() as i32, Ordering::Relaxed);
        self.vad_threshold_db_x10
            .store((vad_threshold_db * 10.0).round() as i32, Ordering::Relaxed);
        self.calibrated.store(calibrated, Ordering::Relaxed);
    }

    pub fn record_capture_frame(&self, rms_db: f32) {
        self.capture_frames_sent.fetch_add(1, Ordering::Relaxed);
        self.capture_last_rms_db_x10
            .store((rms_db * 10.0).round() as i32, Ordering::Relaxed);
    }

    pub fn capture_frames_sent(&self) -> u64 {
        self.capture_frames_sent.load(Ordering::Relaxed)
    }

    pub fn capture_last_rms_db(&self) -> f32 {
        self.capture_last_rms_db_x10.load(Ordering::Relaxed) as f32 / 10.0
    }

    pub fn record_send_failure(&self) -> u64 {
        self.pcm_send_failures.fetch_add(1, Ordering::Relaxed) + 1
    }

    pub fn send_failures(&self) -> u64 {
        self.pcm_send_failures.load(Ordering::Relaxed)
    }
}

/// Enumerates all Windows WASAPI audio input devices (mixer line-in, USB interfaces, mics).
pub fn list_audio_input_devices() -> Result<Vec<AudioInputDeviceInfo>, String> {
    let host = cpal::default_host();
    let default_name = host
        .default_input_device()
        .and_then(|d| d.name().ok())
        .unwrap_or_default();

    let devices = host.input_devices().map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for (idx, dev) in devices.enumerate() {
        let name = dev
            .name()
            .unwrap_or_else(|_| format!("Audio Input {}", idx + 1));
        let cfg = dev.default_input_config().ok();
        let sample_rate = cfg.as_ref().map(|c| c.sample_rate().0).unwrap_or(48000);
        let channels = cfg.as_ref().map(|c| c.channels()).unwrap_or(1);
        out.push(AudioInputDeviceInfo {
            id: format!("wasapi-{}", idx),
            is_default: !default_name.is_empty() && name == default_name,
            name,
            sample_rate,
            channels,
        });
    }
    Ok(out)
}

/// Downmixes interleaved samples to mono and resamples cleanly to 16 kHz f32 PCM for Whisper/STT.
pub fn downmix_and_resample_to_16k(
    interleaved: &[f32],
    channels: usize,
    src_rate: u32,
    gain: f32,
) -> Vec<f32> {
    if interleaved.is_empty() || channels == 0 || src_rate == 0 {
        return Vec::new();
    }
    let frame_count = interleaved.len() / channels;
    let mut mono = Vec::with_capacity(frame_count);
    for frame in interleaved.chunks_exact(channels) {
        let sum: f32 = frame.iter().copied().sum();
        let sample = ((sum / channels as f32) * gain).clamp(-1.0, 1.0);
        mono.push(sample);
    }

    if src_rate == 16_000 {
        return mono;
    }

    let ratio = src_rate as f64 / 16_000.0;
    let out_len = ((mono.len() as f64) / ratio).floor() as usize;
    let mut resampled = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let src_pos = i as f64 * ratio;
        let idx = src_pos.floor() as usize;
        let frac = (src_pos - idx as f64) as f32;
        let s0 = mono.get(idx).copied().unwrap_or(0.0);
        let s1 = mono.get(idx + 1).copied().unwrap_or(s0);
        resampled.push(s0 + (s1 - s0) * frac);
    }
    resampled
}

/// Honest signal-health evaluation against the live adaptive VAD gate (Bug 13.1):
/// Any level below `vad_threshold_db` reports `"below_gate"` (never `"good"`),
/// so operators immediately know to raise gain or feed louder instead of seeing a misleading GOOD badge.
pub fn compute_signal_health_with_gate(
    samples: &[f32],
    vad_threshold_db: f32,
) -> (f32, f32, String, bool) {
    if samples.is_empty() {
        return (-60.0, -60.0, "idle".to_string(), false);
    }
    let mut sum_sq = 0.0_f64;
    let mut peak = 0.0_f32;
    for &s in samples {
        let abs = s.abs();
        if abs > peak {
            peak = abs;
        }
        sum_sq += (s as f64) * (s as f64);
    }
    let rms = (sum_sq / samples.len() as f64).sqrt() as f32;
    let rms_db = if rms > 1e-6 {
        (20.0 * rms.log10()).clamp(-60.0, 0.0)
    } else {
        -60.0
    };
    let peak_db = if peak > 1e-6 {
        (20.0 * peak.log10()).clamp(-60.0, 0.0)
    } else {
        -60.0
    };

    let (status, speech_active) = if peak_db >= -1.0 {
        ("clipping", true)
    } else if rms_db < vad_threshold_db {
        ("below_gate", false)
    } else {
        ("good", true)
    };
    (rms_db, peak_db, status.to_string(), speech_active)
}

pub struct ActiveCaptureHandle {
    running: Arc<AtomicBool>,
    pub device_name: String,
    pub model_id: String,
    pub worker_instance_id: String,
    pub worker_exited: Arc<AtomicBool>,
    pub gain: Arc<Mutex<f32>>,
}

impl ActiveCaptureHandle {
    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
    }

    pub fn set_gain(&self, new_gain: f32) {
        if let Ok(mut g) = self.gain.lock() {
            *g = new_gain.clamp(0.1, 16.0);
        }
    }
}

/// Starts a background Windows WASAPI capture thread feeding 16 kHz mono PCM chunks
/// into `pcm_tx` and emitting honest live signal-health telemetry against `shared_vad`.
pub fn spawn_wasapi_capture(
    app: AppHandle,
    device_name_filter: Option<String>,
    initial_gain: f32,
    model_id: String,
    worker_instance_id: String,
    worker_exited: Arc<AtomicBool>,
    shared_vad: Arc<SharedVadState>,
    pcm_tx: std::sync::mpsc::SyncSender<Vec<f32>>,
) -> Result<ActiveCaptureHandle, String> {
    let host = cpal::default_host();
    let device = if let Some(ref wanted) = device_name_filter {
        host.input_devices()
            .map_err(|e| e.to_string())?
            .find(|d| d.name().map(|n| n == *wanted).unwrap_or(false))
            .or_else(|| host.default_input_device())
    } else {
        host.default_input_device()
    }
    .ok_or_else(|| {
        "No Windows audio input device found. Connect the hall mixer interface.".to_string()
    })?;

    let actual_name = device
        .name()
        .unwrap_or_else(|_| "Default Mixer Input".to_string());
    let supported_config = device
        .default_input_config()
        .map_err(|e| format!("Failed to read audio device config: {}", e))?;

    let sample_rate = supported_config.sample_rate().0;
    let channels = supported_config.channels() as usize;
    let running = Arc::new(AtomicBool::new(true));
    let running_thread = running.clone();
    let gain = Arc::new(Mutex::new(initial_gain.clamp(0.1, 16.0)));
    let gain_cb = gain.clone();
    let name_for_thread = actual_name.clone();
    let model_for_thread = model_id.clone();

    std::thread::spawn(move || {
        let app_cb = app.clone();
        let name_cb = name_for_thread.clone();
        let model_cb = model_for_thread.clone();
        let vad_cb = shared_vad.clone();
        let err_fn = |err| eprintln!("[AudioCapture] WASAPI stream error: {}", err);
        let sample_format = supported_config.sample_format();
        let stream_config: cpal::StreamConfig = supported_config.into();

        let process_f32 = move |data: &[f32]| {
            let current_gain = gain_cb.lock().map(|g| *g).unwrap_or(1.0);
            let pcm_16k = downmix_and_resample_to_16k(data, channels, sample_rate, current_gain);
            let vad_gate = vad_cb.vad_threshold_db();
            let noise_floor = vad_cb.noise_floor_db();
            let (rms_db, peak_db, status, speech_active) =
                compute_signal_health_with_gate(&pcm_16k, vad_gate);
            vad_cb.record_capture_frame(rms_db);

            match pcm_tx.try_send(pcm_16k) {
                Ok(()) => {}
                Err(std::sync::mpsc::TrySendError::Full(_)) => {
                    // Bounded backpressure: worker is busy loading or decoding; drop stale frame cleanly
                }
                Err(std::sync::mpsc::TrySendError::Disconnected(_)) => {
                    let fails = vad_cb.record_send_failure();
                    if fails == 1 || fails % 50 == 0 {
                        let msg = format!(
                            "PCM channel broken: Whisper worker ({}) stopped receiving audio ({} chunks dropped). Check model status and restart Listen.",
                            model_cb, fails
                        );
                        eprintln!("[AudioCapture] {}", msg);
                        let _ = app_cb.emit(
                            crate::stt_whisper::TRANSCRIPT_ERROR_TOPIC,
                            crate::stt_whisper::NativeTranscriptErrorPayload {
                                stage: "pcm_channel".to_string(),
                                message: msg,
                                model_id: model_cb.clone(),
                                model_path: String::new(),
                                timestamp_ms: chrono::Utc::now().timestamp_millis(),
                            },
                        );
                    }
                }
            }

            let _ = app_cb.emit(
                "pipeline://telemetry",
                AudioTelemetryEvent {
                    device_name: name_cb.clone(),
                    rms_db,
                    peak_db,
                    status,
                    speech_active,
                    vad_threshold_db: vad_gate,
                    noise_floor_db: noise_floor,
                    pcm_send_failures: vad_cb.send_failures(),
                },
            );
        };

        let stream_res = match sample_format {
            cpal::SampleFormat::F32 => device.build_input_stream(
                &stream_config,
                move |data: &[f32], _| process_f32(data),
                err_fn,
                None,
            ),
            cpal::SampleFormat::I16 => device.build_input_stream(
                &stream_config,
                move |data: &[i16], _| {
                    let f32_buf: Vec<f32> = data.iter().map(|&s| s as f32 / 32768.0).collect();
                    process_f32(&f32_buf);
                },
                err_fn,
                None,
            ),
            cpal::SampleFormat::U16 => device.build_input_stream(
                &stream_config,
                move |data: &[u16], _| {
                    let f32_buf: Vec<f32> =
                        data.iter().map(|&s| (s as f32 / 32768.0) - 1.0).collect();
                    process_f32(&f32_buf);
                },
                err_fn,
                None,
            ),
            _ => device.build_input_stream(
                &stream_config,
                move |data: &[f32], _| process_f32(data),
                err_fn,
                None,
            ),
        };

        match stream_res {
            Ok(stream) => {
                if stream.play().is_ok() {
                    while running_thread.load(Ordering::SeqCst) {
                        std::thread::sleep(std::time::Duration::from_millis(80));
                    }
                }
            }
            Err(e) => {
                let _ = app.emit(
                    "pipeline://telemetry",
                    AudioTelemetryEvent {
                        device_name: name_for_thread,
                        rms_db: -60.0,
                        peak_db: -60.0,
                        status: "disconnected".to_string(),
                        speech_active: false,
                        vad_threshold_db: shared_vad.vad_threshold_db(),
                        noise_floor_db: shared_vad.noise_floor_db(),
                        pcm_send_failures: shared_vad.send_failures(),
                    },
                );
                eprintln!("[AudioCapture] Failed to start stream: {}", e);
            }
        }
    });

    Ok(ActiveCaptureHandle {
        running,
        device_name: actual_name,
        model_id,
        worker_instance_id,
        worker_exited,
        gain,
    })
}
