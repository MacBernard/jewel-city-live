import { describe, expect, it } from "vitest";
import {
  detectScripturePassA,
  formatReferenceLabel,
  normalizeSpokenNumbers,
  parseScriptureReference,
} from "../bibleParser";

describe("Pass A Offline Scripture Reference Matcher", () => {
  it("parses canonical references and abbreviations", () => {
    expect(parseScriptureReference("John 3:16")).toMatchObject({
      book: "John",
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
    });

    expect(parseScriptureReference("Rom 8:28-30")).toMatchObject({
      book: "Romans",
      chapter: 8,
      verseStart: 28,
      verseEnd: 30,
    });

    expect(parseScriptureReference("1 Cor 13:4-7")).toMatchObject({
      book: "1 Corinthians",
      chapter: 13,
      verseStart: 4,
      verseEnd: 7,
    });

    expect(parseScriptureReference("ps 23 1")).toMatchObject({
      book: "Psalms",
      chapter: 23,
      verseStart: 1,
      verseEnd: 1,
    });
  });

  it("parses spoken preacher references accurately", () => {
    expect(parseScriptureReference("John three sixteen")).toMatchObject({
      book: "John",
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
    });

    expect(
      parseScriptureReference("Open your Bibles to Romans chapter eight verse twenty eight")
    ).toMatchObject({
      book: "Romans",
      chapter: 8,
      verseStart: 28,
      verseEnd: 28,
    });

    expect(
      parseScriptureReference("Turn to First Corinthians thirteen verse four to seven")
    ).toMatchObject({
      book: "1 Corinthians",
      chapter: 13,
      verseStart: 4,
      verseEnd: 7,
    });

    expect(
      parseScriptureReference("Second Timothy chapter two verse fifteen")
    ).toMatchObject({
      book: "2 Timothy",
      chapter: 2,
      verseStart: 15,
      verseEnd: 15,
    });

    expect(
      parseScriptureReference("Psalm one hundred and nineteen verse one hundred and five")
    ).toMatchObject({
      book: "Psalms",
      chapter: 119,
      verseStart: 105,
      verseEnd: 105,
    });
  });

  it("handles single-chapter books cleanly", () => {
    expect(parseScriptureReference("Jude 24")).toMatchObject({
      book: "Jude",
      chapter: 1,
      verseStart: 24,
      verseEnd: 24,
    });
  });

  it("returns null for non-scripture speech", () => {
    expect(parseScriptureReference("Good morning Jewel City Church Gombe")).toBeNull();
    expect(parseScriptureReference("Let us rise and worship the Lord")).toBeNull();
  });

  it("emits a full VerseDetectionEvent in Pass A", () => {
    const ev = detectScripturePassA("Let us read Genesis chapter one verse twenty-six");
    expect(ev).not.toBeNull();
    expect(ev?.referenceLabel).toBe("Genesis 1:26");
    expect(ev?.pass).toBe("pass_a_offline");
    expect(ev?.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("normalizes spoken numbers and formats labels cleanly", () => {
    expect(normalizeSpokenNumbers("twenty-eight")).toContain("28");
    expect(formatReferenceLabel("Romans", 8, 28, 30)).toBe("Romans 8:28-30");
    expect(formatReferenceLabel("John", 3, 16, 16)).toBe("John 3:16");
  });
});
