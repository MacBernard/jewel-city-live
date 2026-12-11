import {
  DailyTranscriptFile,
  TranscriptDaySummary,
  TranscriptHistorySegment,
  TranscriptSessionRecord,
} from "../types/domain";
import {
  isTauriRuntime,
  tauriTranscriptListDays,
  tauriTranscriptLoadDay,
  tauriTranscriptUpsertSession,
} from "./tauriBridge";

const BROWSER_STORAGE_KEY = "jcl_v1_daily_transcripts";

export function formatLocalDateKey(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function formatDurationHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${secs}s`;
}

export function formatClockTime(timestampMs: number): string {
  const d = new Date(timestampMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const hrs = Math.floor(clamped / 3_600_000);
  const mins = Math.floor((clamped % 3_600_000) / 60_000);
  const secs = Math.floor((clamped % 60_000) / 1_000);
  const millis = clamped % 1_000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(
    2,
    "0"
  )},${String(millis).padStart(3, "0")}`;
}

export function countTranscriptWords(segments: TranscriptHistorySegment[]): number {
  let words = 0;
  for (const seg of segments) {
    const clean = seg.text.trim();
    if (!clean) continue;
    words += clean.split(/\s+/).length;
  }
  return words;
}

export function buildSessionSummaryLine(params: {
  startedAt: string;
  durationSec: number;
  wordCount: number;
  engine: string;
}): string {
  const startDate = new Date(params.startedAt);
  const startStr = Number.isNaN(startDate.getTime())
    ? params.startedAt
    : `${formatLocalDateKey(startDate)} ${String(startDate.getHours()).padStart(2, "0")}:${String(
        startDate.getMinutes()
      ).padStart(2, "0")}`;
  return `${startStr} • ${formatDurationHuman(params.durationSec)} • ${params.wordCount.toLocaleString()} words • ${params.engine}`;
}

export function buildTranscriptSessionRecord(params: {
  id: string;
  startedAtMs: number;
  endedAtMs: number;
  engine: string;
  segments: TranscriptHistorySegment[];
}): TranscriptSessionRecord {
  const startedAt = new Date(params.startedAtMs).toISOString();
  const endedAt = new Date(Math.max(params.startedAtMs, params.endedAtMs)).toISOString();
  const date = formatLocalDateKey(new Date(params.startedAtMs));
  const durationSec = Math.max(
    0,
    Math.round((Math.max(params.startedAtMs, params.endedAtMs) - params.startedAtMs) / 1000)
  );
  const wordCount = countTranscriptWords(params.segments);
  const summaryLine = buildSessionSummaryLine({
    startedAt,
    durationSec,
    wordCount,
    engine: params.engine,
  });
  return {
    id: params.id,
    date,
    startedAt,
    endedAt,
    durationSec,
    wordCount,
    engine: params.engine,
    summaryLine,
    segments: params.segments,
  };
}

/**
 * Exports a session (or full service day) as clean timestamped plain text (.txt)
 * including the session summary header line.
 */
export function exportTranscriptAsTxt(
  daily: DailyTranscriptFile,
  sessionId?: string
): string {
  const sessions = sessionId
    ? daily.sessions.filter((s) => s.id === sessionId)
    : daily.sessions;
  const blocks: string[] = [
    `JEWEL CITY CHURCH — SERVICE TRANSCRIPT (${daily.date})`,
    "=".repeat(64),
  ];

  sessions.forEach((sess, idx) => {
    blocks.push("");
    blocks.push(`Session ${idx + 1}: ${sess.summaryLine}`);
    blocks.push("-".repeat(64));
    for (const seg of sess.segments) {
      blocks.push(`[${formatClockTime(seg.timestampMs)}] ${seg.text.trim()}`);
    }
  });

  return `${blocks.join("\n")}\n`;
}

/**
 * Exports a session (or full service day) as structured Markdown (.md)
 * ready for church sermon-note / media team workflows.
 */
export function exportTranscriptAsMarkdown(
  daily: DailyTranscriptFile,
  sessionId?: string
): string {
  const sessions = sessionId
    ? daily.sessions.filter((s) => s.id === sessionId)
    : daily.sessions;
  const lines: string[] = [
    `# Jewel City Church — Service Transcript (${daily.date})`,
    "",
  ];

  sessions.forEach((sess, idx) => {
    lines.push(`## Session ${idx + 1}`);
    lines.push(`> **Summary:** ${sess.summaryLine}`);
    lines.push("");
    for (const seg of sess.segments) {
      lines.push(`- **\`${formatClockTime(seg.timestampMs)}\`** ${seg.text.trim()}`);
    }
    lines.push("");
  });

  return lines.join("\n");
}

/**
 * Exports a Listen session as standard SubRip (.srt) subtitle cues with real segment timestamps.
 */
export function exportTranscriptAsSrt(session: TranscriptSessionRecord): string {
  const cues: string[] = [];
  const segs = session.segments.filter((s) => s.text.trim().length > 0);
  for (let i = 0; i < segs.length; i++) {
    const cur = segs[i];
    const next = segs[i + 1];
    const startMs = Math.max(0, cur.offsetMs);
    const wordEstimateMs = Math.max(2000, Math.min(8000, cur.text.trim().split(/\s+/).length * 420));
    const endMs = next
      ? Math.max(startMs + 800, Math.min(startMs + wordEstimateMs, next.offsetMs))
      : startMs + wordEstimateMs;
    cues.push(
      `${i + 1}\n${formatSrtTimestamp(startMs)} --> ${formatSrtTimestamp(endMs)}\n${cur.text.trim()}\n`
    );
  }
  return cues.join("\n");
}

// === Browser localStorage fallback (used only when running outside Tauri .exe) ===
function readBrowserStore(): Record<string, DailyTranscriptFile> {
  try {
    const raw = localStorage.getItem(BROWSER_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, DailyTranscriptFile>;
  } catch {
    return {};
  }
}

function writeBrowserStore(map: Record<string, DailyTranscriptFile>): void {
  try {
    localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota issues in browser preview
  }
}

export async function persistTranscriptSession(
  session: TranscriptSessionRecord
): Promise<TranscriptDaySummary> {
  if (isTauriRuntime()) {
    const res = await tauriTranscriptUpsertSession(session);
    if (res) return res;
  }

  const store = readBrowserStore();
  const existing = store[session.date] ?? {
    date: session.date,
    updatedAt: new Date().toISOString(),
    sessions: [],
  };
  const idx = existing.sessions.findIndex((s) => s.id === session.id);
  const nextSessions =
    idx >= 0
      ? existing.sessions.map((s, i) => (i === idx ? session : s))
      : [...existing.sessions, session];

  const updated: DailyTranscriptFile = {
    date: session.date,
    updatedAt: new Date().toISOString(),
    sessions: nextSessions,
  };
  store[session.date] = updated;
  writeBrowserStore(store);

  return {
    date: updated.date,
    sessionCount: updated.sessions.length,
    totalWords: updated.sessions.reduce((acc, s) => acc + s.wordCount, 0),
    totalDurationSec: updated.sessions.reduce((acc, s) => acc + s.durationSec, 0),
    updatedAt: updated.updatedAt,
    filePath: `Documents\\Jewel City Presenter\\transcripts\\${updated.date}.json`,
  };
}

export async function listTranscriptDays(): Promise<TranscriptDaySummary[]> {
  if (isTauriRuntime()) {
    const res = await tauriTranscriptListDays();
    if (res) return res;
  }

  const store = readBrowserStore();
  return Object.values(store)
    .map((day) => ({
      date: day.date,
      sessionCount: day.sessions.length,
      totalWords: day.sessions.reduce((acc, s) => acc + s.wordCount, 0),
      totalDurationSec: day.sessions.reduce((acc, s) => acc + s.durationSec, 0),
      updatedAt: day.updatedAt,
      filePath: `Documents\\Jewel City Presenter\\transcripts\\${day.date}.json`,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function loadTranscriptDay(date: string): Promise<DailyTranscriptFile | null> {
  if (isTauriRuntime()) {
    return tauriTranscriptLoadDay(date);
  }
  const store = readBrowserStore();
  return store[date] ?? null;
}
