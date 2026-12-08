import { describe, expect, it } from "vitest";
import {
  buildChurchBackup,
  parseChurchBackup,
  verifyRemoteCommandPin,
} from "../backupAndRemote";
import { DEFAULT_SCHEDULES, DEFAULT_SONGS, DEFAULT_THEMES } from "../storage";

describe("Phase 4 Phone Remote PIN & Church Backup", () => {
  it("verifies remote command PIN accurately", () => {
    expect(verifyRemoteCommandPin({ command: "next" }, "")).toBe(true);
    expect(verifyRemoteCommandPin({ command: "next" }, "2026")).toBe(false);
    expect(verifyRemoteCommandPin({ command: "next", pin: "1234" }, "2026")).toBe(false);
    expect(verifyRemoteCommandPin({ command: "next", pin: "2026" }, "2026")).toBe(true);
  });

  it("round-trips a full church backup bundle and rejects invalid JSON payloads", () => {
    const bundle = buildChurchBackup({
      songs: DEFAULT_SONGS,
      schedules: DEFAULT_SCHEDULES,
      themes: DEFAULT_THEMES,
      sermonArchives: [],
      auditLog: [],
    });

    const restored = parseChurchBackup(JSON.stringify(bundle));
    expect(restored.app).toBe("Jewel City Presenter");
    expect(restored.songs.length).toBe(DEFAULT_SONGS.length);
    expect(restored.schedules.length).toBe(DEFAULT_SCHEDULES.length);
    expect(restored.themes.length).toBe(DEFAULT_THEMES.length);

    expect(() => parseChurchBackup(JSON.stringify({ app: "Other", schemaVersion: 1 }))).toThrow(
      "Invalid Jewel City Presenter backup file."
    );
  });
});
