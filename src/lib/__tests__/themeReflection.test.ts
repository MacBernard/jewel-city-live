import { describe, expect, it } from "vitest";
import { renderScheduleItemSlides } from "../slideRenderer";
import { JEWEL_CITY_ROYAL_THEME } from "../storage";
import type { ScheduleItem, ThemeAssignments, ThemeConfig } from "../../types/domain";

// Regression for Benedict's Dec 9 field report: a saved theme edit must reach
// scripture slides immediately (songs were reported working, scriptures not).
const sanctuaryVariant = (scriptureFontSize: number, italic: boolean): ThemeConfig => {
  const clone = JSON.parse(JSON.stringify(JEWEL_CITY_ROYAL_THEME)) as ThemeConfig;
  return {
    ...clone,
    id: "theme-sanctuary",
    name: "Sanctuary Midnight & Gold",
    scripture: { ...clone.scripture, fontSizePx: scriptureFontSize, italic },
  };
};

const assignments: ThemeAssignments = {
  song: JEWEL_CITY_ROYAL_THEME.id,
  scripture: "theme-sanctuary",
  slide: JEWEL_CITY_ROYAL_THEME.id,
  announcement: JEWEL_CITY_ROYAL_THEME.id,
};

const scriptureItem: ScheduleItem = {
  id: "item-1",
  kind: "scripture",
  title: "John 3:16 (KJV)",
  scriptureRef: { book: "John", chapter: 3, verseStart: 16, verseEnd: 16, translation: "KJV" },
};

describe("saved theme edits reach scripture slides", () => {
  it("re-renders scripture slides with the edited rule after a theme save", () => {
    const before = renderScheduleItemSlides(
      scriptureItem,
      [],
      [],
      [JEWEL_CITY_ROYAL_THEME, sanctuaryVariant(48, false)],
      assignments,
      null
    );
    expect(before.length).toBeGreaterThan(0);
    expect(before[0].theme.scripture.fontSizePx).toBe(48);
    expect(before[0].theme.scripture.italic).toBeFalsy();

    // Benedict saves the theme with a new scripture size and weight
    const after = renderScheduleItemSlides(
      scriptureItem,
      [],
      [],
      [JEWEL_CITY_ROYAL_THEME, sanctuaryVariant(84, true)],
      assignments,
      null
    );
    expect(after[0].theme.scripture.fontSizePx).toBe(84);
    expect(after[0].theme.scripture.italic).toBe(true);
  });
});
