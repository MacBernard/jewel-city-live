import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { SlideCanvas } from "../SlideCanvas";
import { JEWEL_CITY_ROYAL_THEME } from "../../lib/storage";
import { RenderedSlide } from "../../types/domain";

const makeSlide = (rule: typeof JEWEL_CITY_ROYAL_THEME.song): RenderedSlide => ({
  id: "t1",
  kind: "song",
  label: "Verse 1",
  heading: "Amazing Grace",
  body: "Amazing grace how sweet the sound",
  footer: "Jewel City • Sunday Service",
  theme: { ...JEWEL_CITY_ROYAL_THEME, song: rule },
});

const order = (html: string, heading: string, body: string, footer: string) => {
  const h = html.indexOf(heading);
  const b = html.indexOf(body);
  const f = html.indexOf(footer);
  return { h, b, f };
};

describe("B28 per-element placement", () => {
  it("renders title above body and footer below body by default", () => {
    const rule = { ...JEWEL_CITY_ROYAL_THEME.song };
    const html = renderToString(
      <SlideCanvas slide={makeSlide(rule)} mode="live" />
    );
    const { h, b, f } = order(
      html,
      "Amazing Grace",
      "Amazing grace how sweet",
      "Jewel City • Sunday Service"
    );
    expect(h).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(h);
    expect(f).toBeGreaterThan(b);
  });

  it("moves the title below the body when headingPlacement is bottom", () => {
    const rule = { ...JEWEL_CITY_ROYAL_THEME.song, headingPlacement: "bottom" as const };
    const html = renderToString(
      <SlideCanvas slide={makeSlide(rule)} mode="live" />
    );
    const { h, b } = order(html, "Amazing Grace", "Amazing grace how sweet", "x");
    expect(b).toBeGreaterThan(-1);
    expect(h).toBeGreaterThan(b);
  });

  it("moves the footer above the body when footerPlacement is top", () => {
    const rule = { ...JEWEL_CITY_ROYAL_THEME.song, footerPlacement: "top" as const };
    const html = renderToString(
      <SlideCanvas slide={makeSlide(rule)} mode="live" />
    );
    const { b, f } = order(html, "x", "Amazing grace how sweet", "Jewel City • Sunday Service");
    expect(f).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(f);
  });
});
