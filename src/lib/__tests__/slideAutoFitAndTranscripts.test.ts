import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bibleStore } from "../bibleStore";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "../bibleCatalog";
import { JEWEL_CITY_ROYAL_THEME } from "../storage";
import {
  attachVerseNumbers,
  autoFitAndSplitSlideText,
  clearSlideFitCache,
  fitTextToSlideBox,
  wrapParagraphBalanced,
} from "../slideAutoFit";
import {
  buildScriptureSlides,
  buildSongSlides,
  renderScheduleItemSlides,
} from "../slideRenderer";
import {
  buildSessionSummaryLine,
  buildTranscriptSessionRecord,
  exportTranscriptAsMarkdown,
  exportTranscriptAsSrt,
  exportTranscriptAsTxt,
  listTranscriptDays,
  loadTranscriptDay,
  persistTranscriptSession,
} from "../transcriptHistory";
import {
  DailyTranscriptFile,
  RawBibleBook,
  ScheduleItem,
  Song,
  ThemeAssignments,
} from "../../types/domain";

const DEFAULT_ASSIGNMENTS: ThemeAssignments = {
  scripture: JEWEL_CITY_ROYAL_THEME.id,
  song: JEWEL_CITY_ROYAL_THEME.id,
  slide: JEWEL_CITY_ROYAL_THEME.id,
  announcement: JEWEL_CITY_ROYAL_THEME.id,
};

async function loadRealKjvIntoStore(): Promise<void> {
  const fsMod = (await import(/* @vite-ignore */ "node:" + "fs")) as {
    readFileSync: (p: URL, enc: string) => string;
  };
  const fileUrl = new URL("../../../public/bibles/kjv.json", import.meta.url);
  const raw = JSON.parse(fsMod.readFileSync(fileUrl, "utf8")) as RawBibleBook[];
  const kjvMeta = JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === "KJV")!;
  bibleStore.registerTranslation({ ...kjvMeta, bundled: true, installed: true }, raw);
}

describe("Item 17 — Shared Auto-Fit, Balanced Wrapping & Slide Splitting", () => {
  beforeAll(async () => {
    await loadRealKjvIntoStore();
  });

  beforeEach(() => {
    clearSlideFitCache();
  });

  it("renders Esther 8:9 (longest KJV verse) with zero overflow/clipping at BOTH 1366x768 and 1920x1080", () => {
    const estherVerses = bibleStore.getVerseRange({
      book: "Esther",
      chapter: 8,
      verseStart: 9,
      verseEnd: 9,
      translation: "KJV",
    });
    expect(estherVerses).toHaveLength(1);
    const fullText = estherVerses[0].text;
    // Sanity check: Esther 8:9 is ~520 characters / ~90 words
    expect(fullText.length).toBeGreaterThan(450);

    const resolutions = [
      { width: 1366, height: 768 },
      { width: 1920, height: 1080 },
    ] as const;

    for (const resolution of resolutions) {
      const slides = buildScriptureSlides(
        {
          book: "Esther",
          chapter: 8,
          verseStart: 9,
          verseEnd: 9,
          translation: "KJV",
        },
        JEWEL_CITY_ROYAL_THEME,
        { autoFit: true, resolution }
      );

      expect(slides.length).toBeGreaterThanOrEqual(1);

      const minFont = JEWEL_CITY_ROYAL_THEME.scripture.minFontSizePx ?? 32;
      const maxFont =
        JEWEL_CITY_ROYAL_THEME.scripture.maxFontSizePx ??
        JEWEL_CITY_ROYAL_THEME.scripture.fontSizePx;

      for (const slide of slides) {
        expect(slide.autoFitApplied).toBe(true);
        expect(slide.fittedFontSizePx).toBeDefined();
        expect(slide.fittedFontSizePx!).toBeGreaterThanOrEqual(minFont);
        expect(slide.fittedFontSizePx!).toBeLessThanOrEqual(maxFont);
        // Reference footer stays on its own line on every slide
        expect(slide.footer).toContain("Esther 8:9");
        expect(slide.footer).toContain("(KJV)");

        // Re-verify directly against the exact layout box at this resolution
        const verify = fitTextToSlideBox({
          text: slide.body,
          kind: "scripture",
          theme: JEWEL_CITY_ROYAL_THEME,
          resolution,
          hasFooter: Boolean(slide.footer),
          hasHeading: Boolean(slide.heading),
        });
        expect(verify.fits).toBe(true);
        expect(verify.totalHeightPx).toBeLessThanOrEqual(verify.usableHeightPx + 1);
      }

      // Every single word of Esther 8:9 is preserved across the split slides (zero truncation)
      const combinedWords = slides
        .map((s) => s.body)
        .join(" ")
        .replace(/\u00A0/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const expectedWords = fullText.replace(/\s+/g, " ").trim();
      expect(combinedWords).toBe(expectedWords);
    }
  });

  it("splits a long song lyric block across slides at stanza/line boundaries instead of shrinking below minimum", () => {
    const longLyrics = [
      "Praise Him in the morning when the sun begins to rise",
      "Praise Him in the noonday underneath the open skies",
      "Praise Him in the evening when the shadows softly fall",
      "Praise Him for His mercy is the greatest gift of all",
      "",
      "Sing aloud His glory for His kingdom has no end",
      "Every generation shall proclaim Him Lord and Friend",
      "Lift your hands together in the sanctuary bright",
      "Holy is the Saviour who has turned our dark to light",
      "",
      "Let the nations gather with a song of joyful sound",
      "Every heart surrender where His living grace is found",
      "Forever and forever let the anthem echo high",
      "Worthy is the Lamb of God who reigns beyond the sky",
      "",
      "Blessing and honour and glory and power be unto our God",
      "From the rising of the sun unto the going down of the same",
      "His banner over us is love through every passing age",
      "All creation bows before the majesty of His great name",
      "",
      "Hallelujah to the King of kings who sits upon the throne",
      "By His blood He ransomed every tribe and every tongue",
      "We will sing His praises in the house of God today",
      "Jesus Christ our cornerstone forevermore the same",
    ].join("\n");

    const song: Song = {
      id: "song-long-test",
      title: "Anthem of Praise",
      author: "Jewel City Choir",
      copyright: "Public Domain",
      tags: ["worship"],
      sections: [{ id: "sec-1", label: "Verse 1", lines: longLyrics }],
      updatedAt: new Date().toISOString(),
    };

    const minSongFont = JEWEL_CITY_ROYAL_THEME.song.minFontSizePx ?? 36;
    const slides = buildSongSlides(song, JEWEL_CITY_ROYAL_THEME, {
      autoFit: true,
      resolution: { width: 1920, height: 1080 },
    });

    // Must split across multiple slides rather than squeezing below theme minimum
    expect(slides.length).toBeGreaterThan(1);
    for (const slide of slides) {
      expect(slide.fittedFontSizePx).toBeDefined();
      expect(slide.fittedFontSizePx!).toBeGreaterThanOrEqual(minSongFont);
      expect(slide.label).toContain("Verse 1");
      const verify = fitTextToSlideBox({
        text: slide.body,
        kind: "song",
        theme: JEWEL_CITY_ROYAL_THEME,
        resolution: { width: 1920, height: 1080 },
        hasFooter: Boolean(slide.footer),
        hasHeading: false,
      });
      expect(verify.fits).toBe(true);
    }

    // All 20 lyric lines preserved verbatim across slides
    const allLines = slides
      .flatMap((s) => s.body.split("\n"))
      .map((l) => l.trim())
      .filter(Boolean);
    expect(allLines.length).toBe(20);
    expect(allLines[0]).toContain("Praise Him in the morning");
    expect(allLines[allLines.length - 1]).toContain("forevermore the same");
  });

  it("balances wrapped lines to avoid single-word orphan last lines and attaches verse numbers with NBSP", () => {
    const attached = attachVerseNumbers("16 For God so loved the world. 17 For God sent not his Son.");
    expect(attached).toContain("16\u00A0For");
    expect(attached).toContain("17\u00A0For");

    const paragraph =
      "The Lord is my shepherd I shall not want He maketh me to lie down in green pastures";
    const lines = wrapParagraphBalanced(paragraph, 620, 42, "Georgia, serif", 600);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const lastLineWords = lines[lines.length - 1].trim().split(/\s+/);
    // Orphan avoidance: last line should not dangle a single short word when avoidable
    expect(lastLineWords.length).toBeGreaterThanOrEqual(2);
  });

  it("respects per-item Auto-fit operator control and manual fontSizePx override, and caches fits", () => {
    const baseItem: ScheduleItem = {
      id: "item-autofit-test",
      kind: "scripture",
      title: "Esther 8:9 (KJV)",
      scriptureRef: {
        book: "Esther",
        chapter: 8,
        verseStart: 9,
        verseEnd: 9,
        translation: "KJV",
      },
    };

    // 1. Default (autoFit ON): computes fitted font size and splits
    const autoSlides = renderScheduleItemSlides(
      baseItem,
      [],
      [],
      [JEWEL_CITY_ROYAL_THEME],
      DEFAULT_ASSIGNMENTS,
      null,
      { width: 1920, height: 1080 }
    );
    expect(autoSlides[0].autoFitApplied).toBe(true);

    // 2. Manual fontSizePx override disables auto-fit for this item only
    const manualSlides = renderScheduleItemSlides(
      { ...baseItem, styleOverride: { fontSizePx: 44 } },
      [],
      [],
      [JEWEL_CITY_ROYAL_THEME],
      DEFAULT_ASSIGNMENTS,
      null,
      { width: 1920, height: 1080 }
    );
    expect(manualSlides).toHaveLength(1);
    expect(manualSlides[0].autoFitApplied).toBe(false);
    expect(manualSlides[0].theme.scripture.fontSizePx).toBe(44);

    // 3. Explicit autoFit: false uses theme default without shrinking or splitting
    const offSlides = renderScheduleItemSlides(
      { ...baseItem, autoFit: false },
      [],
      [],
      [JEWEL_CITY_ROYAL_THEME],
      DEFAULT_ASSIGNMENTS,
      null,
      { width: 1920, height: 1080 }
    );
    expect(offSlides).toHaveLength(1);
    expect(offSlides[0].autoFitApplied).toBe(false);
    expect(offSlides[0].theme.scripture.fontSizePx).toBe(
      JEWEL_CITY_ROYAL_THEME.scripture.fontSizePx
    );

    // 4. Fit cache returns identical cached reference for repeated (content, resolution, theme)
    const call1 = autoFitAndSplitSlideText({
      text: "For God so loved the world, that he gave his only begotten Son.",
      kind: "scripture",
      theme: JEWEL_CITY_ROYAL_THEME,
      hasHeading: true,
      hasFooter: true,
      resolution: { width: 1920, height: 1080 },
    });
    const call2 = autoFitAndSplitSlideText({
      text: "For God so loved the world, that he gave his only begotten Son.",
      kind: "scripture",
      theme: JEWEL_CITY_ROYAL_THEME,
      hasHeading: true,
      hasFooter: true,
      resolution: { width: 1920, height: 1080 },
    });
    expect(call2).toBe(call1);
  });

  it("marks imported presentation slides with isPresentationSlide so they letterbox on the theme background", () => {
    const presItem: ScheduleItem = {
      id: "item-pres-1",
      kind: "slide",
      title: "Sunday Announcements Deck",
      subtitle: "Presentation (1 slides)",
      customSlides: [
        {
          id: "pres-slide-1",
          heading: "",
          body: "",
          mediaSrc: "https://example.invalid/slide1.png",
          mediaKind: "image",
        },
      ],
    };
    const slides = renderScheduleItemSlides(
      presItem,
      [],
      [],
      [JEWEL_CITY_ROYAL_THEME],
      DEFAULT_ASSIGNMENTS
    );
    expect(slides).toHaveLength(1);
    expect(slides[0].isPresentationSlide).toBe(true);
  });
});

describe("Item 15 — Daily Transcript History Persistence & .txt / .md / .srt Exports", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      },
      configurable: true,
    });
  });

  it("persists multiple Listen sessions on the same day by appending (never overwriting)", async () => {
    const baseMs = Date.parse("2026-12-07T08:30:00.000Z");

    const session1 = buildTranscriptSessionRecord({
      id: "sess-morning-1",
      startedAtMs: baseMs,
      endedAtMs: baseMs + 125_000,
      engine: "Whisper base.en",
      segments: [
        {
          id: "seg-1",
          text: "Open your Bibles to Psalm twenty three.",
          timestampMs: baseMs + 2_000,
          offsetMs: 2_000,
          engine: "Whisper base.en",
        },
        {
          id: "seg-2",
          text: "The Lord is my shepherd I shall not want.",
          timestampMs: baseMs + 8_500,
          offsetMs: 8_500,
          engine: "Whisper base.en",
        },
      ],
    });

    const session2 = buildTranscriptSessionRecord({
      id: "sess-second-service",
      startedAtMs: baseMs + 7_200_000,
      endedAtMs: baseMs + 7_260_000,
      engine: "Deepgram Nova-3",
      segments: [
        {
          id: "seg-3",
          text: "Wherefore the law was our schoolmaster to bring us unto Christ.",
          timestampMs: baseMs + 7_205_000,
          offsetMs: 5_000,
          engine: "Deepgram Nova-3",
        },
      ],
    });

    await persistTranscriptSession(session1);
    await persistTranscriptSession(session2);

    const days = await listTranscriptDays();
    expect(days).toHaveLength(1);
    expect(days[0].sessionCount).toBe(2);
    expect(days[0].totalWords).toBe(session1.wordCount + session2.wordCount);

    const dayFile = await loadTranscriptDay(session1.date);
    expect(dayFile).not.toBeNull();
    expect(dayFile!.sessions).toHaveLength(2);
    expect(dayFile!.sessions[0].id).toBe("sess-morning-1");
    expect(dayFile!.sessions[1].id).toBe("sess-second-service");
    expect(dayFile!.sessions[0].summaryLine).toContain("Whisper base.en");
    expect(dayFile!.sessions[0].summaryLine).toContain("16 words");
  });

  it("exports valid .txt, .md, and timestamped .srt formats with session summary headers", () => {
    const baseMs = Date.parse("2026-12-07T09:00:00.000Z");
    const session = buildTranscriptSessionRecord({
      id: "sess-export",
      startedAtMs: baseMs,
      endedAtMs: baseMs + 65_000,
      engine: "Whisper base.en",
      segments: [
        {
          id: "s1",
          text: "In the beginning God created the heaven and the earth.",
          timestampMs: baseMs + 1_200,
          offsetMs: 1_200,
          engine: "Whisper base.en",
        },
        {
          id: "s2",
          text: "And the earth was without form and void.",
          timestampMs: baseMs + 7_500,
          offsetMs: 7_500,
          engine: "Whisper base.en",
        },
      ],
    });

    const daily: DailyTranscriptFile = {
      date: session.date,
      updatedAt: session.endedAt,
      sessions: [session],
    };

    const summary = buildSessionSummaryLine(session);
    expect(summary).toContain("Whisper base.en");
    expect(summary).toContain("1m 05s");
    expect(summary).toContain("18 words");

    const txt = exportTranscriptAsTxt(daily, session.id);
    expect(txt).toContain(summary);
    expect(txt).toContain("In the beginning God created");

    const md = exportTranscriptAsMarkdown(daily, session.id);
    expect(md).toContain("# Jewel City Church — Service Transcript");
    expect(md).toContain(summary);
    expect(md).toContain("In the beginning God created");

    const srt = exportTranscriptAsSrt(session);
    expect(srt).toMatch(
      /^1\n00:00:01,200 --> 00:00:0[4-7],\d{3}\nIn the beginning God created the heaven and the earth\./
    );
    expect(srt).toContain("2\n00:00:07,500 --> ");
    expect(srt).toContain("And the earth was without form and void.");
  });
});
