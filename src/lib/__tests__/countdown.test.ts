import { describe, expect, it } from "vitest";
import { countdownReadout } from "../countdown";

describe("countdownReadout", () => {
  const now = 1_000_000_000;

  it("shows 00:00 at the exact target moment", () => {
    const r = countdownReadout(now, now);
    expect(r.text).toBe("00:00");
    expect(r.expired).toBe(false);
    expect(r.remainingSec).toBe(0);
  });

  it("formats minutes and seconds", () => {
    expect(countdownReadout(now + 5 * 60_000 + 32_000, now).text).toBe("05:32");
  });

  it("includes an hours segment over one hour", () => {
    expect(countdownReadout(now + 3_661_000, now).text).toBe("1:01:01");
  });

  it("marks expired with a negative sign", () => {
    const r = countdownReadout(now - 7_000, now);
    expect(r.expired).toBe(true);
    expect(r.text).toBe("-00:07");
  });

  it("rounds sub-second remainings to the nearest second", () => {
    expect(countdownReadout(now + 500, now).text).toBe("00:01");
    expect(countdownReadout(now + 499, now).text).toBe("00:00");
  });

  it("formats just over an hour into the three-segment form", () => {
    expect(countdownReadout(now + 3_600_000, now).text).toBe("1:00:00");
  });
});
