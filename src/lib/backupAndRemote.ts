import {
  AuditLogEntry,
  RemoteCommandPayload,
  Schedule,
  SermonArchive,
  Song,
  ThemeConfig,
} from "../types/domain";

const REMOTE_PIN_KEY = "jcl_v1_remote_pin";

export interface ChurchBackupBundle {
  schemaVersion: 1;
  app: "Jewel City Live" | "Jewel City Presenter";
  exportedAt: string;
  songs: Song[];
  schedules: Schedule[];
  themes: ThemeConfig[];
  sermonArchives: SermonArchive[];
  auditLog: AuditLogEntry[];
}

export function loadRemotePin(): string {
  try {
    return localStorage.getItem(REMOTE_PIN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveRemotePin(pin: string): void {
  try {
    const clean = pin.trim().slice(0, 6);
    if (!clean) localStorage.removeItem(REMOTE_PIN_KEY);
    else localStorage.setItem(REMOTE_PIN_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

/**
 * Verifies an incoming LAN remote command against the configured booth PIN.
 * If no PIN is configured, all commands on the hall Wi-Fi are allowed.
 */
export function verifyRemoteCommandPin(
  payload: RemoteCommandPayload,
  configuredPin: string
): boolean {
  const expected = configuredPin.trim();
  if (!expected) return true;
  return (payload.pin ?? "").trim() === expected;
}

export function buildChurchBackup(data: {
  songs: Song[];
  schedules: Schedule[];
  themes: ThemeConfig[];
  sermonArchives: SermonArchive[];
  auditLog: AuditLogEntry[];
}): ChurchBackupBundle {
  return {
    schemaVersion: 1,
    app: "Jewel City Presenter",
    exportedAt: new Date().toISOString(),
    songs: data.songs,
    schedules: data.schedules,
    themes: data.themes,
    sermonArchives: data.sermonArchives,
    auditLog: data.auditLog,
  };
}

export function parseChurchBackup(rawJson: string): ChurchBackupBundle {
  const parsed = JSON.parse(rawJson) as Partial<ChurchBackupBundle>;
  if (
    (parsed.app !== "Jewel City Live" && parsed.app !== "Jewel City Presenter") ||
    parsed.schemaVersion !== 1 ||
    !Array.isArray(parsed.songs) ||
    !Array.isArray(parsed.schedules) ||
    !Array.isArray(parsed.themes)
  ) {
    throw new Error("Invalid Jewel City Presenter backup file.");
  }
  return {
    schemaVersion: 1,
    app: parsed.app,
    exportedAt: parsed.exportedAt ?? new Date().toISOString(),
    songs: parsed.songs,
    schedules: parsed.schedules,
    themes: parsed.themes,
    sermonArchives: Array.isArray(parsed.sermonArchives) ? parsed.sermonArchives : [],
    auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
  };
}
