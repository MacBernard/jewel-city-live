import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { DeepgramNova3Engine, TranscriptSegment } from "../transcriptionEngines";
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

  // WIP: expected Deepgram behaviour (one stable segment id per utterance, updated in place,
  // new id after speech_final). The engine still emits a fresh id per message and the live
  // transcript list appends per callback, so this spec is parked until both sides are done.
  it.skip("updates ONE line (stable id) as words stream in, then starts a new line after a pause", async () => {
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
});
