import { describe, expect, it } from "vitest";
import { renderScheduleItemSlides } from "../slideRenderer";
import { JEWEL_CITY_ROYAL_THEME } from "../storage";

// B53b fix-list item 6: a projected song follows the SONGS theme assignment unless the
// schedule item itself explicitly picked a theme. A master song's stored themeId must
// not pin the projection, so theme-editor margin changes reach every projected song.
const customTheme = {
  ...JEWEL_CITY_ROYAL_THEME,
  id: "theme-custom",
  name: "Pinned Custom",
  song: {
    ...JEWEL_CITY_ROYAL_THEME.song,
    fontFamily: "Impact, 'Arial Black', sans-serif",
    marginTopPct: 20,
  },
};

const masterSong = {
  id: "s1",
  title: "Grace",
  author: "",
  copyright: "",
  tags: [],
  sections: [{ id: "sec1", label: "Verse 1", lines: "Amazing grace\nhow sweet the sound" }],
  themeId: "theme-custom",
};

const plainItem = { id: "i1", kind: "song", title: "Grace", subtitle: "", songId: "s1" };
const themes = [JEWEL_CITY_ROYAL_THEME, customTheme];
const assignments = {
  scripture: JEWEL_CITY_ROYAL_THEME.id,
  song: JEWEL_CITY_ROYAL_THEME.id,
  slide: JEWEL_CITY_ROYAL_THEME.id,
  announcement: JEWEL_CITY_ROYAL_THEME.id,
};

describe("B53b: songs follow the SONGS theme assignment (fix-list item 6)", () => {
  it("a master song's stored themeId no longer pins the projection; the assignment wins", () => {
    const slides = renderScheduleItemSlides(
      plainItem as never,
      [masterSong] as never,
      [],
      themes as never,
      assignments as never,
      null
    );
    expect(slides.length).toBeGreaterThan(0);
    expect(slides[0].theme.song.fontFamily).not.toBe("Impact, 'Arial Black', sans-serif");
    expect(slides[0].theme.song.fontFamily).toBe(JEWEL_CITY_ROYAL_THEME.song.fontFamily);
  });

  it("a schedule item that explicitly picked a theme keeps its override", () => {
    const pinned = { ...plainItem, themeId: "theme-custom" };
    const slides = renderScheduleItemSlides(
      pinned as never,
      [masterSong] as never,
      [],
      themes as never,
      assignments as never,
      null
    );
    expect(slides[0].theme.song.fontFamily).toBe("Impact, 'Arial Black', sans-serif");
    expect(slides[0].theme.song.marginTopPct).toBe(20);
  });
});
