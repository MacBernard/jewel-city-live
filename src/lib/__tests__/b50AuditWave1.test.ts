import { describe, expect, it } from "vitest";
import { countdownReadout } from "../countdown";
import { computeArrowVerseSelection } from "../verseNav";
import { eventToShortcutCombo, matchesShortcut, normalizeKeyName } from "../shortcuts";
import { attachVerseNumbers, autoFitAndSplitSlideText, clearAutoFitCache, fitTextToSlideBox, measureTextWidthPx, wrapParagraphBalanced } from "../slideAutoFit";
import { applyStyleOverridesToTheme, buildSongSlides, renderScheduleItemSlides } from "../slideRenderer";
import { JEWEL_CITY_ROYAL_THEME } from "../storage";

const THEME = { ...JEWEL_CITY_ROYAL_THEME };

describe("B50 audit wave 1 — countdown", () => {
  it("formats future, expired and multi-hour readouts", () => {
    expect(countdownReadout(120000, 60000).text).toBe("01:00");
    expect(countdownReadout(60000, 120000)).toMatchObject({ text: "-01:00", expired: true, remainingSec: -60 });
    expect(countdownReadout(60000, 60000)).toMatchObject({ text: "00:00", expired: false });
    expect(countdownReadout(3600000 + 59000, 0).text).toBe("1:00:59");
  });
});

describe("B50 audit wave 1 — verse nav", () => {
  it("collapses without shift and stretches with a fixed anchor", () => {
    expect(computeArrowVerseSelection("down", false, null, 3, 10)).toEqual({ cursor: 4, verseStart: 4, verseEnd: 4 });
    expect(computeArrowVerseSelection("down", true, 2, 3, 10)).toEqual({ cursor: 4, verseStart: 2, verseEnd: 4 });
    expect(computeArrowVerseSelection("up", true, 5, 5, 10)).toEqual({ cursor: 4, verseStart: 4, verseEnd: 5 });
    expect(computeArrowVerseSelection("down", false, null, 10, 10)).toEqual({ cursor: 10, verseStart: 10, verseEnd: 10 });
    expect(computeArrowVerseSelection("up", false, null, 1, 10)).toEqual({ cursor: 1, verseStart: 1, verseEnd: 1 });
  });
  it("clamps an out-of-range cursor into bounds", () => {
    expect(computeArrowVerseSelection("down", false, null, 99, 10).cursor).toBe(10);
    expect(computeArrowVerseSelection("up", false, null, -3, 10).cursor).toBe(1);
  });
});

describe("B50 audit wave 1 — shortcuts", () => {
  it("normalizes modifier combos canonically", () => {
    expect(eventToShortcutCombo({ key: "k", ctrlKey: true })).toBe("Ctrl+K");
    expect(eventToShortcutCombo({ key: "t", shiftKey: true })).toBe("Shift+T");
    expect(eventToShortcutCombo({ key: " ", ctrlKey: true })).toBe("Ctrl+Space");
    expect(eventToShortcutCombo({ key: "Shift" })).toBeNull();
    expect(eventToShortcutCombo({ key: "F1" })).toBe("F1");
    expect(eventToShortcutCombo({ key: "ArrowLeft" })).toBe("ArrowLeft");
    expect(eventToShortcutCombo({ key: "a", altKey: true, ctrlKey: true, shiftKey: true })).toBe("Ctrl+Alt+Shift+A");
  });
  it("matches case-insensitively and trims", () => {
    const ev = { key: "k", ctrlKey: true };
    expect(matchesShortcut(ev, "ctrl+k")).toBe(true);
    expect(matchesShortcut(ev, " ctrl+K ")).toBe(true);
    expect(matchesShortcut(ev, "Ctrl+L")).toBe(false);
    expect(normalizeKeyName(" ")).toBe("Space");
    expect(normalizeKeyName("k")).toBe("K");
  });
});

describe("B50 audit wave 1 — attachVerseNumbers", () => {
  it("glues verse numbers to following words with nbsp", () => {
    expect(attachVerseNumbers("1 The beginning")).toBe("1\u00A0The beginning");
    expect(attachVerseNumbers("12 Paul said 14 he came")).toBe("12\u00A0Paul said 14\u00A0he came");
    expect(attachVerseNumbers("verse 5 dogs")).toBe("verse 5\u00A0dogs");
  });
  it("leaves trailing numbers and non-letter followers alone", () => {
    expect(attachVerseNumbers("chapter 5 ")).toBe("chapter 5 ");
    expect(attachVerseNumbers("John 3:16 says")).toBe("John 3:16 says");
    expect(attachVerseNumbers("1 2 3")).toBe("1 2 3");
  });
});

describe("B50 audit wave 1 — slide auto-fit engine", () => {
  it("short text renders exactly at the theme font size (stage A)", () => {
    clearAutoFitCache();
    const chunks = autoFitAndSplitSlideText({ text: "Amazing grace", kind: "song", theme: THEME, hasHeading: false, hasFooter: true });
    expect(chunks.length).toBe(1);
    expect(chunks[0].fittedFontSizePx).toBe(THEME.song.fontSizePx);
  });
  it("splits an overflowing song stanza at the line boundary instead of deep-shrinking", () => {
    clearAutoFitCache();
    const lines = Array.from({ length: 18 }, (_, i) => `Line number ${i + 1} of the worship stanza continues`).join("\n");
    const chunks = autoFitAndSplitSlideText({ text: lines, kind: "song", theme: THEME, hasHeading: false, hasFooter: true });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.fittedFontSizePx).toBeGreaterThanOrEqual(THEME.song.fontSizePx * 0.79);
    }
    const reassembled = chunks.map((c) => c.body).join("\n").replace(/\n{2,}/g, "\n");
    expect(reassembled.toLowerCase()).toContain("line number 1 of the worship stanza continues");
    expect(reassembled.toLowerCase()).toContain("line number 18 of the worship stanza continues");
  });
  it("never loses content when splitting prose at punctuation", () => {
    clearAutoFitCache();
    const text = Array.from({ length: 12 }, (_, i) => `Sentence ${i + 1} of the epistle teaches the congregation about grace, faith and patience in trials.`).join(" ");
    const chunks = autoFitAndSplitSlideText({ text, kind: "scripture", theme: THEME, hasHeading: true, hasFooter: true });
    const joined = chunks.map((c) => c.body).join(" ").replace(/\u00A0/g, " ");
    for (let i = 1; i <= 12; i++) expect(joined).toContain(`Sentence ${i} of the epistle`);
    for (const c of chunks) expect(c.fittedFontSizePx).toBeGreaterThanOrEqual(28);
  });
  it("keeps a single unbreakable giant word inside bounds via the floor", () => {
    const giant = "X".repeat(120);
    const m = fitTextToSlideBox({ text: giant, kind: "slide", theme: THEME, hasHeading: false, hasFooter: false });
    expect(m.fontSizePx).toBeGreaterThan(0);
  });
  it("wrapParagraphBalanced never exceeds the max width and never drops words", () => {
    const para = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    const lines = wrapParagraphBalanced(para, 1200, 64, "Georgia, serif", 500);
    const rebuilt = lines.join(" ");
    expect(rebuilt).toBe(para);
    for (const ln of lines) {
      expect(measureTextWidthPx(ln, 64, "Georgia, serif")).toBeLessThanOrEqual(1200 + 1);
    }
    expect(lines.length).toBeGreaterThan(1);
  });
  it("single oversized words land alone on their own line (unavoidable overflow)", () => {
    const giant = "supercalifragilisticexpialidocious".repeat(2);
    const lines = wrapParagraphBalanced(`${giant} tiny`, 800, 40, "Inter", 500);
    expect(lines.length).toBe(2);
    expect(lines[0]).toBe(giant);
    expect(lines[1]).toBe("tiny");
  });
  it("wrapParagraphBalanced handles a single word and empty input", () => {
    expect(wrapParagraphBalanced("", 800, 40, "Inter", 500)).toEqual([""]);
    expect(wrapParagraphBalanced("OneWord", 800, 40, "Inter", 500)).toEqual(["OneWord"]);
    expect(wrapParagraphBalanced("OneWordOnlyNoSpacesAtAll".repeat(8), 500, 40, "Inter", 500).length).toBe(1);
  });
});

describe("B50 audit wave 1 — slideRenderer merging + song/scripture build", () => {
  it("section overrides win over item overrides and background override lands on the clone", () => {
    const base = { ...THEME, song: { ...THEME.song, textColor: "#111111", fontFamily: "Georgia, serif" } };
    const merged = applyStyleOverridesToTheme(base, "song", { textColor: "#222222", fontFamily: "Inter" }, { textColor: "#333333" });
    expect(merged.song.textColor).toBe("#333333");
    expect(merged.song.fontFamily).toBe("Inter");
    expect(base.song.textColor).toBe("#111111"); // shared theme preset untouched
    const bg = applyStyleOverridesToTheme(base, "song", { backgroundKind: "gradient", backgroundColorStart: "#000000", backgroundColorEnd: "#ffffff" });
    expect(bg.background.kind).toBe("gradient");
    expect(bg.background.colorStart).toBe("#000000");
  });
  it("backgroundKind inherit keeps the base background", () => {
    const merged = applyStyleOverridesToTheme(THEME, "song", { backgroundKind: "inherit" as never });
    expect(merged.background.kind).toBe(THEME.background.kind);
  });
  it("song slides carry the title footer only on the first slide and honour manual font (no autofit)", () => {
    const song = {
      id: "s1", title: "Amazing Grace", author: "Newton", copyright: "", tags: [],
      sections: [
        { id: "a", label: "Verse 1", lines: "Amazing grace how sweet the sound" },
        { id: "b", label: "Chorus", lines: "Praise God" },
      ],
    } as never;
    const slides = buildSongSlides(song, THEME, { autoFit: false });
    expect(slides.length).toBe(2);
    expect(slides[0].footer).toContain("Amazing Grace");
    expect(slides[0].footer).toContain("Newton");
    expect(slides[1].footer).toBe("Amazing Grace");
    expect(slides[0].body).toBe("Amazing grace how sweet the sound");
  });
  it("song with manual fontSizePx disables autofit splitting", () => {
    const song = {
      id: "s2", title: "T", author: "", copyright: "", tags: [],
      sections: [{ id: "a", label: "Verse 1", lines: "line one\nline two\nline three" }],
    } as never;
    const slides = buildSongSlides(song, THEME, { itemStyleOverride: { fontSizePx: 60 } });
    expect(slides.length).toBe(1);
    expect(slides[0].autoFitApplied).toBe(false);
  });
  it("empty custom song sections produce no slides", () => {
    const item = { id: "i1", kind: "song", title: "Empty", customSongSections: [] } as never;
    expect(renderScheduleItemSlides(item, [], [], [THEME], THEME)).toEqual([]);
  });
  it("custom song sections take precedence over the master", () => {
    const master = {
      id: "m1", title: "Master Title", author: "", copyright: "", tags: [],
      sections: [{ id: "a", label: "Master Verse", lines: "master words" }],
    } as never;
    const item = {
      id: "i2", kind: "song", title: "Item Title", songId: "m1",
      customSongSections: [{ id: "b", label: "Custom Verse", lines: "custom words" }],
    } as never;
    const slides = renderScheduleItemSlides(item, [master], [], [THEME], THEME);
    expect(slides.length).toBe(1);
    expect(slides[0].body).toBe("custom words");
    expect(slides[0].footer).toContain("Item Title");
  });
  it("web URL item renders a feed slide and a media item resolves its asset", () => {
    const web = { id: "w1", kind: "media", title: "Sermon Clip", webUrl: "https://youtube.com/watch?v=x" } as never;
    const ws = renderScheduleItemSlides(web, [], [], [THEME], THEME);
    expect(ws.length).toBe(1);
    expect(ws[0].mediaKind).toBe("feed");
    const media = { id: "md1", kind: "media", title: "Worship", mediaId: "asset-1" } as never;
    const asset = { id: "asset-1", name: "Worship.mp4", kind: "video", src: "videos/worship.mp4", folder: "videos", createdAt: "" } as never;
    const ms = renderScheduleItemSlides(media, [], [asset], [THEME], THEME);
    expect(ms[0].mediaKind).toBe("video");
    expect(String(ms[0].mediaSrc)).toContain("worship.mp4");
  });
  it("missing media asset still emits a slide without crashing", () => {
    const media = { id: "md2", kind: "media", title: "Ghost", mediaId: "nope" } as never;
    const slides = renderScheduleItemSlides(media, [], [], [THEME], THEME);
    expect(slides.length).toBe(1);
    expect(slides[0].mediaSrc).toBeUndefined();
  });
});
