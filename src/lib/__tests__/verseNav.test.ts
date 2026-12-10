import { describe, expect, it } from "vitest";
import { computeArrowVerseSelection } from "../verseNav";

describe("computeArrowVerseSelection", () => {
  it("moves the selection one verse down without shift", () => {
    expect(computeArrowVerseSelection("down", false, null, 3, 20)).toEqual({
      cursor: 4,
      verseStart: 4,
      verseEnd: 4,
    });
  });

  it("moves the selection one verse up without shift", () => {
    expect(computeArrowVerseSelection("up", false, null, 5, 20)).toEqual({
      cursor: 4,
      verseStart: 4,
      verseEnd: 4,
    });
  });

  it("extends the range downward with shift, anchor fixed", () => {
    expect(computeArrowVerseSelection("down", true, 4, 4, 20)).toEqual({
      cursor: 5,
      verseStart: 4,
      verseEnd: 5,
    });
  });

  it("extends the range upward with shift, anchor fixed", () => {
    expect(computeArrowVerseSelection("up", true, 6, 6, 20)).toEqual({
      cursor: 5,
      verseStart: 5,
      verseEnd: 6,
    });
  });

  it("stops at verse 1 when pressing up repeatedly", () => {
    expect(computeArrowVerseSelection("up", false, null, 1, 20)).toEqual({
      cursor: 1,
      verseStart: 1,
      verseEnd: 1,
    });
  });

  it("stops at the last verse when pressing down repeatedly", () => {
    expect(computeArrowVerseSelection("down", false, null, 20, 20)).toEqual({
      cursor: 20,
      verseStart: 20,
      verseEnd: 20,
    });
  });
});
