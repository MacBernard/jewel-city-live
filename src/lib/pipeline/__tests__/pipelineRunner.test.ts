import { describe, expect, it, vi } from "vitest";
import {
  analyzeAudioFrame,
  downsampleFloat32ToInt16,
  encodePcm16ToWav,
} from "../audioCapture";
import { detectScripturePassBGemini } from "../passBGemini";
import { DEFAULT_PIPELINE_SETTINGS } from "../pipelineSettings";
import { DetectionResultWithLatency, PipelineRunner } from "../pipelineRunner";
import { bibleStore } from "../../bibleStore";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "../../bibleCatalog";

describe("Phase 2 Audio Capture DSP & WAV Encoding", () => {
  it("classifies below_gate, good, and clipping audio signal health accurately", () => {
    const silence = new Float32Array(1024).fill(0.001);
    expect(analyzeAudioFrame(silence).status).toBe("below_gate");
    expect(analyzeAudioFrame(silence).speechActive).toBe(false);

    const healthy = new Float32Array(1024).fill(0.15);
    expect(analyzeAudioFrame(healthy).status).toBe("good");
    expect(analyzeAudioFrame(healthy).speechActive).toBe(true);

    const hot = new Float32Array(1024).fill(0.98);
    expect(analyzeAudioFrame(hot).status).toBe("clipping");
  });

  it("downsamples 48kHz audio to 16kHz Int16 PCM and builds a valid RIFF WAV header", () => {
    const src48k = new Float32Array(4800).fill(0.25);
    const pcm16k = downsampleFloat32ToInt16(src48k, 48000, 16000, 1.0);
    expect(pcm16k.length).toBe(1600);

    const wav = encodePcm16ToWav(pcm16k, 16000);
    const view = new DataView(wav);
    const riff = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3)
    );
    const wave = String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11)
    );
    expect(riff).toBe("RIFF");
    expect(wave).toBe("WAVE");
    expect(wav.byteLength).toBe(44 + pcm16k.length * 2);
  });
});

describe("Phase 2 Pass B Gemini Uncited Detector", () => {
  const mockGeminiFetch = (payload: object) =>
    vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    ) as unknown as typeof fetch;

  it("detects uncited scripture above confidence threshold and enforces silence below it", async () => {
    const highConf = await detectScripturePassBGemini({
      apiKey: "test-key",
      transcriptWindow: "The Lord is my shepherd and I shall not want, he makes me lie down in green pastures",
      configuredTranslations: ["KJV", "NIV", "AMP", "HAU"],
      confidenceThreshold: 0.78,
      fetchImpl: mockGeminiFetch({
        found: true,
        book: "Psalms",
        chapter: 23,
        verseStart: 1,
        verseEnd: 2,
        matchedTranslation: "KJV",
        confidence: 0.94,
      }),
    });
    expect(highConf).not.toBeNull();
    expect(highConf?.referenceLabel).toBe("Psalms 23:1-2");
    expect(highConf?.pass).toBe("pass_b_gemini");

    // Silence discipline: below 0.78 threshold must stay completely silent
    const lowConf = await detectScripturePassBGemini({
      apiKey: "test-key",
      transcriptWindow: "God is really good to his people every single day in Gombe",
      configuredTranslations: ["KJV"],
      confidenceThreshold: 0.78,
      fetchImpl: mockGeminiFetch({
        found: true,
        book: "Psalms",
        chapter: 100,
        verseStart: 5,
        verseEnd: 5,
        matchedTranslation: "KJV",
        confidence: 0.61,
      }),
    });
    expect(lowConf).toBeNull();
  });

  it("rejects hallucinated chapters that do not exist in the local Bible store", async () => {
    bibleStore.registerTranslation(
      JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === "KJV")!,
      [
        {
          abbrev: "jhn",
          name: "John",
          chapters: [["In the beginning was the Word."]],
        },
      ]
    );

    const hallucinated = await detectScripturePassBGemini({
      apiKey: "test-key",
      transcriptWindow: "Let us read that verse from the gospel of John tonight in church",
      configuredTranslations: ["KJV"],
      confidenceThreshold: 0.78,
      fetchImpl: mockGeminiFetch({
        found: true,
        book: "John",
        chapter: 99,
        verseStart: 1,
        verseEnd: 1,
        confidence: 0.95,
      }),
    });
    expect(hallucinated).toBeNull();
  });
});

describe("Phase 2 PipelineRunner Orchestration", () => {
  it("runs Pass A offline, deduplicates repeats, and triggers Pass B only when online", async () => {
    const emitted: DetectionResultWithLatency[] = [];
    const passBMock = vi.fn(async () => ({
      id: "det-b",
      book: "Philippians",
      chapter: 4,
      verseStart: 13,
      verseEnd: 13,
      referenceLabel: "Philippians 4:13",
      pass: "pass_b_gemini" as const,
      confidence: 0.91,
      transcriptSnippet: "I can do all things through Christ who strengthens me",
      detectedAt: new Date().toISOString(),
    }));

    let online = false;
    const runner = new PipelineRunner(
      { ...DEFAULT_PIPELINE_SETTINGS, geminiApiKey: "test-key", passBEnabled: true },
      {
        onTelemetry: () => {},
        onTranscript: () => {},
        onDetection: (r) => emitted.push(r),
        onStatus: () => {},
      },
      {
        passBDetector: passBMock,
        isOnline: () => online,
      }
    );

    // 1. Offline Pass A works immediately
    await runner.evaluateTranscript({
      id: "s1",
      text: "Turn to Romans chapter eight verse twenty-eight",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Whisper",
    });
    expect(emitted.length).toBe(1);
    expect(emitted[0].detection.referenceLabel).toBe("Romans 8:28");

    // 2. Duplicate within 15s cooldown is suppressed
    await runner.evaluateTranscript({
      id: "s2",
      text: "Yes, Romans 8:28 says all things work together",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Whisper",
    });
    expect(emitted.length).toBe(1);

    // 3. Uncited quote while offline skips Pass B gracefully (never crashes)
    await runner.evaluateTranscript({
      id: "s3",
      text: "Because I can do all things through Christ who strengthens me",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Whisper",
    });
    expect(passBMock).not.toHaveBeenCalled();

    // 4. Online uncited quote triggers Pass B cleanly
    online = true;
    await runner.evaluateTranscript({
      id: "s4",
      text: "Remember I can do all things through Christ who strengthens me",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Whisper",
    });
    expect(passBMock).toHaveBeenCalledTimes(1);
    expect(emitted.length).toBe(2);
    expect(emitted[1].detection.referenceLabel).toBe("Philippians 4:13");
  });
});
