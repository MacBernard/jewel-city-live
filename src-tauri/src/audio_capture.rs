use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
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
    pub status: String, // "idle" | "good" | "low" | "clipping" | "disconnected"
    pub speech_active: bool,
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
        let name = dev.name().unwrap_or_else(|_| format!("Audio Input {}", idx + 1));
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

pub fn compute_signal_health(samples: &[f32]) -> (f32, f32, String, bool) {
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

    let status = if peak_db >= -1.0 {
        "clipping"
    } else if rms_db < -42.0 {
        "low"
    } else {
        "good"
    };
    let speech_active = rms_db > -36.0;
    (rms_db, peak_db, status.to_string(), speech_active)
}

pub struct ActiveCaptureHandle {
    running: Arc<AtomicBool>,
    pub device_name: String,
    pub gain: Arc<Mutex<f32>>,
}

impl ActiveCaptureHandle {
    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
    }

    pub fn set_gain(&self, new_gain: f32) {
        if let Ok(mut g) = self.gain.lock() {
            *g = new_gain.clamp(0.1, 4.0);
        }
    }
}

/// Starts a background Windows WASAPI capture thread feeding 16 kHz mono PCM chunks
/// into `pcm_tx` and emitting live signal-health telemetry to the Operator Deck.
pub fn spawn_wasapi_capture(
    app: AppHandle,
    device_name_filter: Option<String>,
    initial_gain: f32,
    pcm_tx: tokio::sync::mpsc::UnboundedSender<Vec<f32>>,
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
    .ok_or_else(|| "No Windows audio input device found. Connect the hall mixer interface.".to_string())?;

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
    let gain = Arc::new(Mutex::new(initial_gain.clamp(0.1, 4.0)));
    let gain_cb = gain.clone();
    let name_for_thread = actual_name.clone();

    std::thread::spawn(move || {
        let app_cb = app.clone();
        let name_cb = name_for_thread.clone();
        let err_fn = |err| eprintln!("[AudioCapture] WASAPI stream error: {}", err);
        let sample_format = supported_config.sample_format();
        let stream_config: cpal::StreamConfig = supported_config.into();

        let process_f32 = move |data: &[f32]| {
            let current_gain = gain_cb.lock().map(|g| *g).unwrap_or(1.0);
            let pcm_16k = downmix_and_resample_to_16k(data, channels, sample_rate, current_gain);
            let (rms_db, peak_db, status, speech_active) = compute_signal_health(&pcm_16k);

            let _ = app_cb.emit(
                "pipeline://telemetry",
                AudioTelemetryEvent {
                    device_name: name_cb.clone(),
                    rms_db,
                    peak_db,
                    status,
                    speech_active,
                },
            );
            let _ = pcm_tx.send(pcm_16k);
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
                    },
                );
                eprintln!("[AudioCapture] Failed to start stream: {}", e);
            }
        }
    });

    Ok(ActiveCaptureHandle {
        running,
        device_name: actual_name,
        gain,
    })
}
