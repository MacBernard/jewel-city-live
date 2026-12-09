import { describe, expect, it } from "vitest";
import {
  classifyConnection,
  connectionStatusLabel,
  listenIdleSeconds,
  shouldAutoStopListening,
  LISTEN_IDLE_TIMEOUT_SECONDS,
} from "../connectionHealth";

describe("classifyConnection", () => {
  it("reports offline when the browser has no connection", () => {
    expect(
      classifyConnection({
        browserOnline: false,
        onlineEngineActive: true,
        lastOnlineEngineEventAtMs: null,
        now: 1000,
      }),
    ).toBe("offline");
  });

  it("reports online when an online engine is responding within the window", () => {
    expect(
      classifyConnection({
        browserOnline: true,
        onlineEngineActive: true,
        lastOnlineEngineEventAtMs: 1000,
        now: 61_000,
      }),
    ).toBe("online");
  });

  it("reports degraded when an online engine has gone quiet beyond the window", () => {
    expect(
      classifyConnection({
        browserOnline: true,
        onlineEngineActive: true,
        lastOnlineEngineEventAtMs: 1000,
        now: 62_000,
      }),
    ).toBe("degraded");
  });

  it("ignores engine staleness when the offline engine is selected", () => {
    expect(
      classifyConnection({
        browserOnline: true,
        onlineEngineActive: false,
        lastOnlineEngineEventAtMs: null,
        now: 10_000_000,
      }),
    ).toBe("online");
  });
});

describe("idle timeout", () => {
  it("measures idle time from the last activity, falling back to session start", () => {
    expect(listenIdleSeconds(90_000, 0, 90_000)).toBe(0);
    expect(listenIdleSeconds(null, 0, 120_000)).toBe(120);
  });

  it("auto-stops only after the full timeout", () => {
    expect(
      shouldAutoStopListening(null, 0, (LISTEN_IDLE_TIMEOUT_SECONDS - 1) * 1000),
    ).toBe(false);
    expect(shouldAutoStopListening(null, 0, LISTEN_IDLE_TIMEOUT_SECONDS * 1000)).toBe(true);
  });
});

describe("connectionStatusLabel", () => {
  it("maps statuses to operator labels", () => {
    expect(connectionStatusLabel("online")).toBe("READY");
    expect(connectionStatusLabel("offline")).toBe("OFFLINE");
    expect(connectionStatusLabel("degraded")).toBe("NO SIGNAL");
  });
});
