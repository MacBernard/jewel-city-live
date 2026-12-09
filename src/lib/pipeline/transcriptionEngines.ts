import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import {
  isTauriRuntime,
  NativeTranscriptError,
  WorkerDiagnostics,
} from "../tauriBridge";
import { encodePcm16ToWav } from "./audioCapture";
import {
  discoverActiveGeminiFlashModel,
  getCachedOrDefaultGeminiModel,
  postGeminiGenerateContent,
  readGeminiErrorDetail,
} from "./geminiModels";
import { PipelineSettings, SttEngineId } from "./pipelineSettings";

export interface TranscriptSegment {
  id: string;
  text: string;
  isFinal: boolean;
  timestampMs: number;
  engine: string;
}

export interface SttEngineCallbacks {
  onTranscript: (segment: TranscriptSegment) => void;
  onStatus: (message: string) => void;
  onFailoverNeeded: (reason: string, target?: SttEngineId) => void;
  onDiagnostics?: (diag: WorkerDiagnostics) => void;
  onError?: (err: NativeTranscriptError) => void;
}

/**
 * Module 1 Boundary Rule:
 * Every transcription backend implements this identical interface so Deepgram,
 * Gemini Audio, and Local Whisper (and future Hausa/Yoruba/Igbo/Pidgin models)
 * swap cleanly with zero UI coupling.
 */
export interface TranscriptionEnginePlugin {
  readonly id: SttEngineId;
  readonly label: string;
  readonly isOffline: boolean;
  start(settings: PipelineSettings, callbacks: SttEngineCallbacks): Promise<void>;
  stop(): Promise<void>;
  pushAudioPcm16?(pcm: Int16Array, sampleRate: number, speechActive: boolean): void;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Engine 1: Offline-first local Whisper engine.
 * - Inside Tauri 2: invokes Rust `audio_start_capture` + `whisper-rs` worker.
 * - In browser preview: gracefully falls back to Web Speech API (if available) so
 *   operators can test live speech-to-scripture immediately.
 */
export class OfflineWhisperEngine implements TranscriptionEnginePlugin {
  readonly id: SttEngineId = "offline_whisper";
  readonly label = "Offline Whisper (Windows)";
  readonly isOffline = true;

  private unlistenTranscript: UnlistenFn | null = null;
  private unlistenStatus: UnlistenFn | null = null;
  private unlistenDiagnostics: UnlistenFn | null = null;
  private unlistenError: UnlistenFn | null = null;
  private speechRec: { stop: () => void } | null = null;
  private active = false;

  async start(settings: PipelineSettings, callbacks: SttEngineCallbacks): Promise<void> {
    this.active = true;

    if (isTauriRuntime()) {
      try {
        this.unlistenStatus = await listen<{
          message: string;
          engine: string;
          ready: boolean;
        }>("pipeline://status", (ev) => {
          callbacks.onStatus(ev.payload.message);
        });

        this.unlistenDiagnostics = await listen<WorkerDiagnostics>(
          "pipeline://diagnostics",
          (ev) => {
            callbacks.onDiagnostics?.(ev.payload);
          }
        );

        this.unlistenError = await listen<NativeTranscriptError>(
          "pipeline://transcript_error",
          (ev) => {
            callbacks.onError?.(ev.payload);
          }
        );

        this.unlistenTranscript = await listen<{
          id: string;
          text: string;
          is_final: boolean;
          timestamp_ms: number;
          engine: string;
        }>("pipeline://transcript", (ev) => {
          callbacks.onTranscript({
            id: ev.payload.id,
            text: ev.payload.text,
            isFinal: ev.payload.is_final,
            timestampMs: ev.payload.timestamp_ms,
            engine: ev.payload.engine,
          });
        });

        const deviceName = await invoke<string>("audio_start_capture", {
          deviceName: settings.selectedAudioDeviceId || null,
          gain: settings.inputGain,
          whisperModel: settings.whisperModel,
        });
        callbacks.onStatus(
          `WASAPI capture active on ${deviceName} — initializing whisper.cpp (${settings.whisperModel})...`
        );
        return;
      } catch (err) {
        // Clean up any registered Tauri listeners so failed starts never leak duplicates
        await this.stop().catch(() => {});
        throw err;
      }
    }

    // Browser dev preview fallback: Web Speech API if supported
    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      callbacks.onStatus(
        `Offline Whisper (${settings.whisperModel}) ready in Tauri .exe; browser preview uses mixer level meter + simulator.`
      );
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new SpeechRecognitionCtor() as any;
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (event: any) => {
      if (!this.active) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = String(res[0]?.transcript ?? "").trim();
        if (!text) continue;
        callbacks.onTranscript({
          id: crypto.randomUUID(),
          text,
          isFinal: Boolean(res.isFinal),
          timestampMs: Date.now(),
          engine: "Browser Speech Preview",
        });
      }
    };

    let fatalSpeechError = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onerror = (event: any) => {
      const code = String(event?.error ?? "");
      if (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture") {
        fatalSpeechError = true;
        this.active = false;
        callbacks.onStatus(`Browser Speech stopped (${code}).`);
      }
    };

    rec.onend = () => {
      if (this.active && !fatalSpeechError) {
        window.setTimeout(() => {
          if (!this.active || fatalSpeechError) return;
          try {
            rec.start();
          } catch {
            // ignore restart race
          }
        }, 400);
      }
    };

    rec.start();
    this.speechRec = rec;
    callbacks.onStatus("Live mic listening (Browser Speech Preview; native whisper-rs activates in Tauri .exe)");
  }

  async stop(): Promise<void> {
    this.active = false;
    if (this.unlistenStatus) {
      this.unlistenStatus();
      this.unlistenStatus = null;
    }
    if (this.unlistenDiagnostics) {
      this.unlistenDiagnostics();
      this.unlistenDiagnostics = null;
    }
    if (this.unlistenError) {
      this.unlistenError();
      this.unlistenError = null;
    }
    if (this.unlistenTranscript) {
      this.unlistenTranscript();
      this.unlistenTranscript = null;
    }
    if (isTauriRuntime()) {
      await invoke("audio_stop_capture").catch(() => {});
    }
    if (this.speechRec) {
      try {
        this.speechRec.stop();
      } catch {
        // ignore
      }
      this.speechRec = null;
    }
  }
}

/**
 * Deepgram failover chain (Benedict, Dec 9 2026): Deepgram Nova-3 is the PRIMARY
 * transcription engine; Gemini Audio is its alternative while the internet is up;
 * Offline Whisper takes over only when there is no connection.
 */
export const DEEPGRAM_MAX_RECONNECT_ATTEMPTS = 5;

export function deepgramFailoverTarget(settings: PipelineSettings): SttEngineId {
  if (!navigator.onLine) return "offline_whisper";
  return settings.geminiApiKey.trim() ? "online_gemini" : "offline_whisper";
}

/**
 * Engine 2: Online Deepgram Nova-3 real-time WebSocket streaming (<300ms latency).
 * PRIMARY transcription engine (Benedict, Dec 9 2026): when Deepgram is selected it is
 * the ONLY engine - no silent drop to Offline Whisper. Connection trouble triggers an
 * automatic Deepgram reconnect loop (1s, 2s, 4s, 8s, then a 15s cap) so a mid-service
 * internet hiccup heals itself instead of switching engines.
 */
export class DeepgramNova3Engine implements TranscriptionEnginePlugin {
  readonly id: SttEngineId = "online_deepgram";
  readonly label = "Deepgram Nova-3 (Online)";
  readonly isOffline = false;

  private ws: WebSocket | null = null;
  private connectTimeout: number | null = null;
  private stopped = false;
  // Connection epoch: bumped on every (re)connect and on every failure, so stale
  // WebSocket handlers from a previous connection can never double-fire.
  private connectEpoch = 0;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private lastSettings: PipelineSettings | null = null;
  private lastCallbacks: SttEngineCallbacks | null = null;
  // Stable-id streaming (parked-test spec): ONE segment id per utterance, text updated in
  // place as words stream in, and a fresh id only after Deepgram's speech_final pause marker.
  private utteranceId = crypto.randomUUID();
  private utteranceFinalText = "";
  private utterancePartialText = "";

  async start(settings: PipelineSettings, callbacks: SttEngineCallbacks): Promise<void> {
    this.stopped = false;
    this.reconnectAttempt = 0;
    this.utteranceId = crypto.randomUUID();
    this.utteranceFinalText = "";
    this.utterancePartialText = "";
    this.lastSettings = settings;
    this.lastCallbacks = callbacks;

    const apiKey = settings.deepgramApiKey.trim();
    if (!apiKey) {
      const target = deepgramFailoverTarget(settings);
      callbacks.onFailoverNeeded(
        target === "online_gemini"
          ? "Deepgram API key not configured - switching to the Gemini Audio alternative."
          : "Deepgram API key not configured and no Gemini key either - switching to Offline Whisper.",
        target
      );
      return;
    }
    if (!navigator.onLine) {
      this.scheduleReconnect("No internet yet - Deepgram will connect automatically once the network is back");
      return;
    }
    this.connect();
  }

  private connect(): void {
    if (this.stopped || !this.lastSettings || !this.lastCallbacks) return;
    const settings = this.lastSettings;
    const callbacks = this.lastCallbacks;
    const apiKey = settings.deepgramApiKey.trim();
    if (!apiKey) {
      callbacks.onStatus(
        "Deepgram is the transcription engine, but no API key is configured - add it in AI Pipeline settings."
      );
      return;
    }
    const epoch = ++this.connectEpoch;

    const url =
      "wss://api.deepgram.com/v1/listen?model=nova-3&language=en&encoding=linear16&sample_rate=16000&channels=1&interim_results=true&smart_format=true&endpointing=300";

    const ws = new WebSocket(url, ["token", apiKey]);
    this.ws = ws;

    // Generous handshake window for slower church-hall connections (was 2.5s, which
    // tripped failover on healthy-but-slow networks).
    this.connectTimeout = window.setTimeout(() => {
      if (epoch !== this.connectEpoch || this.stopped) return;
      if (ws.readyState !== WebSocket.OPEN) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        this.scheduleReconnect("Deepgram took too long to connect");
      }
    }, 8000);

    ws.onopen = () => {
      if (epoch !== this.connectEpoch || this.stopped) return;
      if (this.connectTimeout) {
        window.clearTimeout(this.connectTimeout);
        this.connectTimeout = null;
      }
      this.reconnectAttempt = 0;
      // A fresh connection starts a fresh utterance.
      this.utteranceId = crypto.randomUUID();
      this.utteranceFinalText = "";
      this.utterancePartialText = "";
      callbacks.onStatus("Deepgram Nova-3 streaming live (16 kHz PCM)");
    };

    ws.onmessage = (ev) => {
      if (this.stopped || epoch !== this.connectEpoch) return;
      try {
        const msg = JSON.parse(String(ev.data)) as {
          is_final?: boolean;
          speech_final?: boolean;
          channel?: { alternatives?: { transcript?: string }[] };
        };
        const text = msg.channel?.alternatives?.[0]?.transcript?.trim() ?? "";
        if (!text) return;
        if (msg.is_final) {
          // A finalized chunk locks its words into the utterance; the next interim starts clean.
          this.utteranceFinalText = this.utteranceFinalText
            ? `${this.utteranceFinalText} ${text}`
            : text;
          this.utterancePartialText = "";
        } else {
          this.utterancePartialText = text;
        }
        const full = [this.utteranceFinalText, this.utterancePartialText]
          .filter(Boolean)
          .join(" ");
        if (!full) return;
        callbacks.onTranscript({
          id: this.utteranceId,
          text: full,
          isFinal: Boolean(msg.is_final),
          timestampMs: Date.now(),
          engine: "Deepgram Nova-3",
        });
        if (msg.speech_final) {
          this.utteranceId = crypto.randomUUID();
          this.utteranceFinalText = "";
          this.utterancePartialText = "";
        }
      } catch {
        // ignore non-transcript frames
      }
    };

    ws.onerror = () => {
      if (epoch !== this.connectEpoch || this.stopped) return;
      try {
        ws.close();
      } catch {
        // ignore
      }
      this.scheduleReconnect("Deepgram connection error");
    };

    ws.onclose = () => {
      if (epoch !== this.connectEpoch || this.stopped) return;
      this.scheduleReconnect("Deepgram connection closed");
    };
  }

  /**
   * Failover-chain resilience: Deepgram retries itself first (backoff 1s, 2s, 4s, 8s,
   * 15s) so a brief church-hall hiccup heals on its own. Only after
   * DEEPGRAM_MAX_RECONNECT_ATTEMPTS failed attempts does it hand off: to Gemini Audio
   * when the internet is up, or to Offline Whisper when there is no connection.
   */
  private scheduleReconnect(reason: string): void {
    if (this.stopped || !this.lastSettings || !this.lastCallbacks) return;
    this.connectEpoch++; // invalidate every handler from the failed connection
    if (this.connectTimeout) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    this.ws = null;
    this.reconnectAttempt++;
    const callbacks = this.lastCallbacks;
    if (this.reconnectAttempt > DEEPGRAM_MAX_RECONNECT_ATTEMPTS) {
      const target = deepgramFailoverTarget(this.lastSettings);
      callbacks.onFailoverNeeded(
        target === "online_gemini"
          ? "Deepgram unreachable after 5 reconnect attempts - switching to the Gemini Audio alternative."
          : "Deepgram unreachable and no internet for Gemini - switching to Offline Whisper.",
        target
      );
      return;
    }
    const delayMs = Math.min(15000, 1000 * Math.pow(2, this.reconnectAttempt - 1));
    callbacks.onStatus(
      `${reason} - reconnecting (attempt ${this.reconnectAttempt}/${DEEPGRAM_MAX_RECONNECT_ATTEMPTS})...`
    );
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  pushAudioPcm16(pcm: Int16Array): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && pcm.length > 0) {
      this.ws.send(pcm.buffer);
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.connectTimeout) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

/**
 * Engine 3: Online Gemini Audio API (VAD-gated 4-second WAV chunks via gemini-2.5-flash).
 * Single Gemini API key covers both audio transcription and Pass B uncited scripture detection.
 */
export class GeminiAudioEngine implements TranscriptionEnginePlugin {
  readonly id: SttEngineId = "online_gemini";
  readonly label = "Gemini Audio (Online)";
  readonly isOffline = false;

  private apiKey = "";
  private callbacks: SttEngineCallbacks | null = null;
  private pcmBuffer: Int16Array[] = [];
  private bufferedSamples = 0;
  private hadSpeech = false;
  private inFlight = false;
  private stopped = false;
  private consecutiveErrors = 0;
  private activeAbort: AbortController | null = null;
  private chunksRawTotal = 0;
  private chunksGatedTotal = 0;
  private chunksRawWindow = 0;
  private chunksGatedWindow = 0;
  private rateWindowStart = 0;
  private inferenceAttempts = 0;
  private transcriptsEmitted = 0;

  private activeModel = "gemini-2.5-flash";

  private emitOnlineDiag(lastError: string | null = null): void {
    const now = performance.now();
    const elapsedSec = Math.max(0.25, (now - this.rateWindowStart) / 1000);
    const rawRate = this.chunksRawWindow / elapsedSec;
    const gatedRate = this.chunksGatedWindow / elapsedSec;
    this.callbacks?.onDiagnostics?.({
      activeCargoFeatures: "online-gemini",
      localWhisperCompiled: true,
      modelId: this.activeModel,
      workerInstanceId: "gem-live",
      activeWorkerModelId: this.activeModel,
      workerActive: !this.stopped,
      loadState: this.stopped ? "idle" : "ready",
      loadElapsedMs: 0,
      modelPath: "https://generativelanguage.googleapis.com",
      modelExists: true,
      modelSizeBytes: 0,
      modelExpectedBytes: 0,
      modelIntegrityOk: true,
      modelLoaded: !this.stopped,
      modelLoadError: null,
      chunksTotal: this.chunksRawTotal,
      chunksPerSec: rawRate,
      chunksRawTotal: this.chunksRawTotal,
      chunksRawPerSec: rawRate,
      chunksGatedTotal: this.chunksGatedTotal,
      chunksGatedPerSec: gatedRate,
      pcmSendFailures: 0,
      noiseFloorDb: -56,
      vadThresholdDb: -51,
      vadCalibrated: true,
      calibrationWarning: null,
      utterancesDroppedSilence: 0,
      speechWindowsDetected: this.inferenceAttempts,
      inferenceAttempts: this.inferenceAttempts,
      transcriptsEmitted: this.transcriptsEmitted,
      lastRmsDb: -40,
      lastError,
      transcriptTopic: "gemini-audio-api",
      logPath: "",
    });
  }

  async start(settings: PipelineSettings, callbacks: SttEngineCallbacks): Promise<void> {
    this.stopped = false;
    this.inFlight = false;
    this.consecutiveErrors = 0;
    this.chunksRawTotal = 0;
    this.chunksGatedTotal = 0;
    this.chunksRawWindow = 0;
    this.chunksGatedWindow = 0;
    this.rateWindowStart = performance.now();
    this.inferenceAttempts = 0;
    this.transcriptsEmitted = 0;
    this.apiKey = settings.geminiApiKey.trim();
    this.callbacks = callbacks;
    this.pcmBuffer = [];
    this.bufferedSamples = 0;
    this.hadSpeech = false;

    if (!this.apiKey) {
      this.stopped = true;
      callbacks.onFailoverNeeded("Gemini API key not configured — falling back to Offline Whisper.");
      return;
    }
    if (!navigator.onLine) {
      this.stopped = true;
      callbacks.onFailoverNeeded("Network offline — falling back to Offline Whisper.");
      return;
    }
    this.activeModel = getCachedOrDefaultGeminiModel(this.apiKey);
    this.emitOnlineDiag();
    callbacks.onStatus(`Gemini Audio STT active (${this.activeModel} — 2s live streaming)`);
    // Proactively discover the exact active Flash model on this API key so the first clip never 404s
    void discoverActiveGeminiFlashModel(this.apiKey).then((resolved) => {
      if (!this.stopped && resolved && resolved !== this.activeModel) {
        this.activeModel = resolved;
        this.emitOnlineDiag();
        this.callbacks?.onStatus(`Gemini Audio STT active (${this.activeModel} — 2s live streaming)`);
      }
    });
  }

  pushAudioPcm16(pcm: Int16Array, sampleRate: number, speechActive: boolean): void {
    if (this.stopped || !this.apiKey) return;
    this.chunksRawTotal += 1;
    this.chunksRawWindow += 1;

    // Also inspect PCM peak directly so a quiet laptop mic (-45 to -56 dBFS) ALWAYS triggers
    // online transcription instead of getting silenced by an overly conservative gate.
    let chunkActive = speechActive;
    if (!chunkActive && pcm.length > 0) {
      let peak = 0;
      for (let i = 0; i < pcm.length; i += 4) {
        const a = Math.abs(pcm[i]);
        if (a > peak) peak = a;
      }
      if (peak >= 45) chunkActive = true; // ~-57 dBFS
    }

    if (chunkActive) {
      this.hadSpeech = true;
      this.chunksGatedTotal += 1;
      this.chunksGatedWindow += 1;
    }
    const now = performance.now();
    if (now - this.rateWindowStart >= 1000) {
      this.emitOnlineDiag();
      this.chunksRawWindow = 0;
      this.chunksGatedWindow = 0;
      this.rateWindowStart = now;
    }

    this.pcmBuffer.push(pcm);
    this.bufferedSamples += pcm.length;

    // Cap rolling buffer to 6 seconds max while an HTTP request is in flight so live text never lags behind
    const maxSamples = sampleRate * 6;
    while (this.bufferedSamples > maxSamples && this.pcmBuffer.length > 1) {
      const dropped = this.pcmBuffer.shift();
      if (dropped) this.bufferedSamples -= dropped.length;
    }

    // Flush every ~2 seconds of audio if speech was detected for Pewbeam-style snappy phrase streaming
    const targetSamples = sampleRate * 2;
    if (this.bufferedSamples >= targetSamples && !this.inFlight) {
      const merged = new Int16Array(this.bufferedSamples);
      let offset = 0;
      for (const chunk of this.pcmBuffer) {
        merged.set(chunk, offset);
        offset += chunk.length;
      }
      const shouldSend = this.hadSpeech;
      this.pcmBuffer = [];
      this.bufferedSamples = 0;
      this.hadSpeech = false;

      if (shouldSend) {
        void this.transcribeChunk(merged, sampleRate);
      }
    }
  }

  private async transcribeChunk(pcm: Int16Array, sampleRate: number): Promise<void> {
    this.inFlight = true;
    this.inferenceAttempts += 1;
    this.emitOnlineDiag();
    const t0 = performance.now();
    const controller = new AbortController();
    this.activeAbort = controller;
    const timer = globalThis.setTimeout(() => controller.abort(), 12_000);
    try {
      const wav = encodePcm16ToWav(pcm, sampleRate);
      const b64 = arrayBufferToBase64(wav);
      const { response: resp, model } = await postGeminiGenerateContent({
        apiKey: this.apiKey,
        signal: controller.signal,
        body: {
          contents: [
            {
              parts: [
                {
                  text: "Transcribe this church sermon audio verbatim in plain text. Preserve Bible book names, chapters, and verse numbers clearly. Return ONLY the transcript text, or an empty string if silent.",
                },
                {
                  inlineData: {
                    mimeType: "audio/wav",
                    data: b64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.0,
            maxOutputTokens: 512,
            thinkingConfig: { thinkingBudget: 0 },
          },
        },
      });
      this.activeModel = model;

      if (!resp.ok) {
        const fatalAuth = resp.status === 401 || resp.status === 403;
        const errText = `Gemini Audio ${await readGeminiErrorDetail(resp, model)}`;
        if (fatalAuth) {
          this.consecutiveErrors = 3;
        }
        throw new Error(errText);
      }
      const data = (await resp.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      this.consecutiveErrors = 0;
      const elapsedMs = Math.round(performance.now() - t0);
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
      if (!this.stopped) {
        this.callbacks?.onStatus(`Gemini Audio (${model}) streaming live (${elapsedMs}ms)`);
      }
      if (text && !this.stopped) {
        this.transcriptsEmitted += 1;
        this.callbacks?.onTranscript({
          id: crypto.randomUUID(),
          text,
          isFinal: true,
          timestampMs: Date.now(),
          engine: "Gemini Audio",
        });
      }
      this.emitOnlineDiag();
    } catch (err) {
      if (!this.stopped) {
        this.consecutiveErrors += 1;
        const msg = err instanceof Error ? err.message : "Gemini Audio request failed";
        this.emitOnlineDiag(msg);
        this.callbacks?.onError?.({
          stage: "gemini_audio",
          message: msg,
          modelId: "gemini-2.5-flash",
          modelPath: "",
          timestampMs: Date.now(),
        });
        if (this.consecutiveErrors >= 3 || !navigator.onLine) {
          this.stopped = true;
          this.callbacks?.onFailoverNeeded(
            `${msg} — failing over to Offline Whisper.`
          );
        } else {
          this.callbacks?.onStatus(`Gemini Audio transient retry (${this.consecutiveErrors}/3): ${msg}`);
        }
      }
    } finally {
      globalThis.clearTimeout(timer);
      if (this.activeAbort === controller) this.activeAbort = null;
      this.inFlight = false;
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.activeAbort?.abort();
    this.activeAbort = null;
    this.pcmBuffer = [];
    this.bufferedSamples = 0;
  }
}

export function createSttEngine(id: SttEngineId): TranscriptionEnginePlugin {
  switch (id) {
    case "online_deepgram":
      return new DeepgramNova3Engine();
    case "online_gemini":
      return new GeminiAudioEngine();
    default:
      return new OfflineWhisperEngine();
  }
}
