import { VerseDetectionEvent } from "../../types/domain";
import { detectScripturePassA } from "../bibleParser";
import { bibleStore } from "../bibleStore";
import {
  isTauriRuntime,
  NativeTranscriptError,
  tauriAudioSetGain,
  WorkerDiagnostics,
} from "../tauriBridge";
import { AudioSignalTelemetry, IDLE_TELEMETRY, MixerAudioCapture } from "./audioCapture";
import { detectScripturePassB2, PassB2Options } from "./passB2Semantic";
import { detectScripturePassBGemini, PassBOptions } from "./passBGemini";
import { SttEngineId } from "./pipelineSettings";
import { PipelineSettings } from "./pipelineSettings";
import {
  createSttEngine,
  TranscriptionEnginePlugin,
  TranscriptSegment,
} from "./transcriptionEngines";
import { listen, UnlistenFn } from "@tauri-apps/api/event";

export interface DetectionResultWithLatency {
  detection: VerseDetectionEvent;
  latencyMs: number;
}

export interface PipelineRunnerCallbacks {
  onTelemetry: (telemetry: AudioSignalTelemetry) => void;
  onTranscript: (segment: TranscriptSegment) => void;
  onDetection: (result: DetectionResultWithLatency) => void;
  onStatus: (message: string, isRunning: boolean, activeEngineLabel: string) => void;
  onDiagnostics?: (diag: WorkerDiagnostics) => void;
  onTranscriptError?: (err: NativeTranscriptError) => void;
  onWindowChange?: (windowText: string) => void;
}

export interface PipelineRunnerDeps {
  passB2Detector?: (options: PassB2Options) => Promise<VerseDetectionEvent | null>;
  passBDetector?: (options: PassBOptions) => Promise<VerseDetectionEvent | null>;
  isOnline?: () => boolean;
}

const DEDUPE_COOLDOWN_MS = 15_000;
const ROLLING_WINDOW_MAX_SEGMENTS = 6;

/**
 * Module 1 Pipeline Coordinator:
 * Capture -> Transcribe (with automatic offline failover) ->
 * Detect (Pass A offline sub-second + Pass B online translation-aware Gemini) ->
 * Deduplicated VerseDetectionEvent with latency telemetry.
 */
export class PipelineRunner {
  private capture = new MixerAudioCapture();
  private engine: TranscriptionEnginePlugin | null = null;
  private unlistenNativeTelemetry: UnlistenFn | null = null;
  private running = false;
  private settings: PipelineSettings;
  private callbacks: PipelineRunnerCallbacks;
  private deps: PipelineRunnerDeps;

  private rollingFinalSegments: string[] = [];
  private recentDetections = new Map<string, number>();
  private passBInFlight = false;
  private failoverInFlight = false;
  private runGeneration = 0;

  constructor(
    initialSettings: PipelineSettings,
    callbacks: PipelineRunnerCallbacks,
    deps: PipelineRunnerDeps = {}
  ) {
    this.settings = initialSettings;
    this.callbacks = callbacks;
    this.deps = deps;
  }

  updateSettings(next: PipelineSettings): void {
    this.settings = next;
    this.capture.setGain(next.inputGain);
    if (isTauriRuntime()) {
      void tauriAudioSetGain(next.inputGain);
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  async start(settings: PipelineSettings): Promise<void> {
    const wasRunning = this.running;
    await this.stop();
    if (wasRunning) {
      // Allow Windows WASAPI / WebView2 to release the mic cleanly when switching Online <-> Offline live
      await new Promise((r) => setTimeout(r, 250));
    }
    const gen = ++this.runGeneration;
    this.settings = settings;
    this.running = true;
    this.failoverInFlight = false;
    this.rollingFinalSegments = [];
    this.recentDetections.clear();
    this.callbacks.onWindowChange?.("");

    const chosenEngine = createSttEngine(settings.sttMode);
    await this.startWithEngine(chosenEngine, gen);
  }

  getEvaluationWindowText(): string {
    return this.rollingFinalSegments.join(" ").trim();
  }

  clearEvaluationWindow(): void {
    this.rollingFinalSegments = [];
    this.recentDetections.clear();
    this.callbacks.onWindowChange?.("");
  }

  private async startWithEngine(
    engine: TranscriptionEnginePlugin,
    gen: number
  ): Promise<void> {
    if (!this.running || gen !== this.runGeneration) return;
    this.engine = engine;
    this.callbacks.onStatus(`Starting ${engine.label}...`, true, engine.label);

    const engineCallbacks = {
      onTranscript: (seg: TranscriptSegment) => {
        if (!this.running || gen !== this.runGeneration) return;
        this.callbacks.onTranscript(seg);
        void this.evaluateTranscript(seg);
      },
      onStatus: (msg: string) => {
        if (gen !== this.runGeneration) return;
        this.callbacks.onStatus(msg, this.running, engine.label);
      },
      onDiagnostics: (diag: WorkerDiagnostics) => {
        if (gen !== this.runGeneration) return;
        this.callbacks.onDiagnostics?.(diag);
      },
      onError: (err: NativeTranscriptError) => {
        if (gen !== this.runGeneration) return;
        this.callbacks.onTranscriptError?.(err);
      },
      onFailoverNeeded: (reason: string, target?: SttEngineId) => {
        if (
          !this.running ||
          gen !== this.runGeneration ||
          this.engine !== engine ||
          engine.isOffline ||
          this.failoverInFlight
        ) {
          return;
        }
        const resolved = target ?? "offline_whisper";
        const targetLabel =
          resolved === "online_gemini"
            ? "Gemini Audio (Failover)"
            : resolved === "online_deepgram"
            ? "Deepgram Nova-3 (Failover)"
            : "Offline Whisper (Failover)";
        this.callbacks.onStatus(reason, true, targetLabel);
        void this.failoverToEngine(gen, resolved);
      },
    };

    try {
      // In Tauri native Whisper mode, Rust owns WASAPI capture & emits pipeline://telemetry
      if (isTauriRuntime() && engine.id === "offline_whisper") {
        if (this.unlistenNativeTelemetry) {
          this.unlistenNativeTelemetry();
          this.unlistenNativeTelemetry = null;
        }
        const unlisten = await listen<{
          device_name: string;
          rms_db: number;
          peak_db: number;
          status: AudioSignalTelemetry["status"];
          speech_active: boolean;
          vad_threshold_db?: number;
          noise_floor_db?: number;
          pcm_send_failures?: number;
        }>("pipeline://telemetry", (ev) => {
          if (!this.running || gen !== this.runGeneration) return;
          this.callbacks.onTelemetry({
            deviceName: ev.payload.device_name,
            rmsDb: ev.payload.rms_db,
            peakDb: ev.payload.peak_db,
            status: ev.payload.status,
            speechActive: ev.payload.speech_active,
            vadThresholdDb: ev.payload.vad_threshold_db,
            noiseFloorDb: ev.payload.noise_floor_db,
            pcmSendFailures: ev.payload.pcm_send_failures,
          });
        });
        if (!this.running || gen !== this.runGeneration) {
          unlisten();
          return;
        }
        this.unlistenNativeTelemetry = unlisten;
        await engine.start(this.settings, engineCallbacks);
        return;
      }

      // Start Web Audio mixer capture for live dBFS meter + 16 kHz PCM feed to online engines
      await this.capture.start({
        deviceId: this.settings.selectedAudioDeviceId || undefined,
        gain: this.settings.inputGain,
        onTelemetry: (t) => {
          if (this.running && gen === this.runGeneration) this.callbacks.onTelemetry(t);
        },
        onPcm16Chunk: (pcm, rate, speechActive) => {
          if (this.running && gen === this.runGeneration) {
            this.engine?.pushAudioPcm16?.(pcm, rate, speechActive);
          }
        },
      });

      if (!this.running || gen !== this.runGeneration) {
        await this.capture.stop().catch(() => {});
        return;
      }

      await engine.start(this.settings, engineCallbacks);
    } catch (err) {
      // Preserve Tauri invoke string rejections & plain objects instead of swallowing them into a generic message
      const msg =
        typeof err === "string" && err.trim()
          ? err.trim()
          : err instanceof Error && err.message
          ? err.message
          : err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string"
          ? (err as { message: string }).message
          : (() => {
              try {
                const s = JSON.stringify(err);
                return s && s !== "{}" ? s : "Failed to start audio pipeline";
              } catch {
                return String(err || "Failed to start audio pipeline");
              }
            })();
      this.running = false;
      if (this.unlistenNativeTelemetry) {
        this.unlistenNativeTelemetry();
        this.unlistenNativeTelemetry = null;
      }
      await engine.stop().catch(() => {});
      await this.capture.stop().catch(() => {});
      if (this.engine === engine) this.engine = null;
      this.callbacks.onTelemetry(IDLE_TELEMETRY);
      this.callbacks.onStatus(`Stopped: ${msg}`, false, "Idle");
      this.callbacks.onTranscriptError?.({
        stage: "start",
        message: msg,
        modelId: this.settings.whisperModel,
        modelPath: "",
        timestampMs: Date.now(),
      });
    }
  }

  private async failoverToEngine(gen: number, target: SttEngineId): Promise<void> {
    if (this.failoverInFlight || !this.running || gen !== this.runGeneration) return;
    if (this.engine && this.engine.id === target) return; // already on the target engine
    this.failoverInFlight = true;
    try {
      if (this.engine) {
        await this.engine.stop().catch(() => {});
        this.engine = null;
      }
      // Only stop Web Audio capture when Rust WASAPI takes over (Offline Whisper in
      // Tauri) so Windows audio devices never contend. Online-to-online switches
      // (Deepgram -> Gemini) must keep the same capture feeding the new engine.
      if (target === "offline_whisper") {
        await this.capture.stop().catch(() => {});
      }
      if (!this.running || gen !== this.runGeneration) return;
      await this.startWithEngine(createSttEngine(target), gen);
    } finally {
      this.failoverInFlight = false;
    }
  }

  async stop(): Promise<void> {
    this.runGeneration++;
    this.running = false;
    this.failoverInFlight = false;
    if (this.unlistenNativeTelemetry) {
      this.unlistenNativeTelemetry();
      this.unlistenNativeTelemetry = null;
    }
    if (this.engine) {
      await this.engine.stop().catch(() => {});
      this.engine = null;
    }
    await this.capture.stop().catch(() => {});
    this.callbacks.onTelemetry(IDLE_TELEMETRY);
    this.callbacks.onStatus("Pipeline idle (manual & Pass A simulator ready)", false, "Idle");
  }

  /**
   * Unified entry point used by BOTH live audio transcription and the Booth Transcript Simulator.
   * Runs three passes behind a clean detection boundary:
   * 1. Pass A: Offline sub-second citation matcher (interim + final)
   * 2. Pass B2: Offline local semantic/paraphrase vector search over every installed translation
   * 3. Pass B: Online Gemini deep paraphrase reasoning (only if Pass A & B2 stay silent)
   *
   * Simulator isolation: when `segment.engine === "Simulator"` or `options.isolated === true`,
   * resets the rolling window to ONLY the typed phrase (zero cross-test contamination) and
   * bypasses the live 4-word minimum gate so single ultra-rare words like "schoolmaster" reach Pass B2.
   */
  async evaluateTranscript(
    segment: TranscriptSegment,
    options?: { isolated?: boolean }
  ): Promise<DetectionResultWithLatency | null> {
    const t0 = performance.now();
    const isSimulator = Boolean(options?.isolated) || segment.engine === "Simulator";
    const cleanText = segment.text.trim();

    if (isSimulator) {
      this.rollingFinalSegments = cleanText ? [cleanText] : [];
      this.callbacks.onWindowChange?.(cleanText);
    }

    // 1. Pass A: Offline sub-second reference matcher (runs on both interim and final segments)
    const passA = detectScripturePassA(cleanText);
    if (passA) {
      const emitted = this.tryEmitDetection(
        passA,
        Math.max(1, Math.round(performance.now() - t0)),
        isSimulator
      );
      if (emitted) return emitted;
      return null;
    }

    // 2. Maintain rolling window of finalized sermon speech for Pass B2 & Pass B
    if (!segment.isFinal) return null;

    if (!isSimulator) {
      if (cleanText) {
        this.rollingFinalSegments.push(cleanText);
        if (this.rollingFinalSegments.length > ROLLING_WINDOW_MAX_SEGMENTS) {
          this.rollingFinalSegments.shift();
        }
      }
      this.callbacks.onWindowChange?.(this.rollingFinalSegments.join(" ").trim());
    }

    const windowText = isSimulator ? cleanText : this.rollingFinalSegments.join(" ").trim();
    if (!windowText) return null;
    // Keep the 4-word minimum strictly for live rolling windows; simulator input reaches Pass B2 directly
    if (!isSimulator && windowText.split(/\s+/).length < 4) return null;

    // 3. Pass B2: Offline local semantic & paraphrase search (survives a dead router, <30ms)
    if (this.settings.passB2Enabled) {
      const passB2Detector = this.deps.passB2Detector ?? detectScripturePassB2;
      const passB2 = await passB2Detector({
        transcriptWindow: windowText,
        recentSegment: cleanText,
        confidenceThreshold: this.settings.passB2ConfidenceThreshold,
      });
      if (passB2) {
        const emitted = this.tryEmitDetection(
          passB2,
          Math.max(1, Math.round(performance.now() - t0)),
          isSimulator
        );
        if (emitted) return emitted;
        // Dedupe suppressed a very recent duplicate of the same verse — don't escalate to Gemini
        return null;
      }
    }

    // 4. Pass B: Online Gemini deeper paraphrase reasoning (optional online tier)
    const online = this.deps.isOnline
      ? this.deps.isOnline()
      : typeof navigator !== "undefined"
      ? navigator.onLine
      : true;

    if (
      !this.settings.passBEnabled ||
      !online ||
      !this.settings.geminiApiKey.trim() ||
      this.passBInFlight
    ) {
      return null;
    }

    if (!isSimulator && windowText.split(/\s+/).length < 5) return null;

    this.passBInFlight = true;
    try {
      const detector = this.deps.passBDetector ?? detectScripturePassBGemini;
      const passB = await detector({
        apiKey: this.settings.geminiApiKey,
        transcriptWindow: windowText,
        configuredTranslations: bibleStore
          .listAvailableForPassB()
          .map((t) => `${t.code} (${t.name})`),
        confidenceThreshold: this.settings.passBConfidenceThreshold,
      });

      if (passB) {
        return this.tryEmitDetection(
          passB,
          Math.max(1, Math.round(performance.now() - t0)),
          isSimulator
        );
      }
      return null;
    } finally {
      this.passBInFlight = false;
    }
  }

  private tryEmitDetection(
    detection: VerseDetectionEvent,
    latencyMs: number,
    skipDedupe = false
  ): DetectionResultWithLatency | null {
    const key = `${detection.book}:${detection.chapter}:${detection.verseStart}-${detection.verseEnd}`;
    const now = Date.now();
    if (!skipDedupe) {
      const lastSeen = this.recentDetections.get(key);
      if (lastSeen && now - lastSeen < DEDUPE_COOLDOWN_MS) {
        return null;
      }
      this.recentDetections.set(key, now);
    }

    // Prune stale keys periodically
    if (this.recentDetections.size > 50) {
      for (const [k, ts] of this.recentDetections.entries()) {
        if (now - ts > DEDUPE_COOLDOWN_MS * 2) this.recentDetections.delete(k);
      }
    }

    const result: DetectionResultWithLatency = { detection, latencyMs };
    this.callbacks.onDetection(result);
    return result;
  }
}
