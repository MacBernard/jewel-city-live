import { describe, expect, it, beforeAll } from "vitest";
import { normalizeSpokenNumbers, parseScriptureReference, formatReferenceLabel } from "../bibleParser";
import { bibleStore, cleanVerseText } from "../bibleStore";
import {
  autocompleteBibleBook,
  getBookGhostSuffix,
  parseVerseInputRange,
  resolveQuickFindRef,
  handleQuickFindKeyDown,
  handleQuickFindInputChange,
  INITIAL_QUICK_FIND_STATE,
} from "../quickFind";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "../bibleCatalog";

const mkPack = (books: { name: string; chapters: string[][] }[]) =>
  books.map((b) => ({ name: b.name, chapters: b.chapters }));

const MINI_KJV = mkPack([
  { name: "Genesis", chapters: [
    ["In the beginning God created", "And the earth was without form", "And God said let there be light"],
    ["These are the generations of the heavens"],
    ["c3 v1"], ["c4 v1"], ["c5 v1"], ["c6 v1"], ["c7 v1"],
    ["And God remembered Noah", "And the waters prevailed", "And the fountains of the deep", "And the rain was upon the earth", "And Noah went forth"],
    ["c9 v1"], ["c10 v1"],
  ] },
  { name: "John", chapters: [
    ["In the beginning was the Word", "The same was in the beginning with God"],
    ["c2 v1"], Array.from({ length: 16 }, (_, i) => `John chapter three verse ${i + 1} of the teaching`),
  ] },
  { name: "Romans", chapters: [
    ["r1 v1"], ["r2 v1"], ["r3 v1"], ["r4 v1"], ["r5 v1"], ["r6 v1"], ["r7 v1"],
    Array.from({ length: 30 }, (_, i) => `Romans chapter eight verse ${i + 1} of the epistle`),
  ] },
  { name: "Jude", chapters: [Array.from({ length: 25 }, (_, i) => `Jude verse ${i + 1} of the epistle`)] },
]);

beforeAll(() => {
  const meta = JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === "KJV")!;
  bibleStore.registerTranslation({ ...meta, installed: true }, MINI_KJV as never);
});

describe("B50 audit wave 2 — spoken number normalization", () => {
  it("maps ordinals to digits", () => {
    expect(normalizeSpokenNumbers("Second Timothy chapter two verse fifteen")).toBe("2 timothy chapter 2 verse 15");
    expect(normalizeSpokenNumbers("first john")).toBe("1 john");
  });
  it("joins hyphenated tens and hundreds", () => {
    expect(normalizeSpokenNumbers("twenty-eight")).toBe("28");
    expect(normalizeSpokenNumbers("ninety nine")).toBe("99");
    expect(normalizeSpokenNumbers("one hundred and nineteen")).toBe("119");
    expect(normalizeSpokenNumbers("two hundred")).toBe("200");
  });
  it("keeps chapter/verse pairs separate", () => {
    expect(normalizeSpokenNumbers("John three sixteen")).toBe("john 3 16");
    expect(normalizeSpokenNumbers("chapter five")).toBe("chapter 5");
  });
  it("strips trailing punctuation from spoken numbers", () => {
    expect(normalizeSpokenNumbers("verse fifteen.")).toBe("verse 15");
    expect(normalizeSpokenNumbers("sixteen,")).toBe("16");
  });
});

describe("B50 audit wave 2 — scripture reference parsing (typed)", () => {
  it("parses canonical forms", () => {
    expect(parseScriptureReference("John 3:16")).toMatchObject({ book: "John", chapter: 3, verseStart: 16, verseEnd: 16 });
    expect(parseScriptureReference("rom 8 28")).toMatchObject({ book: "Romans", chapter: 8, verseStart: 28 });
    expect(parseScriptureReference("1 Cor 13:4-7")).toMatchObject({ book: "1 Corinthians", chapter: 13, verseStart: 4, verseEnd: 7 });
    expect(parseScriptureReference("ps 23 1")).toMatchObject({ book: "Psalms", chapter: 23, verseStart: 1 });
  });
  it("handles single-chapter books without a chapter number", () => {
    expect(parseScriptureReference("Jude 24")).toMatchObject({ book: "Jude", chapter: 1, verseStart: 24, verseEnd: 24 });
    expect(parseScriptureReference("Jude 24-25")).toMatchObject({ verseStart: 24, verseEnd: 25 });
    expect(parseScriptureReference("jude verse 24")).toMatchObject({ verseStart: 24 });
  });
  it("marks chapter-only refs and defaults the verse", () => {
    const r = parseScriptureReference("Genesis 8");
    expect(r).toMatchObject({ book: "Genesis", chapter: 8, verseStart: 1, chapterOnly: true });
  });
  it("rejects out-of-bounds chapters and skips an invalid earlier hit to the real citation", () => {
    expect(parseScriptureReference("John 99:1")).toBeNull();
    expect(parseScriptureReference("John 99:1, now open Romans 8:28")).toMatchObject({ book: "Romans", chapter: 8 });
  });
  it("typed mode accepts the is-alias and keeps the first valid match", () => {
    expect(parseScriptureReference("The service is 9:30, now open Romans 8:28")).toMatchObject({ book: "Isaiah", chapter: 9, verseStart: 30 });
    expect(parseScriptureReference("is 53:5")).toMatchObject({ book: "Isaiah", chapter: 53, verseStart: 5 });
  });
  it("clamps an overflowing range end to the loaded chapter length", () => {
    // registered John ch1 has 2 verses in the mini pack
    const r = parseScriptureReference("John 1:1-9");
    expect(r).toMatchObject({ book: "John", chapter: 1, verseStart: 1, verseEnd: 2 });
  });
  it("verse keyword without a chapter is rejected for multi-chapter books", () => {
    expect(parseScriptureReference("John verse 3")).toBeNull();
  });
});

describe("B50 audit wave 2 — spoken mode", () => {
  it("never false-triggers on everyday English", () => {
    expect(parseScriptureReference("The Lord is one", { mode: "spoken" })).toBeNull();
    expect(parseScriptureReference("He first loved us", { mode: "spoken" })).toBeNull();
    expect(parseScriptureReference("song 1", { mode: "spoken" })).toBeNull();
  });
  it("still catches real spoken citations", () => {
    expect(parseScriptureReference("open your Bibles to Second Timothy chapter two verse fifteen", { mode: "spoken" }))
      .toMatchObject({ book: "2 Timothy", chapter: 2, verseStart: 15 });
    expect(parseScriptureReference("acts chapter 2", { mode: "spoken" })).toMatchObject({ book: "Acts", chapter: 2, chapterOnly: true });
  });
});

describe("B50 audit wave 2 — bible store navigation", () => {
  it("getVerseRange clamps the range and returns cleaned verses", () => {
    const verses = bibleStore.getVerseRange({ book: "Genesis", chapter: 1, verseStart: 2, verseEnd: 99, translation: "KJV" });
    expect(verses.map((v) => v.verse)).toEqual([2, 3]);
    expect(bibleStore.getVerseRange({ book: "Genesis", chapter: 11, verseStart: 1, verseEnd: 1, translation: "KJV" })).toEqual([]);
    expect(bibleStore.getVerseRange({ book: "Revelation", chapter: 1, verseStart: 1, verseEnd: 1, translation: "KJV" })).toEqual([]);
  });
  it("stepVerse walks verse, chapter and book boundaries both directions", () => {
    const s = { book: "Genesis", chapter: 1, verseStart: 2, verseEnd: 2, translation: "KJV" };
    expect(bibleStore.stepVerse(s, 1)).toEqual({ ...s, verseStart: 3, verseEnd: 3 });
    expect(bibleStore.stepVerse({ ...s, verseStart: 3, verseEnd: 3 }, 1))
      .toEqual({ ...s, chapter: 2, verseStart: 1, verseEnd: 1 });
    expect(bibleStore.stepVerse({ book: "Genesis", chapter: 2, verseStart: 1, verseEnd: 1, translation: "KJV" }, 1))
      .toEqual({ book: "Genesis", chapter: 3, verseStart: 1, verseEnd: 1, translation: "KJV" });
    // Genesis ch10 is the last Genesis chapter in the mini pack -> next book John chapter 1 verse 1
    expect(bibleStore.stepVerse({ book: "Genesis", chapter: 10, verseStart: 1, verseEnd: 1, translation: "KJV" }, 1))
      .toEqual({ book: "John", chapter: 1, verseStart: 1, verseEnd: 1, translation: "KJV" });
    expect(bibleStore.stepVerse({ book: "John", chapter: 1, verseStart: 2, verseEnd: 2, translation: "KJV" }, 1))
      .toEqual({ book: "John", chapter: 2, verseStart: 1, verseEnd: 1, translation: "KJV" });
    // backward from John ch1 v1 -> Genesis last chapter/verse
    expect(bibleStore.stepVerse({ book: "John", chapter: 1, verseStart: 1, verseEnd: 1, translation: "KJV" }, -1))
      .toEqual({ book: "Genesis", chapter: 10, verseStart: 1, verseEnd: 1, translation: "KJV" });
    // backward from the very first verse -> null
    expect(bibleStore.stepVerse({ book: "Genesis", chapter: 1, verseStart: 1, verseEnd: 1, translation: "KJV" }, -1)).toBeNull();
  });
  it("searchKeyword requires every term and enforces the limit", () => {
    const hits = bibleStore.searchKeyword("beginning", "KJV");
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.every((h) => h.text.toLowerCase().includes("beginning"))).toBe(true);
    expect(bibleStore.searchKeyword("a", "KJV")).toEqual([]);
  });
  it("cleanVerseText strips red-letter braces and collapses whitespace", () => {
    expect(cleanVerseText("God  {so loved}  the world  ")).toBe("God so loved the world");
  });
});

describe("B50 audit wave 2 — quick find", () => {
  it("autocompletes books in the EasyWorship order", () => {
    expect(autocompleteBibleBook("jude")).toBe("Jude");
    expect(autocompleteBibleBook("ps")).toBe("Psalms");
    expect(autocompleteBibleBook("1 co")).toBe("1 Corinthians");
    expect(autocompleteBibleBook("gen")).toBe("Genesis");
    expect(autocompleteBibleBook("1co")).toBe("1 Corinthians");
    expect(autocompleteBibleBook("1")).toBeNull();
    expect(autocompleteBibleBook("zzz")).toBeNull();
    expect(getBookGhostSuffix("gen", "Genesis")).toBe("esis");
    expect(getBookGhostSuffix("genesis", "Genesis")).toBe("");
    expect(parseVerseInputRange("28-30")).toEqual({ verseStart: 28, verseEnd: 30 });
    expect(parseVerseInputRange("16-3")).toEqual({ verseStart: 16, verseEnd: 16 });
    expect(parseVerseInputRange("0")).toBeNull();
    expect(parseVerseInputRange("abc")).toBeNull();
  });
  it("resolves and clamps a full ref", () => {
    const ref = resolveQuickFindRef(
      { ...INITIAL_QUICK_FIND_STATE, bookInput: "John", selectedBook: "John", chapterInput: "1", verseInput: "2-9" },
      (b) => (b === "John" ? 21 : 0),
      (b, c) => (b === "John" && c === 1 ? 2 : 0)
    );
    expect(ref).toEqual({ book: "John", chapter: 1, verseStart: 2, verseEnd: 2 });
  });
  it("space accepts the book and moves to chapter mode; single-chapter books go straight to verse mode", () => {
    const toChapter = handleQuickFindKeyDown({ ...INITIAL_QUICK_FIND_STATE, bookInput: "john" }, " ");
    expect(toChapter.nextState).toMatchObject({ stage: "chapter", selectedBook: "John" });
    const toVerse = handleQuickFindKeyDown({ ...INITIAL_QUICK_FIND_STATE, bookInput: "jude" }, " ");
    expect(toVerse.nextState).toMatchObject({ stage: "verse", selectedBook: "Jude", chapterInput: "1" });
    const keepTyping = handleQuickFindKeyDown({ ...INITIAL_QUICK_FIND_STATE, bookInput: "1" }, " ");
    expect(keepTyping.handled).toBe(false);
  });
  it("chapter stage accepts space/colon into verse mode and backspaces back to book mode", () => {
    const chapterState = { ...INITIAL_QUICK_FIND_STATE, stage: "chapter" as const, bookInput: "John", selectedBook: "John", chapterInput: "3" };
    const toVerse = handleQuickFindKeyDown(chapterState, ":");
    expect(toVerse.nextState).toMatchObject({ stage: "verse", selectedChapter: 3, chapterInput: "3" });
    const back = handleQuickFindKeyDown({ ...chapterState, chapterInput: "" }, "Backspace");
    expect(back.nextState).toMatchObject({ stage: "book", bookInput: "John", selectedBook: null });
  });
  it("enter submits the live ref at each stage and escape resets", () => {
    const counts = (b: string) => (b === "John" ? 21 : 0);
    const verses = (b: string, c: number) => (b === "John" && c === 3 ? 16 : 0);
    const bookState = { ...INITIAL_QUICK_FIND_STATE, bookInput: "john", selectedBook: "John" };
    const r1 = handleQuickFindKeyDown(bookState, "Enter", counts, verses);
    expect(r1.submitRef).toMatchObject({ book: "John", chapter: 1, verseStart: 1 });
    const verseState = { ...INITIAL_QUICK_FIND_STATE, stage: "verse" as const, bookInput: "John", selectedBook: "John", chapterInput: "3", selectedChapter: 3, verseInput: "16" };
    const r2 = handleQuickFindKeyDown(verseState, "Enter", counts, verses);
    expect(r2.submitRef).toMatchObject({ book: "John", chapter: 3, verseStart: 16, verseEnd: 16 });
    const r3 = handleQuickFindKeyDown(bookState, "Escape");
    expect(r3.nextState).toEqual(INITIAL_QUICK_FIND_STATE);
    const r4 = handleQuickFindKeyDown(INITIAL_QUICK_FIND_STATE, "Escape");
    expect(r4.escapedWhenEmpty).toBe(true);
  });
  it("input change sanitizes chapter and verse fields", () => {
    expect(handleQuickFindInputChange({ ...INITIAL_QUICK_FIND_STATE, stage: "chapter" }, "12ab").chapterInput).toBe("12");
    expect(handleQuickFindInputChange({ ...INITIAL_QUICK_FIND_STATE, stage: "verse" }, "28-30x").verseInput).toBe("28-30");
    expect(handleQuickFindInputChange(INITIAL_QUICK_FIND_STATE, "1 cor").selectedBook).toBeNull();
  });
  it("formatReferenceLabel renders ranges and singles", () => {
    expect(formatReferenceLabel("John", 3, 16, 17)).toBe("John 3:16-17");
    expect(formatReferenceLabel("John", 3, 16, 16)).toBe("John 3:16");
    expect(formatReferenceLabel("John", 3, 16)).toBe("John 3:16");
  });
});
