import { describe, expect, it } from "vitest";
import { autoFitAndSplitSlideText, computeUsableSlideArea, DEFAULT_OUTPUT_RESOLUTION } from "../slideAutoFit";
import { ThemeConfig } from "../../types/domain";

const theme = (scriptureFontPx: number): ThemeConfig => ({
  id: "t1",
  name: "Test",
  isDefault: true,
  song: { fontFamily: "Georgia", fontSizePx: 44, fontWeight: 500, textColor: "#fff", accentColor: "#fff", align: "left", verticalAlign: "center", textShadow: true },
  scripture: { fontFamily: "Georgia", fontSizePx: scriptureFontPx, fontWeight: 500, textColor: "#fff", accentColor: "#fff", align: "left", verticalAlign: "center", textShadow: true },
  slide: { fontFamily: "Georgia", fontSizePx: 44, fontWeight: 500, textColor: "#fff", accentColor: "#fff", align: "left", verticalAlign: "center", textShadow: true },
  announcement: { fontFamily: "Georgia", fontSizePx: 44, fontWeight: 500, textColor: "#fff", accentColor: "#fff", align: "left", verticalAlign: "center", textShadow: true },
  background: { kind: "gradient", colorStart: "#000", colorEnd: "#111", scrimOpacity: 0.3 },
} as unknown as ThemeConfig);

const LONG = ("And we know that all things work together for good to them that love God, " +
  "to them who are the called according to his purpose. For whom he did foreknow, he also did " +
  "predestinate to be conformed to the image of his Son, that he might be the firstborn among " +
  "many brethren. Moreover whom he did predestinate, them he also called: and whom he called, " +
  "them he also justified: and whom he justified, them he also glorified. ").repeat(2);

describe("B33 — theme font size governs auto-fit", () => {
  it("renders content that fits at the theme size exactly at the theme size", () => {
    const chunks = autoFitAndSplitSlideText({
      text: "Jesus wept.",
      kind: "scripture",
      theme: theme(96),
      hasHeading: true,
      hasFooter: true,
    });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].referenceFontSizePx).toBe(96);
  });

  it("raises the fitted size when the theme size increases, splitting rather than shrinking deeply", () => {
    const small = autoFitAndSplitSlideText({
      text: LONG,
      kind: "scripture",
      theme: theme(48),
      hasHeading: true,
      hasFooter: true,
    });
    const large = autoFitAndSplitSlideText({
      text: LONG,
      kind: "scripture",
      theme: theme(96),
      hasHeading: true,
      hasFooter: true,
    });
    const maxSize = (c: typeof small) => Math.max(...c.map((k) => k.referenceFontSizePx));
    expect(maxSize(large)).toBeGreaterThan(maxSize(small));
    expect(maxSize(large)).toBeGreaterThanOrEqual(96);
    expect(maxSize(small)).toBeGreaterThanOrEqual(38); // gentle-shrink floor is 80% of the theme size
    // nothing renders below the readable minimum, nothing overflows
    for (const c of [...small, ...large]) {
      expect(c.measurement.fits).toBe(true);
      expect(c.referenceFontSizePx).toBeGreaterThanOrEqual(32);
    }
  });

  it("never shrinks more than 20% below the theme size without splitting", () => {
    const chunks = autoFitAndSplitSlideText({
      text: LONG,
      kind: "scripture",
      theme: theme(60),
      hasHeading: true,
      hasFooter: true,
    });
    const floor = Math.round(60 * 0.8);
    for (const c of chunks) {
      if (chunks.length > 1) expect(c.referenceFontSizePx).toBeGreaterThanOrEqual(32);
      else expect(c.referenceFontSizePx).toBeGreaterThanOrEqual(Math.max(32, floor));
    }
  });

  it("measures the fit box against the theme's own margins", () => {
    const rule = { fontSizePx: 48 } as never;
    const wide = computeUsableSlideArea({ marginXPct: 4 } as never, DEFAULT_OUTPUT_RESOLUTION, false, false);
    const narrow = computeUsableSlideArea({ marginXPct: 15 } as never, DEFAULT_OUTPUT_RESOLUTION, false, false);
    expect(wide.usableWidthPx).toBeGreaterThan(narrow.usableWidthPx);
    void rule;
  });
});
