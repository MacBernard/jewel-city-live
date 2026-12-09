import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  DeepgramNova3Engine,
  TranscriptSegment,
  deepgramFailoverTarget,
  DEEPGRAM_MAX_RECONNECT_ATTEMPTS,
} from "../transcriptionEngines";
import { DEFAULT_PIPELINE_SETTINGS } from "../pipelineSettings";

class FakeWebSocket {
  static OPEN = 1;
  static last: FakeWebSocket | null = null;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    FakeWebSocket.last = this;
  }
  send() {}
  close() {}
  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const dg = (transcript: string, is_final: boolean, speech_final = false) => ({
  is_final,
  speech_final,
  channel: { alternatives: [{ transcript }] },
});

describe("DeepgramNova3Engine word-by-word streaming", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("updates ONE line (stable id) as words stream in, then starts a new line after a pause", async () => {
    const segs: TranscriptSegment[] = [];
    const engine = new DeepgramNova3Engine();
    await engine.start(
      { ...DEFAULT_PIPELINE_SETTINGS, deepgramApiKey: "k" },
      { onTranscript: (s) => segs.push(s), onStatus: () => {}, onFailoverNeeded: () => {} }
    );
    const ws = FakeWebSocket.last!;
    ws.emit(dg("turn", false));
    ws.emit(dg("turn with me", false));
    ws.emit(dg("turn with me to john", true));
    ws.emit(dg("chapter three", false));
    ws.emit(dg("chapter three verse sixteen", true, true));
    ws.emit(dg("for god so", false));

    const firstId = segs[0].id;
    expect(segs.slice(0, 5).every((s) => s.id === firstId)).toBe(true);
    expect(segs.map((s) => s.text).slice(0, 5)).toEqual([
      "turn",
      "turn with me",
      "turn with me to john",
      "turn with me to john chapter three",
      "turn with me to john chapter three verse sixteen",
    ]);
    expect(segs[3].isFinal).toBe(false);
    expect(segs[4].isFinal).toBe(true);
    // next utterance gets a fresh id and does not repeat earlier words
    expect(segs[5].id).not.toBe(firstId);
    expect(segs[5].text).toBe("for god so");
  });

  it("Deepgram is the primary (default) transcription engine", () => {
    expect(DEFAULT_PIPELINE_SETTINGS.sttMode).toBe("online_deepgram");
  });

  it("failover chain: online with a Gemini key goes to Gemini, offline goes to Whisper", () => {
    expect(deepgramFailoverTarget({ ...DEFAULT_PIPELINE_SETTINGS, geminiApiKey: "g" })).toBe(
      "online_gemini"
    );
    expect(deepgramFailoverTarget({ ...DEFAULT_PIPELINE_SETTINGS })).toBe("offline_whisper");
    vi.stubGlobal("navigator", { onLine: false });
    expect(deepgramFailoverTarget({ ...DEFAULT_PIPELINE_SETTINGS, geminiApiKey: "g" })).toBe(
      "offline_whisper"
    );
  });

  it("retries Deepgram 5 times on connection errors, then fails over along the chain", async () => {
    vi.useFakeTimers();
    try {
      const statuses: string[] = [];
      const failovers: (string | undefined)[] = [];
      const engine = new DeepgramNova3Engine();
      await engine.start(
        { ...DEFAULT_PIPELINE_SETTINGS, deepgramApiKey: "k" },
        {
          onTranscript: () => {},
          onStatus: (m) => statuses.push(m),
          onFailoverNeeded: (_reason, target) => {
            failovers.push(target);
          },
        }
      );

      let ws = FakeWebSocket.last!;
      for (let attempt = 1; attempt <= DEEPGRAM_MAX_RECONNECT_ATTEMPTS; attempt++) {
        ws.onerror?.();
        vi.advanceTimersByTime(Math.min(15000, 1000 * Math.pow(2, attempt - 1)));
        ws = FakeWebSocket.last!;
      }
      // one failure past the retry budget hands off
      ws.onerror?.();

      expect(failovers).toEqual(["offline_whisper"]);
      expect(statuses.some((m) => m.includes("reconnecting (attempt 1/5)"))).toBe(true);
      engine.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a missing Deepgram key switches straight to the alternative (Gemini when keyed)", async () => {
    const failovers: (string | undefined)[] = [];
    const engine = new DeepgramNova3Engine();
    await engine.start(
      { ...DEFAULT_PIPELINE_SETTINGS, deepgramApiKey: "", geminiApiKey: "g" },
      {
        onTranscript: () => {},
        onStatus: () => {},
        onFailoverNeeded: (_reason, target) => {
          failovers.push(target);
        },
      }
    );
    expect(failovers).toEqual(["online_gemini"]);
    engine.stop();
  });
});
