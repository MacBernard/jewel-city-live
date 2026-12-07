import { beforeAll, describe, expect, it, vi } from "vitest";
import { bibleStore } from "../../bibleStore";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "../../bibleCatalog";
import { RawBibleBook } from "../../../types/domain";
import {
  detectScripturePassB2,
  passB2SemanticIndex,
} from "../passB2Semantic";
import { DEFAULT_PIPELINE_SETTINGS } from "../pipelineSettings";
import { DetectionResultWithLatency, PipelineRunner } from "../pipelineRunner";

async function loadRealBundledBible(filename: string): Promise<RawBibleBook[]> {
  const fsMod = (await import(/* @vite-ignore */ "node:" + "fs")) as {
    readFileSync: (p: URL, enc: string) => string;
  };
  const fileUrl = new URL(`../../../../public/bibles/${filename}`, import.meta.url);
  return JSON.parse(fsMod.readFileSync(fileUrl, "utf8")) as RawBibleBook[];
}

describe("Pass B2 Offline Semantic & Paraphrase Detection (Full 4-Bible Vector Index)", () => {
  beforeAll(async () => {
    const packs: Array<[string, string]> = [
      ["KJV", "kjv.json"],
      ["ASV", "asv.json"],
      ["BBE", "bbe.json"],
      ["WEB", "web.json"],
    ];

    for (const [code, file] of packs) {
      const meta = JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === code)!;
      const books = await loadRealBundledBible(file);
      bibleStore.registerTranslation({ ...meta, bundled: true, installed: true }, books);
    }

    passB2SemanticIndex.buildIndexSync(undefined, true);
  }, 30_000);

  it("indexes all 4 bundled Bibles (120,000+ verses) into the local vector index", () => {
    const stats = passB2SemanticIndex.getStats();
    expect(stats.status).toBe("ready");
    expect(stats.indexedTranslations).toEqual(expect.arrayContaining(["KJV", "ASV", "BBE", "WEB"]));
    expect(stats.totalVersesIndexed).toBeGreaterThan(120_000);
    expect(stats.uniqueConcepts).toBeGreaterThan(5_000);
  });

  it("detects direct uncited quotes offline in sub-second latency across 120,000+ verses", async () => {
    const cases: Array<{ quote: string; expectedBook: string; expectedChapter: number; expectedVerse: number }> = [
      {
        quote: "The Lord is my shepherd I shall not want",
        expectedBook: "Psalms",
        expectedChapter: 23,
        expectedVerse: 1,
      },
      {
        quote: "For God so loved the world that he gave his only begotten son that whosoever believeth in him should not perish",
        expectedBook: "John",
        expectedChapter: 3,
        expectedVerse: 16,
      },
      {
        quote: "I can do all things through Christ which strengtheneth me",
        expectedBook: "Philippians",
        expectedChapter: 4,
        expectedVerse: 13,
      },
      {
        quote: "In the beginning God created the heaven and the earth",
        expectedBook: "Genesis",
        expectedChapter: 1,
        expectedVerse: 1,
      },
      {
        quote: "Now faith is the substance of things hoped for the evidence of things not seen",
        expectedBook: "Hebrews",
        expectedChapter: 11,
        expectedVerse: 1,
      },
      {
        quote: "Trust in the Lord with all thine heart and lean not unto thine own understanding",
        expectedBook: "Proverbs",
        expectedChapter: 3,
        expectedVerse: 5,
      },
      {
        quote: "No weapon that is formed against thee shall prosper",
        expectedBook: "Isaiah",
        expectedChapter: 54,
        expectedVerse: 17,
      },
      {
        quote: "For God hath not given us the spirit of fear but of power and of love and of a sound mind",
        expectedBook: "2 Timothy",
        expectedChapter: 1,
        expectedVerse: 7,
      },
    ];

    for (const c of cases) {
      const t0 = performance.now();
      const hit = await detectScripturePassB2({
        transcriptWindow: c.quote,
        confidenceThreshold: 0.76,
      });
      const elapsed = performance.now() - t0;

      expect(hit, `Expected match for: ${c.quote}`).not.toBeNull();
      expect(hit!.pass).toBe("pass_b2_semantic");
      expect(hit!.book).toBe(c.expectedBook);
      expect(hit!.chapter).toBe(c.expectedChapter);
      expect(hit!.verseStart).toBe(c.expectedVerse);
      expect(hit!.confidence).toBeGreaterThanOrEqual(0.76);
      expect(elapsed).toBeLessThan(500); // Well under the 3s live budget
    }
  });

  it("detects paraphrased & modernized sermon quotes offline without a Gemini key", async () => {
    const paraphrases: Array<{
      spoken: string;
      expectedBook: string;
      expectedChapter: number;
      expectedVerse: number;
    }> = [
      {
        spoken: "God loves the world so much he gave his only begotten son so whoever believes will not perish but have eternal life",
        expectedBook: "John",
        expectedChapter: 3,
        expectedVerse: 16,
      },
      {
        spoken: "All things work together for good to them that love God who are called according to his purpose",
        expectedBook: "Romans",
        expectedChapter: 8,
        expectedVerse: 28,
      },
      {
        spoken: "Be anxious for nothing but in everything by prayer and thanksgiving let your requests be made known to God",
        expectedBook: "Philippians",
        expectedChapter: 4,
        expectedVerse: 6,
      },
      {
        spoken: "Seek first the kingdom of God and his righteousness and all these things shall be added unto you",
        expectedBook: "Matthew",
        expectedChapter: 6,
        expectedVerse: 33,
      },
      {
        spoken: "Where two or three are gathered together in my name there am I in the midst of them",
        expectedBook: "Matthew",
        expectedChapter: 18,
        expectedVerse: 20,
      },
      {
        spoken: "If my people which are called by my name shall humble themselves and pray and turn from their wicked ways",
        expectedBook: "2 Chronicles",
        expectedChapter: 7,
        expectedVerse: 14,
      },
      {
        spoken: "I know the plans I have for you thoughts of peace and not of harm to give you a future and a hope",
        expectedBook: "Jeremiah",
        expectedChapter: 29,
        expectedVerse: 11,
      },
      {
        spoken: "He was wounded for our transgressions bruised for our iniquities and with his stripes we are healed",
        expectedBook: "Isaiah",
        expectedChapter: 53,
        expectedVerse: 5,
      },
    ];

    for (const p of paraphrases) {
      const hit = await detectScripturePassB2({
        transcriptWindow: p.spoken,
        confidenceThreshold: 0.76,
      });
      expect(hit, `Expected paraphrase match for: ${p.spoken}`).not.toBeNull();
      expect(hit!.book).toBe(p.expectedBook);
      expect(hit!.chapter).toBe(p.expectedChapter);
      expect(hit!.verseStart).toBe(p.expectedVerse);
    }
  });

  it("merges adjacent verses when the preacher quotes two consecutive verses", async () => {
    const hit = await detectScripturePassB2({
      transcriptWindow:
        "The Lord is my shepherd I shall not want he maketh me to lie down in green pastures he leadeth me beside the still waters",
      confidenceThreshold: 0.76,
    });
    expect(hit).not.toBeNull();
    expect(hit!.book).toBe("Psalms");
    expect(hit!.chapter).toBe(23);
    expect(hit!.verseStart).toBe(1);
    expect(hit!.verseEnd).toBe(2);
    expect(hit!.referenceLabel).toBe("Psalms 23:1-2");
  });

  it("upholds strict silence discipline on ordinary preaching, prayers, and announcements", async () => {
    const ordinarySpeech = [
      "Welcome to Jewel City Church Gombe this Sunday morning please turn to your neighbor and smile",
      "Please remember Wednesday Revelation Hour starts at five pm right here in the main auditorium",
      "Father we thank you for bringing every family safely into the service today",
      "Let us put our hands together for the choir and media team for doing such a wonderful job",
      "God is doing amazing things in Gombe State and we are so grateful for this season",
      "Before we close please pick up your children from the junior church hall downstairs",
    ];

    for (const line of ordinarySpeech) {
      const hit = await detectScripturePassB2({
        transcriptWindow: line,
        confidenceThreshold: 0.76,
      });
      expect(hit, `False positive on ordinary speech: "${line}" -> ${hit?.referenceLabel} (${hit?.confidence})`).toBeNull();
    }
  });

  it("runs completely offline inside PipelineRunner when the router is unplugged and never calls Gemini", async () => {
    const emitted: DetectionResultWithLatency[] = [];
    const geminiSpy = vi.fn(async () => null);

    const runner = new PipelineRunner(
      {
        ...DEFAULT_PIPELINE_SETTINGS,
        passB2Enabled: true,
        passBEnabled: true,
        geminiApiKey: "", // no Gemini key
      },
      {
        onTelemetry: () => {},
        onTranscript: () => {},
        onDetection: (r) => emitted.push(r),
        onStatus: () => {},
      },
      {
        passBDetector: geminiSpy,
        isOnline: () => false, // dead router!
      }
    );

    await runner.evaluateTranscript({
      id: "offline-uncited-1",
      text: "Remember that I can do all things through Christ which strengtheneth me",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Whisper",
    });

    expect(emitted.length).toBe(1);
    expect(emitted[0].detection.pass).toBe("pass_b2_semantic");
    expect(emitted[0].detection.referenceLabel).toBe("Philippians 4:13");
    expect(geminiSpy).not.toHaveBeenCalled();
  });

  it("incrementally indexes newly downloaded translations (e.g. Hausa) and matches them offline", async () => {
    const hauMeta = JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === "HAU")!;
    bibleStore.registerTranslation(
      { ...hauMeta, bundled: false, installed: true, availabilityStatus: "downloaded" },
      [
        {
          abbrev: "jhn",
          name: "John",
          chapters: [
            ["A farko akwai Kalma."],
            ["A rana ta uku aka yi bikin aure."],
            [
              ...Array(15).fill("..."),
              "Gama Allah ya yi kaunar duniya har ya ba da makadaicin Dansa domin duk wanda ya gaskata da shi kada ya lalace amma ya sami rai na har abada",
            ],
          ],
        },
      ]
    );

    passB2SemanticIndex.buildIndexSync();
    expect(passB2SemanticIndex.getStats().indexedTranslations).toContain("HAU");

    const hit = await detectScripturePassB2({
      transcriptWindow:
        "Gama Allah ya yi kaunar duniya har ya ba da makadaicin Dansa domin duk wanda ya gaskata kada ya lalace",
      confidenceThreshold: 0.76,
    });
    expect(hit).not.toBeNull();
    expect(hit!.book).toBe("John");
    expect(hit!.chapter).toBe(3);
    expect(hit!.verseStart).toBe(16);
    expect(hit!.matchedTranslation).toBe("HAU");
  });

  it("Bug 14 regression: detects short & rare-word queries ('hill of the lord' -> Psalm 24:3, 'schoolmaster' -> Galatians 3:24)", async () => {
    const hillHit = await detectScripturePassB2({
      transcriptWindow: "hill of the lord",
      confidenceThreshold: 0.76,
    });
    expect(hillHit, "Expected 'hill of the lord' to detect Psalms 24:3").not.toBeNull();
    expect(hillHit!.book).toBe("Psalms");
    expect(hillHit!.chapter).toBe(24);
    expect(hillHit!.verseStart).toBe(3);

    const schoolmasterHit = await detectScripturePassB2({
      transcriptWindow: "schoolmaster",
      confidenceThreshold: 0.76,
    });
    expect(schoolmasterHit, "Expected 'schoolmaster' to detect Galatians 3:24").not.toBeNull();
    expect(schoolmasterHit!.book).toBe("Galatians");
    expect(schoolmasterHit!.chapter).toBe(3);
    expect(schoolmasterHit!.verseStart).toBe(24);
  });

  it("Bug 14 regression: keeps common-concept-only negatives silent ('the people', 'good morning church') and logs top-3 near misses when sub-threshold", async () => {
    for (const neg of ["the people", "good morning church"]) {
      const hit = await detectScripturePassB2({
        transcriptWindow: neg,
        confidenceThreshold: 0.76,
      });
      expect(hit, `Expected silence on "${neg}"`).toBeNull();
    }

    // Sub-threshold paraphrase logs top-3 near-miss candidates with component scores to console
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const subHit = await detectScripturePassB2({
      transcriptWindow: "shepherd green pastures waters",
      confidenceThreshold: 0.995, // force near-miss logging
    });
    expect(subHit).toBeNull();
    const nearMisses = passB2SemanticIndex.getLastNearMisses();
    expect(nearMisses.length).toBeGreaterThan(0);
    expect(nearMisses.length).toBeLessThanOrEqual(3);
    expect(infoSpy).toHaveBeenCalled();
    infoSpy.mockRestore();
  });

  it("Order-of-appearance concept upgrade: detects paraphrased Psalm 23 with different wording ('pastor', 'lack', 'rest', 'meadows', 'calm streams') in same order", async () => {
    const v1Paraphrase = await detectScripturePassB2({
      transcriptWindow: "the lord is my pastor I will not lack anything",
      confidenceThreshold: 0.76,
    });
    expect(v1Paraphrase, "Expected paraphrased Psalm 23:1 with 'pastor'/'lack'").not.toBeNull();
    expect(v1Paraphrase!.book).toBe("Psalms");
    expect(v1Paraphrase!.chapter).toBe(23);
    expect(v1Paraphrase!.verseStart).toBe(1);

    const v2Paraphrase = await detectScripturePassB2({
      transcriptWindow: "he makes me rest in green meadows and guides me beside calm streams",
      confidenceThreshold: 0.76,
    });
    expect(v2Paraphrase, "Expected paraphrased Psalm 23:2 with 'rest'/'meadows'/'calm streams'").not.toBeNull();
    expect(v2Paraphrase!.book).toBe("Psalms");
    expect(v2Paraphrase!.chapter).toBe(23);
    expect(v2Paraphrase!.verseStart).toBe(2);
  });

  it("Book-boosted concept-normalized Scripture search: boosts selected book first, never hides rare cross-book hits like 'schoolmaster'", () => {
    // 1. With Galatians selected, 'schoolmaster' returns Galatians 3:24 first (boosted)
    const galHits = passB2SemanticIndex.searchVersesConceptBoosted("schoolmaster", {
      preferredBook: "Galatians",
      translationCode: "KJV",
    });
    expect(galHits.length).toBeGreaterThan(0);
    expect(galHits[0].book).toBe("Galatians");
    expect(galHits[0].chapter).toBe(3);
    expect(galHits[0].verse).toBe(24);
    expect(galHits[0].inPreferredBook).toBe(true);

    // 2. With a DIFFERENT book selected (John), 'schoolmaster' STILL returns Galatians 3:24 (boost, not filter!)
    const johnScopedHits = passB2SemanticIndex.searchVersesConceptBoosted("schoolmaster", {
      preferredBook: "John",
      translationCode: "KJV",
    });
    expect(
      johnScopedHits.some((h) => h.book === "Galatians" && h.chapter === 3 && h.verse === 24),
      "Expected Galatians 3:24 to still appear when John is selected"
    ).toBe(true);

    // 3. Concept-normalized synonym ('pastor' -> 'shepherd') boosts Psalms 23:1 when Psalms is selected,
    // and boosts John 10 when John is selected!
    const psalmPastor = passB2SemanticIndex.searchVersesConceptBoosted("pastor", {
      preferredBook: "Psalms",
      translationCode: "KJV",
    });
    expect(psalmPastor.length).toBeGreaterThan(0);
    expect(psalmPastor[0].book).toBe("Psalms");
    expect(psalmPastor[0].inPreferredBook).toBe(true);
    expect(psalmPastor.some((h) => h.book === "Psalms" && h.chapter === 23 && h.verse === 1)).toBe(true);

    const johnShepherd = passB2SemanticIndex.searchVersesConceptBoosted("shepherd", {
      preferredBook: "John",
      translationCode: "KJV",
    });
    expect(johnShepherd[0].book).toBe("John");
    expect(johnShepherd[0].inPreferredBook).toBe(true);
    expect(johnShepherd.some((h) => h.book === "Psalms" && !h.inPreferredBook)).toBe(true);
  });

  it("Simulator regression: 'schoolmaster' alone detects Galatians 3:24, and consecutive tests never contaminate each other", async () => {
    const emitted: DetectionResultWithLatency[] = [];
    const windowUpdates: string[] = [];

    const runner = new PipelineRunner(
      {
        ...DEFAULT_PIPELINE_SETTINGS,
        passB2Enabled: true,
        passBEnabled: false,
      },
      {
        onTelemetry: () => {},
        onTranscript: () => {},
        onDetection: (r) => emitted.push(r),
        onStatus: () => {},
        onWindowChange: (w) => windowUpdates.push(w),
      },
      { isOnline: () => false }
    );

    // 1. Single ultra-rare word 'schoolmaster' alone in Simulator bypasses the live 4-word gate -> Galatians 3:24
    const sim1 = await runner.evaluateTranscript({
      id: "sim-1",
      text: "schoolmaster",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Simulator",
    });
    expect(sim1, "Simulator 'schoolmaster' alone must detect Galatians 3:24").not.toBeNull();
    expect(sim1!.detection.book).toBe("Galatians");
    expect(sim1!.detection.chapter).toBe(3);
    expect(sim1!.detection.verseStart).toBe(24);
    expect(runner.getEvaluationWindowText()).toBe("schoolmaster");

    // 2. Consecutive different test phrase evaluates cleanly in isolation (no 'schoolmaster' contamination)
    const sim2 = await runner.evaluateTranscript({
      id: "sim-2",
      text: "The Lord is my shepherd I shall not want",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Simulator",
    });
    expect(sim2).not.toBeNull();
    expect(sim2!.detection.book).toBe("Psalms");
    expect(sim2!.detection.chapter).toBe(23);
    expect(sim2!.detection.verseStart).toBe(1);
    expect(runner.getEvaluationWindowText()).toBe("The Lord is my shepherd I shall not want");

    // 3. Immediately testing an ordinary negative after a real scripture must stay silent (no Psalm 23 carryover!)
    const sim3 = await runner.evaluateTranscript({
      id: "sim-3",
      text: "good morning church",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Simulator",
    });
    expect(sim3).toBeNull();
    expect(runner.getEvaluationWindowText()).toBe("good morning church");

    // 4. Clear button empties the evaluation window cleanly
    runner.clearEvaluationWindow();
    expect(runner.getEvaluationWindowText()).toBe("");
    expect(windowUpdates[windowUpdates.length - 1]).toBe("");

    // 5. Live rolling window (non-simulator) still enforces the 4-word minimum gate
    const liveShort = await runner.evaluateTranscript({
      id: "live-1",
      text: "schoolmaster",
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Whisper",
    });
    expect(liveShort).toBeNull();
    expect(emitted.length).toBe(2);
  });
});
