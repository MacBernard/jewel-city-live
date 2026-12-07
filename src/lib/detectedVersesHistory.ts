import {
  DetectedVerseHistoryItem,
  DetectedVerseStatus,
  VerseDetectionEvent,
} from "../types/domain";

/** Canonical stacking key for a Bible reference (same book/chapter/verse span stacks into one card). */
export function makeVerseRefKey(
  book: string,
  chapter: number,
  verseStart: number,
  verseEnd: number
): string {
  return `${book.trim().toLowerCase()}:${chapter}:${verseStart}-${verseEnd}`;
}

export interface RecordDetectedVerseInput {
  event: VerseDetectionEvent;
  translation: string;
  status: DetectedVerseStatus;
}

/**
 * Records an AI-detected verse into the service's Detected Verses history:
 * - Always keeps cards ordered newest-first.
 * - Repeated detections of the same reference stack into ONE card with an incremented counter
 *   instead of creating duplicate rows.
 * - Updating the status of the exact same `event.id` (e.g., pending -> live/dismissed) updates
 *   status cleanly without double-incrementing `count`.
 * - Approved / auto-projected detections are marked `live`; dismissed ones remain dimmed & recoverable.
 */
export function recordDetectedVerse(
  history: DetectedVerseHistoryItem[],
  input: RecordDetectedVerseInput
): DetectedVerseHistoryItem[] {
  const { event, translation, status } = input;
  const refKey = makeVerseRefKey(event.book, event.chapter, event.verseStart, event.verseEnd);
  const nowIso = event.detectedAt || new Date().toISOString();
  const existingIdx = history.findIndex((item) => item.refKey === refKey);

  if (existingIdx !== -1) {
    const existing = history[existingIdx];
    const isSameEventTransition = Boolean(existing.lastEventId && existing.lastEventId === event.id);
    const nextCount = isSameEventTransition ? existing.count : existing.count + 1;

    // Once approved/auto-projected live in the service, keep `live` if a later repeat is dismissed;
    // if previously dismissed and now approved/auto-projected, upgrade to `live`.
    let nextStatus: DetectedVerseStatus = status;
    if (existing.status === "live" && status !== "live" && !isSameEventTransition) {
      nextStatus = "live";
    }

    const updated: DetectedVerseHistoryItem = {
      ...existing,
      translation: translation || existing.translation,
      pass: event.pass,
      confidence: event.confidence,
      transcriptSnippet: event.transcriptSnippet || existing.transcriptSnippet,
      status: nextStatus,
      count: nextCount,
      lastEventId: event.id,
      lastDetectedAt: isSameEventTransition ? existing.lastDetectedAt : nowIso,
    };

    // Move updated card to the top (newest first) unless it was only a same-event status update in place
    const rest = history.filter((_, idx) => idx !== existingIdx);
    return [updated, ...rest];
  }

  const created: DetectedVerseHistoryItem = {
    id: `dv-${event.id}`,
    refKey,
    book: event.book,
    chapter: event.chapter,
    verseStart: event.verseStart,
    verseEnd: event.verseEnd,
    referenceLabel: event.referenceLabel,
    translation,
    pass: event.pass,
    confidence: event.confidence,
    transcriptSnippet: event.transcriptSnippet,
    status,
    count: 1,
    lastEventId: event.id,
    firstDetectedAt: nowIso,
    lastDetectedAt: nowIso,
  };

  return [created, ...history];
}

/**
 * Marks a history item as `live` (e.g., when an operator recovers a dismissed card by sending it live).
 */
export function markDetectedVerseLive(
  history: DetectedVerseHistoryItem[],
  refKey: string
): DetectedVerseHistoryItem[] {
  const idx = history.findIndex((item) => item.refKey === refKey);
  if (idx === -1) return history;
  const target = history[idx];
  if (target.status === "live") return history;
  const updated: DetectedVerseHistoryItem = {
    ...target,
    status: "live",
  };
  return history.map((item, i) => (i === idx ? updated : item));
}

/**
 * Formats an ISO detection timestamp as compact local booth time (`08:42:15`).
 */
export function formatDetectionTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/**
 * Merges service Detected Verses history into the Sermon Archive's `projectedRefs` list,
 * deduplicating while preserving chronological/newest order and including translation tags.
 */
export function mergeDetectedVersesIntoArchiveRefs(
  existingProjectedRefs: string[],
  detectedVerses: DetectedVerseHistoryItem[]
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  const pushUnique = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(clean);
  };

  for (const r of existingProjectedRefs) {
    pushUnique(r);
  }
  for (const dv of detectedVerses) {
    pushUnique(`${dv.referenceLabel} (${dv.translation})`);
  }

  return merged;
}
