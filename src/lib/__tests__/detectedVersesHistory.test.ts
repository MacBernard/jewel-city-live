import { describe, expect, it } from "vitest";
import {
  formatDetectionTime,
  makeVerseRefKey,
  markDetectedVerseLive,
  mergeDetectedVersesIntoArchiveRefs,
  recordDetectedVerse,
} from "../detectedVersesHistory";
import { DetectedVerseHistoryItem, VerseDetectionEvent } from "../../types/domain";

function makeEvent(overrides: Partial<VerseDetectionEvent> = {}): VerseDetectionEvent {
  return {
    id: overrides.id ?? "ev-1",
    book: overrides.book ?? "Romans",
    chapter: overrides.chapter ?? 8,
    verseStart: overrides.verseStart ?? 28,
    verseEnd: overrides.verseEnd ?? 28,
    referenceLabel: overrides.referenceLabel ?? "Romans 8:28",
    pass: overrides.pass ?? "pass_a_offline",
    confidence: overrides.confidence ?? 0.96,
    transcriptSnippet: overrides.transcriptSnippet ?? "Turn to Romans chapter 8 verse 28",
    detectedAt: overrides.detectedAt ?? "2026-12-07T08:42:15.000Z",
  };
}

describe("Detected Verses History", () => {
  it("orders newly detected verses newest-first and transitions same event pending -> live/dismissed without double-counting", () => {
    let history: DetectedVerseHistoryItem[] = [];

    const ev1 = makeEvent({ id: "ev-1", book: "Romans", chapter: 8, verseStart: 28, verseEnd: 28, referenceLabel: "Romans 8:28" });
    history = recordDetectedVerse(history, { event: ev1, translation: "KJV", status: "pending" });
    expect(history).toHaveLength(1);
    expect(history[0].count).toBe(1);
    expect(history[0].status).toBe("pending");

    // Operator approves the exact same pending event -> status updates to live, count remains 1
    history = recordDetectedVerse(history, { event: ev1, translation: "KJV", status: "live" });
    expect(history).toHaveLength(1);
    expect(history[0].count).toBe(1);
    expect(history[0].status).toBe("live");

    // Second verse detected & dismissed -> placed at top (newest first), marked dismissed
    const ev2 = makeEvent({
      id: "ev-2",
      book: "John",
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
      referenceLabel: "John 3:16",
      pass: "pass_b2_semantic",
      confidence: 0.89,
      transcriptSnippet: "God so loved the world that he gave his only son",
      detectedAt: "2026-12-07T08:45:00.000Z",
    });
    history = recordDetectedVerse(history, { event: ev2, translation: "WEB", status: "dismissed" });
    expect(history).toHaveLength(2);
    expect(history[0].referenceLabel).toBe("John 3:16");
    expect(history[0].status).toBe("dismissed");
    expect(history[1].referenceLabel).toBe("Romans 8:28");
  });

  it("stacks repeated detections of the same reference into one card with an incremented counter", () => {
    let history: DetectedVerseHistoryItem[] = [];

    history = recordDetectedVerse(history, {
      event: makeEvent({ id: "ev-1", detectedAt: "2026-12-07T08:40:00.000Z" }),
      translation: "KJV",
      status: "live",
    });
    history = recordDetectedVerse(history, {
      event: makeEvent({
        id: "ev-2",
        book: "Psalms",
        chapter: 23,
        verseStart: 1,
        verseEnd: 1,
        referenceLabel: "Psalms 23:1",
        detectedAt: "2026-12-07T08:41:00.000Z",
      }),
      translation: "KJV",
      status: "dismissed",
    });

    // Romans 8:28 detected a second time later in the sermon -> stacks into existing card with count 2 & moves to top
    history = recordDetectedVerse(history, {
      event: makeEvent({
        id: "ev-3",
        transcriptSnippet: "Again in Romans 8:28 all things work together",
        detectedAt: "2026-12-07T08:44:00.000Z",
      }),
      translation: "KJV",
      status: "dismissed",
    });

    expect(history).toHaveLength(2);
    expect(history[0].referenceLabel).toBe("Romans 8:28");
    expect(history[0].count).toBe(2);
    // Previously went live during this service -> retains `live` marker
    expect(history[0].status).toBe("live");
    expect(history[0].transcriptSnippet).toContain("Again in Romans 8:28");

    // Recovering a dismissed card by sending it live upgrades its status cleanly
    const psalmKey = makeVerseRefKey("Psalms", 23, 1, 1);
    history = markDetectedVerseLive(history, psalmKey);
    expect(history[1].status).toBe("live");
  });

  it("merges detected verses into Sermon Archive references cleanly and formats time", () => {
    const history = recordDetectedVerse([], {
      event: makeEvent({ id: "ev-10", referenceLabel: "Romans 8:28" }),
      translation: "KJV",
      status: "live",
    });
    const merged = mergeDetectedVersesIntoArchiveRefs(["John 3:16 (KJV)", "Romans 8:28 (KJV)"], history);
    expect(merged).toEqual(["John 3:16 (KJV)", "Romans 8:28 (KJV)"]);

    const mergedNew = mergeDetectedVersesIntoArchiveRefs(["John 3:16 (KJV)"], history);
    expect(mergedNew).toEqual(["John 3:16 (KJV)", "Romans 8:28 (KJV)"]);

    expect(formatDetectionTime("2026-12-07T08:42:15.000Z")).toMatch(/\d{2}:\d{2}:\d{2}/);
  });
});
