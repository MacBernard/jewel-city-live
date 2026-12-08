export type SignalHealthStatus =
  | "idle"
  | "good"
  | "below_gate"
  | "low"
  | "clipping"
  | "disconnected";

export interface AudioSignalTelemetry {
  deviceName: string;
  rmsDb: number;
  peakDb: number;
  status: SignalHealthStatus;
  speechActive: boolean;
  vadThresholdDb?: number;
  noiseFloorDb?: number;
  pcmSendFailures?: number;
}

export interface AudioInputDeviceOption {
  id: string;
  label: string;
}

export const IDLE_TELEMETRY: AudioSignalTelemetry = {
  deviceName: "No audio input active",
  rmsDb: -60,
  peakDb: -60,
  status: "idle",
  speechActive: false,
  vadThresholdDb: -48,
  noiseFloorDb: -54,
  pcmSendFailures: 0,
};

export function describeSignalHealth(telemetry: AudioSignalTelemetry): {
  shortBadge: string;
  hint: string | null;
  isBelowGate: boolean;
} {
  const gate = telemetry.vadThresholdDb ?? -48;
  switch (telemetry.status) {
    case "clipping":
      return {
        shortBadge: "CLIPPING",
        hint: "Signal is clipping (>= -1 dBFS) — lower input gain or mixer output.",
        isBelowGate: false,
      };
    case "below_gate":
    case "low":
      return {
        shortBadge: "TOO QUIET FOR GATE",
        hint: `Too quiet for the voice gate (${telemetry.rmsDb.toFixed(0)} dBFS < gate ${gate.toFixed(
          0
        )} dBFS) — raise gain or feed louder.`,
        isBelowGate: true,
      };
    case "good":
      return {
        shortBadge: telemetry.speechActive ? "SPEECH" : "GOOD",
        hint: null,
        isBelowGate: false,
      };
    case "disconnected":
      return {
        shortBadge: "DISCONNECTED",
        hint: "Audio input disconnected — check mixer interface.",
        isBelowGate: false,
      };
    default:
      return { shortBadge: "IDLE", hint: null, isBelowGate: false };
  }
}

export function downsampleFloat32ToInt16(
  input: Float32Array,
  srcSampleRate: number,
  targetSampleRate = 16000,
  gain = 1.0
): Int16Array {
  if (input.length === 0 || srcSampleRate <= 0) return new Int16Array(0);
  const ratio = srcSampleRate / targetSampleRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[idx + 1] ?? s0;
    const sample = Math.max(-1, Math.min(1, (s0 + (s1 - s0) * frac) * gain));
    out[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }
  return out;
}

export function analyzeAudioFrame(
  samples: Float32Array,
  gain = 1.0,
  gateDb = -46,
  noiseFloorDb = -52
): Omit<AudioSignalTelemetry, "deviceName"> {
  if (samples.length === 0) {
    return { rmsDb: -60, peakDb: -60, status: "idle", speechActive: false };
  }
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] * gain));
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  const rmsDb = rms > 1e-6 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
  const peakDb = peak > 1e-6 ? Math.max(-60, Math.min(0, 20 * Math.log10(peak))) : -60;

  let status: SignalHealthStatus = "good";
  if (peakDb >= -1.0) status = "clipping";
  else if (rmsDb < gateDb) status = "below_gate";

  return {
    rmsDb,
    peakDb,
    status,
    speechActive: rmsDb >= gateDb,
    vadThresholdDb: gateDb,
    noiseFloorDb,
    pcmSendFailures: 0,
  };
}

/**
 * Encodes 16 kHz mono Int16 PCM into a standard RIFF/WAV ArrayBuffer (for Gemini Audio API).
 */
export function encodePcm16ToWav(pcm: Int16Array, sampleRate = 16000): ArrayBuffer {
  const byteLength = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + byteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, byteLength, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i++) {
    view.setInt16(offset, pcm[i], true);
    offset += 2;
  }
  return buffer;
}

export async function listBrowserAudioInputs(): Promise<AudioInputDeviceOption[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === "audioinput")
      .map((d, idx) => ({
        id: d.deviceId,
        label: d.label || `Audio Input ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

export class MixerAudioCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private gain = 1.0;

  setGain(gain: number): void {
    this.gain = Math.max(0.1, Math.min(16.0, gain));
  }

  async start(options: {
    deviceId?: string;
    gain?: number;
    onTelemetry: (t: AudioSignalTelemetry) => void;
    onPcm16Chunk: (pcm: Int16Array, sampleRate: number, speechActive: boolean) => void;
  }): Promise<string> {
    await this.stop();
    if (options.gain !== undefined) this.setGain(options.gain);

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone / mixer audio capture is unavailable in this environment.");
    }

    // Resolve browser MediaDeviceId safely: in Tauri, PipelinePanel stores the Windows WASAPI
    // display name (e.g. "Line In (Realtek...)"), which would throw OverconstrainedError if passed
    // as `{ exact }` to WebView2 getUserMedia. Match by deviceId OR label, falling back cleanly.
    let resolvedDeviceConstraint: ConstrainDOMString | undefined;
    if (options.deviceId) {
      const requested = options.deviceId.trim();
      if (navigator.mediaDevices.enumerateDevices) {
        try {
          const all = await navigator.mediaDevices.enumerateDevices();
          const inputs = all.filter((d) => d.kind === "audioinput");
          const byId = inputs.find((d) => d.deviceId === requested);
          if (byId) {
            resolvedDeviceConstraint = { exact: byId.deviceId };
          } else {
            const reqLower = requested.toLowerCase();
            const byLabel = inputs.find(
              (d) =>
                d.label &&
                (d.label.toLowerCase() === reqLower ||
                  d.label.toLowerCase().includes(reqLower) ||
                  reqLower.includes(d.label.toLowerCase()))
            );
            if (byLabel && byLabel.deviceId) {
              resolvedDeviceConstraint = { ideal: byLabel.deviceId };
            }
          }
        } catch {
          resolvedDeviceConstraint = { ideal: requested };
        }
      } else {
        resolvedDeviceConstraint = { ideal: requested };
      }
    }

    // Disable browser echoCancellation / noiseSuppression so sermon & mixer feeds stay natural.
    // On failure (e.g. WASAPI releasing the mic right after switching Offline -> Online, or a
    // device constraint mismatch), wait 300ms and retry with default audio input so Online mode
    // never fails to start.
    const constraints: MediaStreamConstraints = {
      audio: {
        deviceId: resolvedDeviceConstraint,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
      video: false,
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch {
      await new Promise((r) => setTimeout(r, 300));
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: true,
            channelCount: 1,
          },
          video: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
    }
    this.stream = stream;

    const track = stream.getAudioTracks()[0];
    const deviceName = track?.label || "Hall Mixer / Audio Input";
    if (track) {
      track.onended = () => {
        options.onTelemetry({
          deviceName,
          rmsDb: -60,
          peakDb: -60,
          status: "disconnected",
          speechActive: false,
        });
      };
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }

    const source = ctx.createMediaStreamSource(stream);
    this.source = source;

    const processor = ctx.createScriptProcessor(4096, 1, 1);
    this.processor = processor;

    // Route through a zero-gain node so audio never leaks back into local speakers
    const silentSink = ctx.createGain();
    silentSink.gain.value = 0;

    // Permissive online gate (-56 dBFS) so quiet laptop mics (-45 to -55 dBFS) ALWAYS pass
    // audio to Online engines (Gemini Audio / Deepgram) instead of getting silenced as TOO QUIET.
    // Never let calibration lock the gate high when someone is already speaking on startup.
    const calSamples: number[] = [];
    let adaptiveFloorDb = -58;
    let adaptiveGateDb = -55;

    processor.onaudioprocess = (ev) => {
      const input = ev.inputBuffer.getChannelData(0);
      const metrics = analyzeAudioFrame(input, this.gain, adaptiveGateDb, adaptiveFloorDb);

      // Calibrate floor gently over first ~15 frames (~1.3s), strictly capped at -52 dBFS
      // so starting Listen mid-sermon can NEVER lock the online gate above speech!
      if (calSamples.length < 15) {
        calSamples.push(metrics.rmsDb);
        if (calSamples.length === 15) {
          const sorted = [...calSamples].sort((a, b) => a - b);
          const p20 = sorted[Math.floor(sorted.length * 0.2)];
          adaptiveFloorDb = Math.max(-59, Math.min(-52, p20));
          adaptiveGateDb = Math.max(-56, Math.min(-49, adaptiveFloorDb + 3));
        }
      } else if (metrics.rmsDb < adaptiveGateDb) {
        adaptiveFloorDb = Math.max(-59, Math.min(-52, adaptiveFloorDb * 0.97 + metrics.rmsDb * 0.03));
        adaptiveGateDb = Math.max(-56, Math.min(-49, adaptiveFloorDb + 3));
      }

      options.onTelemetry({
        deviceName,
        ...metrics,
      });
      const pcm16 = downsampleFloat32ToInt16(input, ctx.sampleRate, 16000, this.gain);
      options.onPcm16Chunk(pcm16, 16000, metrics.speechActive || metrics.rmsDb >= -56);
    };

    source.connect(processor);
    processor.connect(silentSink);
    silentSink.connect(ctx.destination);
    return deviceName;
  }

  async stop(): Promise<void> {
    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.ctx) {
      await this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }
}
