import { describe, expect, it } from "vitest";
import { bibleStore } from "../bibleStore";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "../bibleCatalog";
import {
  DEFAULT_SONGS,
  DEFAULT_THEMES,
  JEWEL_CITY_ROYAL_THEME,
  MIDNIGHT_GOLD_THEME,
} from "../storage";
import { renderScheduleItemSlides, resolveThemeForKind } from "../slideRenderer";
import { DEFAULT_SHORTCUTS, eventToShortcutCombo, matchesShortcut } from "../shortcuts";
import { clampLayout, DEFAULT_OPERATOR_LAYOUT } from "../operatorLayout";
import { ScheduleItem, ThemeAssignments } from "../../types/domain";

describe("PRD v1.3 Operator Experience", () => {
  it("supports non-destructive schedule scripture wording & text colour overrides without touching master library", () => {
    bibleStore.registerTranslation(
      JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === "KJV")!,
      [
        {
          abbrev: "jhn",
          name: "John",
          chapters: [[], [], Array.from({ length: 16 }, (_, i) => (i === 15 ? "For God so loved the world." : `v${i + 1}`))],
        },
      ]
    );

    const scheduleItem: ScheduleItem = {
      id: "item-scr-1",
      kind: "scripture",
      title: "John 3:16 (KJV)",
      scriptureRef: { book: "John", chapter: 3, verseStart: 16, verseEnd: 16, translation: "KJV" },
      customScriptureText: "For God SO LOVED the world (Custom Emphasis)!",
      textColorOverride: "#D4AF37",
    };

    const slides = renderScheduleItemSlides(
      scheduleItem,
      DEFAULT_SONGS,
      [],
      DEFAULT_THEMES,
      JEWEL_CITY_ROYAL_THEME
    );
    expect(slides[0].body).toBe("For God SO LOVED the world (Custom Emphasis)!");
    expect(slides[0].textColorOverride).toBe("#D4AF37");

    // Master Bible text must remain completely untouched
    const master = bibleStore.getVerseRange({
      book: "John",
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
      translation: "KJV",
    });
    expect(master[0].text).toBe("For God so loved the world.");
  });

  it("resolves separate theme sets independently per item type", () => {
    const assignments: ThemeAssignments = {
      scripture: JEWEL_CITY_ROYAL_THEME.id,
      song: MIDNIGHT_GOLD_THEME.id,
      slide: JEWEL_CITY_ROYAL_THEME.id,
      announcement: MIDNIGHT_GOLD_THEME.id,
    };

    expect(resolveThemeForKind("scripture", DEFAULT_THEMES, assignments).id).toBe(
      JEWEL_CITY_ROYAL_THEME.id
    );
    expect(resolveThemeForKind("song", DEFAULT_THEMES, assignments).id).toBe(
      MIDNIGHT_GOLD_THEME.id
    );
  });

  it("matches editable keyboard shortcut combos including Shift+T and Ctrl+K", () => {
    expect(eventToShortcutCombo({ key: "t", shiftKey: true })).toBe("Shift+T");
    expect(eventToShortcutCombo({ key: "k", ctrlKey: true })).toBe("Ctrl+K");
    expect(eventToShortcutCombo({ key: " " })).toBe("Space");

    expect(matchesShortcut({ key: "T", shiftKey: true }, DEFAULT_SHORTCUTS.scriptureQuickFind)).toBe(
      true
    );
    expect(matchesShortcut({ key: "t", shiftKey: false }, DEFAULT_SHORTCUTS.switchTranslation)).toBe(
      true
    );
    expect(matchesShortcut({ key: "k", ctrlKey: true }, DEFAULT_SHORTCUTS.quickJump)).toBe(true);
  });

  it("clamps resizable operator panel layout bounds safely", () => {
    const clamped = clampLayout({
      ...DEFAULT_OPERATOR_LAYOUT,
      leftWidthPct: 5,
      rightWidthPct: 90,
      slideGridHeightPct: 95,
      rightLiveHeightPct: 92,
      previewViewMode: "list",
      liveViewMode: "grid",
    });
    expect(clamped.leftWidthPct).toBe(15);
    expect(clamped.rightWidthPct).toBe(42);
    expect(clamped.slideGridHeightPct).toBe(72);
    expect(clamped.rightLiveHeightPct).toBe(76);
    expect(clamped.previewViewMode).toBe("list");
    expect(clamped.liveViewMode).toBe("grid");
  });
});
