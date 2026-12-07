import { describe, expect, it } from "vitest";
import {
  autocompleteBibleBook,
  getBookGhostSuffix,
  handleQuickFindInputChange,
  handleQuickFindKeyDown,
  INITIAL_QUICK_FIND_STATE,
} from "../quickFind";

describe("EasyWorship Quick-Find State Machine (PRD v1.2)", () => {
  it("autocompletes books including numbered books cleanly", () => {
    expect(autocompleteBibleBook("gen")).toBe("Genesis");
    expect(autocompleteBibleBook("1")).toBeNull(); // wait for letters after ordinal
    expect(autocompleteBibleBook("1 co")).toBe("1 Corinthians");
    expect(autocompleteBibleBook("1co")).toBe("1 Corinthians");
    expect(autocompleteBibleBook("2 ti")).toBe("2 Timothy");
    expect(autocompleteBibleBook("ps")).toBe("Psalms");
    expect(autocompleteBibleBook("jude")).toBe("Jude");
    expect(getBookGhostSuffix("gen", "Genesis")).toBe("esis");
  });

  it("executes the exact EasyWorship Book -> Space -> Chapter -> Space -> Verse -> Enter flow", () => {
    let state = { ...INITIAL_QUICK_FIND_STATE };

    // Type "1 co" (1 + Space must NOT advance to chapter yet!)
    state = handleQuickFindInputChange(state, "1");
    expect(handleQuickFindKeyDown(state, " ").handled).toBe(false);
    state = handleQuickFindInputChange(state, "1 co");

    // Space accepts "1 Corinthians" -> Chapter mode
    let res = handleQuickFindKeyDown(state, " ");
    expect(res.handled).toBe(true);
    state = res.nextState;
    expect(state.stage).toBe("chapter");
    expect(state.selectedBook).toBe("1 Corinthians");

    // Type "13", Space -> Verse mode
    state = handleQuickFindInputChange(state, "13");
    res = handleQuickFindKeyDown(state, " ");
    expect(res.handled).toBe(true);
    state = res.nextState;
    expect(state.stage).toBe("verse");
    expect(state.selectedChapter).toBe(13);

    // Type "4-7", Enter -> Go Live!
    state = handleQuickFindInputChange(state, "4-7");
    res = handleQuickFindKeyDown(state, "Enter");
    expect(res.handled).toBe(true);
    expect(res.submitRef).toEqual({
      book: "1 Corinthians",
      chapter: 13,
      verseStart: 4,
      verseEnd: 7,
    });
  });

  it("steps back a level on Backspace and clears on Escape", () => {
    let state = handleQuickFindInputChange({ ...INITIAL_QUICK_FIND_STATE }, "gen");
    state = handleQuickFindKeyDown(state, " ").nextState; // chapter mode
    state = handleQuickFindInputChange(state, "1");
    state = handleQuickFindKeyDown(state, " ").nextState; // verse mode
    expect(state.stage).toBe("verse");

    // Backspace on empty verse -> Chapter mode
    state = handleQuickFindKeyDown(state, "Backspace").nextState;
    expect(state.stage).toBe("chapter");

    // Clear chapter digits, then Backspace -> Book mode
    state = handleQuickFindInputChange(state, "");
    state = handleQuickFindKeyDown(state, "Backspace").nextState;
    expect(state.stage).toBe("book");
    expect(state.bookInput).toBe("Genesis");

    // Escape clears to empty Book mode
    const esc1 = handleQuickFindKeyDown(state, "Escape");
    expect(esc1.nextState).toEqual(INITIAL_QUICK_FIND_STATE);
    expect(esc1.escapedWhenEmpty).toBeUndefined();

    // Second Escape when already empty signals modal close
    const esc2 = handleQuickFindKeyDown(esc1.nextState, "Escape");
    expect(esc2.escapedWhenEmpty).toBe(true);
  });

  it("handles single-chapter books (Jude -> Space -> 24 -> Enter) directly", () => {
    let state = handleQuickFindInputChange({ ...INITIAL_QUICK_FIND_STATE }, "jude");
    state = handleQuickFindKeyDown(state, " ").nextState;
    expect(state.stage).toBe("verse");
    expect(state.selectedChapter).toBe(1);

    state = handleQuickFindInputChange(state, "24");
    const res = handleQuickFindKeyDown(state, "Enter");
    expect(res.submitRef).toEqual({
      book: "Jude",
      chapter: 1,
      verseStart: 24,
      verseEnd: 24,
    });
  });
});
