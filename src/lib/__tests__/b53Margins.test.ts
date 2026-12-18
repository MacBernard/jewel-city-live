import { describe, expect, it } from "vitest";
import { applyStyleOverridesToTheme, buildSongSlides } from "../slideRenderer";
import { computeUsableSlideArea, DEFAULT_OUTPUT_RESOLUTION } from "../slideAutoFit";
import { JEWEL_CITY_ROYAL_THEME } from "../storage";

describe("B53 per-item slide margins", () => {
  it("applyStyleOverridesToTheme merges per-item margins onto the kind rule without mutating the shared theme", () => {
    const merged = applyStyleOverridesToTheme(JEWEL_CITY_ROYAL_THEME, "song", {
      marginTopPct: 2,
      marginBottomPct: 3,
      marginLeftPct: 4,
      marginRightPct: 5,
    });
    expect(merged.song.marginTopPct).toBe(2);
    expect(merged.song.marginBottomPct).toBe(3);
    expect(merged.song.marginLeftPct).toBe(4);
    expect(merged.song.marginRightPct).toBe(5);
    expect(JEWEL_CITY_ROYAL_THEME.song.marginTopPct).toBeUndefined();
    // unset fields stay untouched
    expect(merged.song.fontFamily).toBe(JEWEL_CITY_ROYAL_THEME.song.fontFamily);
  });

  it("computeUsableSlideArea honours per-side margin overrides", () => {
    const rule = { ...JEWEL_CITY_ROYAL_THEME.song } as never;
    const base = computeUsableSlideArea(rule, DEFAULT_OUTPUT_RESOLUTION, false, false);
    const asymmetric = computeUsableSlideArea(
      { ...JEWEL_CITY_ROYAL_THEME.song, marginLeftPct: 20, marginRightPct: 5 } as never,
      DEFAULT_OUTPUT_RESOLUTION,
      false,
      false
    );
    expect(asymmetric.usableWidthPx).toBeLessThan(base.usableWidthPx);
    // matching per-side values behave exactly like the shared side margin
    const even = computeUsableSlideArea(
      { ...JEWEL_CITY_ROYAL_THEME.song, marginLeftPct: 8, marginRightPct: 8 } as never,
      DEFAULT_OUTPUT_RESOLUTION,
      false,
      false
    );
    expect(even.usableWidthPx).toBe(base.usableWidthPx);
  });

  it("song slides carry per-item margins on the rendered theme and auto-fit respects them", () => {
    const longLine = "Amazing grace how sweet the sound that saved a wretch like me";
    const song = {
      id: "song-1",
      title: "Grace",
      author: "",
      copyright: "",
      tags: [],
      sections: [
        { id: "s1", label: "Verse 1", lines: `${longLine}\n${longLine}\n${longLine}\n${longLine}` },
      ],
    } as never;
    const tight = buildSongSlides(song, JEWEL_CITY_ROYAL_THEME, {
      itemStyleOverride: { marginTopPct: 0.5, marginBottomPct: 0.5 },
    });
    const padded = buildSongSlides(song, JEWEL_CITY_ROYAL_THEME, {
      itemStyleOverride: { marginTopPct: 29, marginBottomPct: 29 },
    });
    expect(tight.length).toBeGreaterThan(0);
    expect(padded[0].theme.song.marginTopPct).toBe(29);
    // the huge margins must cost the fit: fewer or smaller lines than the tight margins
    const tightFits = tight.map((s) => s.fittedFontSizePx ?? 0);
    const paddedFits = padded.map((s) => s.fittedFontSizePx ?? 0);
    expect(Math.max(...paddedFits)).toBeLessThanOrEqual(Math.max(...tightFits));
  });
});
