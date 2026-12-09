import { describe, expect, it } from "vitest";
import { resolveSlideTransition } from "../slideAutoFit";
import { JEWEL_CITY_ROYAL_THEME } from "../storage";

describe("resolveSlideTransition", () => {
  it("defaults to a 220ms fade so existing themes behave unchanged", () => {
    expect(resolveSlideTransition(undefined)).toEqual({ kind: "fade", ms: 220 });
    expect(resolveSlideTransition(JEWEL_CITY_ROYAL_THEME.song)).toEqual({ kind: "fade", ms: 220 });
  });

  it("honours none and custom durations, clamping to sane bounds", () => {
    expect(resolveSlideTransition({ transition: "none" } as never)).toEqual({ kind: "none", ms: 0 });
    expect(resolveSlideTransition({ transitionMs: 500 } as never)).toEqual({ kind: "fade", ms: 500 });
    expect(resolveSlideTransition({ transitionMs: 5 } as never).ms).toBe(80);
    expect(resolveSlideTransition({ transitionMs: 9000 } as never).ms).toBe(2000);
  });
});
