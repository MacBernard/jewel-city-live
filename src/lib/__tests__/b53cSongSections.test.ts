import { describe, expect, it } from "vitest";
import { detectSongSections } from "../songSections";

describe("B53c detectSongSections", () => {
  it("keeps explicitly marked sections and repeats", () => {
    const out = detectSongSections(
      "Verse 1\nAmazing grace how sweet\n\nChorus:\nPraise the Lord\n\nVerse 2\nThrough many dangers\n\nChorus\nPraise the Lord again"
    );
    expect(out.map((s) => s.label)).toEqual(["Verse 1", "Chorus", "Verse 2", "Chorus"]);
  });

  it("detects a repeated block as the chorus when no markers exist", () => {
    const out = detectSongSections(
      "You are worthy\nLord of all\n\nYou are worthy\nLord of all\n\nHoly is the Lamb"
    );
    expect(out.map((s) => s.label)).toEqual(["Verse 1", "Chorus", "Verse 2"]);
  });

  it("numbers unmarked non-repeating blocks as verses", () => {
    const out = detectSongSections("line a\nline b\n\nline c\nline d");
    expect(out.map((s) => s.label)).toEqual(["Verse 1", "Verse 2"]);
  });

  it("maps abbreviations and aliases", () => {
    const out = detectSongSections(
      "V1\nalpha\n\nC1\nbravo\n\nPre-chorus\nclimb\n\nBridge\nbridge words"
    );
    expect(out.map((s) => s.label)).toEqual(["Verse 1", "Chorus 1", "Pre-Chorus", "Bridge"]);
  });

  it("skips a marker line with no lyrics", () => {
    const out = detectSongSections("Verse 1\nwords here\n\nChorus\n\nVerse 2\nmore words");
    expect(out.map((s) => s.label)).toEqual(["Verse 1", "Verse 2"]);
  });

  it("treats a single unmarked block as Verse 1", () => {
    const out = detectSongSections("one song\none story");
    expect(out).toEqual([{ label: "Verse 1", lines: "one song\none story" }]);
  });

  it("returns empty for blank input", () => {
    expect(detectSongSections("   ")).toEqual([]);
  });

  it("reuses the name of an explicitly named section when it repeats unlabeled", () => {
    const out = detectSongSections("Verse 1\naaa bbb\n\naaa bbb\n\nVerse 2\nccc");
    expect(out.map((s) => s.label)).toEqual(["Verse 1", "Verse 1", "Verse 2"]);
  });

  it("does not treat a bare single-letter line as a marker", () => {
    const out = detectSongSections("C\nalpha beta");
    expect(out.map((s) => s.label)).toEqual(["Verse 1"]);
    expect(out[0].lines).toBe("C\nalpha beta");
  });
});
