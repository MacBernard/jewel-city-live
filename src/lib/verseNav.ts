//! Pure verse-selection keyboard navigation (EasyWorship-style).
export interface ArrowVerseSelection {
  cursor: number;
  verseStart: number;
  verseEnd: number;
}

/**
 * Resolve the next verse selection for an ArrowUp/ArrowDown keypress.
 * - Without Shift: the selection collapses to the new cursor verse (anchor resets).
 * - With Shift: the anchor stays fixed and the range stretches to the new cursor.
 */
export function computeArrowVerseSelection(
  direction: "up" | "down",
  shiftKey: boolean,
  anchor: number | null,
  cursor: number,
  maxVerse: number
): ArrowVerseSelection {
  const clampedCursor = Math.min(Math.max(cursor, 1), Math.max(1, maxVerse));
  const next =
    direction === "down" ? Math.min(clampedCursor + 1, maxVerse) : Math.max(clampedCursor - 1, 1);
  if (shiftKey) {
    const base = anchor ?? clampedCursor;
    return {
      cursor: next,
      verseStart: Math.min(base, next),
      verseEnd: Math.max(base, next),
    };
  }
  return { cursor: next, verseStart: next, verseEnd: next };
}
