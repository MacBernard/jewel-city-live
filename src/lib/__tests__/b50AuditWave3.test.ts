import { describe, expect, it } from "vitest";
import { parseApiBibleChapterText } from "../apiBibleClient";
import { recordDetectedVerse, makeVerseRefKey, markDetectedVerseLive, mergeDetectedVersesIntoArchiveRefs } from "../detectedVersesHistory";
import { formatDurationHuman, formatSrtTimestamp, countTranscriptWords, buildTranscriptSessionRecord, exportTranscriptAsSrt } from "../transcriptHistory";
import { verifyRemoteCommandPin, parseChurchBackup, buildChurchBackup } from "../backupAndRemote";
import { classifyConnection, listenIdleSeconds, shouldAutoStopListening, connectionStatusLabel } from "../connectionHealth";
import { normalizeWinPathKey, isAbsolutePathLike, validateLibraryMoveDestination, formatBytes, defaultBackupFileForLibrary } from "../librarySettings";
import { classifyMediaKind, toLibraryRelativePath, joinLibraryPath, parseFeedEmbed, isSafeHttpUrl, normalizeMediaAsset, resolveMediaAssetUrl, resolveMediaThumbUrl, defaultFolderForCategory } from "../mediaLibrary";
import { normalizeStrongNumber, parseTaggedText, isGzipBytes } from "../lexiconStore";
import { clampLayout, DEFAULT_OPERATOR_LAYOUT } from "../operatorLayout";

const ev = (id: string, book = "John", chapter = 3, vs = 16, ve = 17) => ({
  id,
  book,
  chapter,
  verseStart: vs,
  verseEnd: ve,
  referenceLabel: `${book} ${chapter}:${vs}-${ve}`,
  pass: "pass_a_offline" as const,
  confidence: 0.96,
  transcriptSnippet: "snippet",
  detectedAt: "2026-12-13T10:00:00.000Z",
});

describe("B50 audit wave 3 — API.Bible chapter parsing", () => {
  it("parses bracketed verse numbers with padding for gaps", () => {
    const out = parseApiBibleChapterText("[1] In the beginning \n[2] And the earth \n[4] God said light");
    expect(out).toEqual(["In the beginning", "And the earth", "", "God said light"]);
  });
  it("parses plain leading verse numbers keyed by real verse number (no positional shift)", () => {
    // verse 3's marker is not detected (starts with a digit-like token); verse 4 must stay at index 3
    const out = parseApiBibleChapterText("1 First words here\n2 Second words here\n3 4 Fourth words here");
    // verse 4 keeps its own slot (the old code shifted it into verse 2's position); an orphan
    // number whose marker is undetectable glues harmlessly to the previous verse's tail
    expect(out).toEqual(["First words here", "Second words here 3", "", "Fourth words here"]);
  });
  it("keeps repeated verse numbers as merged text, not duplicate rows", () => {
    const out = parseApiBibleChapterText("[1] Alpha\n[1] Beta\n[2] Gamma");
    expect(out).toEqual(["Alpha Beta", "Gamma"]);
  });
  it("falls back to a single block when no verse markers exist", () => {
    expect(parseApiBibleChapterText("A single chunk of text")).toEqual(["A single chunk of text"]);
    expect(parseApiBibleChapterText("")).toEqual([]);
  });
});

describe("B50 audit wave 3 — detected verses history", () => {
  it("stacks same-ref detections into one card with an incremented count", () => {
    const first = recordDetectedVerse([], { event: ev("e1"), translation: "KJV", status: "pending" });
    const second = recordDetectedVerse(first, { event: ev("e2"), translation: "KJV", status: "live" });
    expect(second.length).toBe(1);
    expect(second[0].count).toBe(2);
    expect(second[0].status).toBe("live");
    expect(second[0].id).toBe("dv-e1");
  });
  it("same-event status transitions do not double-count", () => {
    const first = recordDetectedVerse([], { event: ev("e1"), translation: "KJV", status: "pending" });
    const second = recordDetectedVerse(first, { event: ev("e1"), translation: "KJV", status: "live" });
    expect(second[0].count).toBe(1);
    expect(second[0].status).toBe("live");
  });
  it("a dismissed repeat never downgrades a card that already went live", () => {
    const first = recordDetectedVerse([], { event: ev("e1"), translation: "KJV", status: "pending" });
    const second = recordDetectedVerse(first, { event: ev("e2"), translation: "KJV", status: "live" });
    const third = recordDetectedVerse(second, { event: ev("e3"), translation: "KJV", status: "dismissed" });
    expect(third[0].status).toBe("live");
    expect(third[0].count).toBe(3);
  });
  it("different refs create separate cards, newest first; recovery marks live in place", () => {
    const one = recordDetectedVerse([], { event: ev("e1", "John", 3, 16, 17), translation: "KJV", status: "pending" });
    const two = recordDetectedVerse(one, { event: ev("e2", "Psalms", 23, 1, 1), translation: "KJV", status: "pending" });
    expect(two.length).toBe(2);
    expect(two[0].book).toBe("Psalms");
    expect(makeVerseRefKey(" John ", 3, 16, 17)).toBe("john:3:16-17");
    const recovered = markDetectedVerseLive(two, "psalms:23:1-1");
    expect(recovered[0].status).toBe("live"); // the card we recovered
    expect(recovered[1].status).toBe("pending"); // untouched
    expect(markDetectedVerseLive(two, "nope")).toBe(two);
  });
  it("merges archive refs without duplicates", () => {
    expect(mergeDetectedVersesIntoArchiveRefs(["John 3:16 (KJV)"], [])).toEqual(["John 3:16 (KJV)"]);
    const merged = mergeDetectedVersesIntoArchiveRefs(["John 3:16 (KJV)"], [
      { ...ev("e1"), referenceLabel: "John 3:16", translation: "KJV" } as never,
    ]);
    expect(merged).toEqual(["John 3:16 (KJV)"]);
  });
});

describe("B50 audit wave 3 — transcript formatting + exports", () => {
  it("formats durations, srt timestamps and word counts", () => {
    expect(formatDurationHuman(3725)).toBe("1h 02m 05s");
    expect(formatDurationHuman(65)).toBe("1m 05s");
    expect(formatDurationHuman(42)).toBe("42s");
    expect(formatDurationHuman(-5)).toBe("0s");
    expect(formatSrtTimestamp(0)).toBe("00:00:00,000");
    expect(formatSrtTimestamp(3_723_456)).toBe("01:02:03,456");
    expect(countTranscriptWords([{ text: "  ", timestampMs: 0 }, { text: "one two  three", timestampMs: 1 }] as never)).toBe(3);
  });
  it("builds a session record with clamped duration", () => {
    const rec = buildTranscriptSessionRecord({ id: "s1", startedAtMs: 1000, endedAtMs: 61000, engine: "whisper", segments: [{ text: "a b", timestampMs: 0, offsetMs: 0 }] as never });
    expect(rec.durationSec).toBe(60);
    expect(rec.wordCount).toBe(2);
    expect(rec.endedAt >= rec.startedAt).toBe(true);
  });
  it("srt cues never overlap and skip empty segments", () => {
    const session = {
      segments: [
        { text: "first cue", offsetMs: 0 },
        { text: "   ", offsetMs: 500 },
        { text: "second cue", offsetMs: 1200 },
        { text: "third cue", offsetMs: 50 },
      ],
    } as never;
    const srt = exportTranscriptAsSrt(session);
    expect(srt).toContain("1\n00:00:00,000 --> ");
    expect(srt).toContain("00:00:01,200 --> ");
    expect(srt).not.toContain("   ");
  });
});

describe("B50 audit wave 3 — backup + remote pin", () => {
  it("pin verification: no pin configured allows all; configured pin must match", () => {
    expect(verifyRemoteCommandPin({ pin: "anything" } as never, "")).toBe(true);
    expect(verifyRemoteCommandPin({ pin: " 1234 " } as never, "1234")).toBe(true);
    expect(verifyRemoteCommandPin({ pin: "9999" } as never, "1234")).toBe(false);
    expect(verifyRemoteCommandPin({} as never, "1234")).toBe(false);
  });
  it("backup round-trip validates shape and rejects foreign files", () => {
    const bundle = buildChurchBackup({ songs: [], schedules: [], themes: [], sermonArchives: [], auditLog: [] });
    const parsed = parseChurchBackup(JSON.stringify(bundle));
    expect(parsed.app).toBe("Jewel City Presenter");
    expect(parsed.schemaVersion).toBe(1);
    expect(() => parseChurchBackup('{"app":"Other"}')).toThrow();
    expect(() => parseChurchBackup('{"app":"Jewel City Presenter","schemaVersion":2,"songs":[],"schedules":[],"themes":[]}')).toThrow();
  });
});

describe("B50 audit wave 3 — connection health + idle timeout", () => {
  it("classifies online/offline/degraded correctly", () => {
    expect(classifyConnection({ browserOnline: false, onlineEngineActive: true, lastOnlineEngineEventAtMs: 1000, now: 2000 })).toBe("offline");
    expect(classifyConnection({ browserOnline: true, onlineEngineActive: true, lastOnlineEngineEventAtMs: 1000, now: 2000 })).toBe("online");
    expect(classifyConnection({ browserOnline: true, onlineEngineActive: true, lastOnlineEngineEventAtMs: 1000, now: 90_000 })).toBe("degraded");
    expect(classifyConnection({ browserOnline: true, onlineEngineActive: true, lastOnlineEngineEventAtMs: null, now: 90_000 })).toBe("online");
    expect(classifyConnection({ browserOnline: true, onlineEngineActive: false, lastOnlineEngineEventAtMs: null, now: 0 })).toBe("online");
    expect(connectionStatusLabel("degraded")).toBe("NO SIGNAL");
  });
  it("idle timeout anchors on last activity, else start", () => {
    expect(listenIdleSeconds(1000, 1000, 61_000)).toBe(60);
    expect(listenIdleSeconds(null, 1000, 31_000)).toBe(30);
    expect(listenIdleSeconds(50_000, 1000, 61_000)).toBe(11);
    expect(shouldAutoStopListening(null, 0, 30 * 60 * 1000)).toBe(true);
    expect(shouldAutoStopListening(1000, 0, 30 * 60 * 1000)).toBe(false);
  });
});

describe("B50 audit wave 3 — library settings", () => {
  it("validates move destinations", () => {
    expect(validateLibraryMoveDestination("C:\\Lib", "C:\\Lib\\Sub")).toMatch(/inside or an ancestor/);
    expect(validateLibraryMoveDestination("C:\\Lib", "C:\\")).toMatch(/ancestor/);
    expect(validateLibraryMoveDestination("C:\\Lib", "c:\\lib")).toMatch(/already your active/);
    expect(validateLibraryMoveDestination("C:\\Lib", "")).toMatch(/Enter a destination/);
    expect(validateLibraryMoveDestination("C:\\Lib", "relative/path")).toMatch(/absolute path/);
    expect(validateLibraryMoveDestination("C:\\Lib", "D:\\Lib2")).toBeNull();
    expect(normalizeWinPathKey("C:/Lib/")).toBe("c:\\lib");
    expect(isAbsolutePathLike("D:\\data")).toBe(true);
    expect(isAbsolutePathLike("data")).toBe(false);
    expect(isAbsolutePathLike("//server/share")).toBe(true);
  });
  it("formats bytes and default backup paths", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(2 * 1024 ** 3)).toBe("2.0 GB");
    // B53: the backup filename carries today's date, so the expectation is computed, not pinned to the day the test was written
    const expectedBackup = `C:\\Lib\\backups\\jewel_city_presenter_backup_${new Date().toISOString().slice(0, 10)}.db`;
    expect(defaultBackupFileForLibrary("C:\\Lib\\")).toBe(expectedBackup);
  });
});

describe("B50 audit wave 3 — media library", () => {
  it("classifies kinds from mime, extension and URL scheme", () => {
    expect(classifyMediaKind("https://youtube.com/watch?v=x")).toBe("feed");
    expect(classifyMediaKind("C:\\lib\\clip.mp4")).toBe("video");
    expect(classifyMediaKind("song.mp3", "audio/mpeg")).toBe("audio");
    expect(classifyMediaKind("doc", "application/pdf")).toBe("document");
    expect(classifyMediaKind("notes.txt", "text/plain")).toBe("document");
    expect(classifyMediaKind("image.PNG")).toBe("image");
    expect(classifyMediaKind("mystery.xyz")).toBe("image");
  });
  it("toLibraryRelativePath strips asset prefixes and rejects unsafe inputs", () => {
    expect(toLibraryRelativePath("C:\\lib\\media\\a.mp4", "C:\\lib")).toBe("media/a.mp4");
    expect(toLibraryRelativePath("https://example.com/x.jpg", null)).toBeNull();
    expect(toLibraryRelativePath("data:image/png;base64,xx", null)).toBeNull();
    expect(toLibraryRelativePath("../escape.mp4", null)).toBeNull();
    expect(toLibraryRelativePath("media/a.mp4", null)).toBe("media/a.mp4");
  });
  it("joinLibraryPath keeps the library's own separator style", () => {
    expect(joinLibraryPath("C:\\lib", "media\\a.mp4")).toBe("C:\\lib\\media\\a.mp4");
    expect(joinLibraryPath("C:\\lib", "media/a.mp4")).toBe("C:\\lib\\media\\a.mp4");
    expect(joinLibraryPath("/opt/lib", "media/a.mp4")).toBe("/opt/lib/media/a.mp4");
    expect(joinLibraryPath("/opt/lib/", "media\\a.mp4")).toBe("/opt/lib/media/a.mp4");
  });
  it("feed parsing and URL safety", () => {
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("https://ok.com")).toBe(true);
    const yt = parseFeedEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", true);
    expect(yt).toMatchObject({ kind: "youtube", youtubeId: "dQw4w9WgXcQ" });
    expect(yt.url).toContain("mute=1");
    expect(parseFeedEmbed("https://x.com/stream.m3u8").kind).toBe("video");
    expect(parseFeedEmbed("https://cam.local/mjpeg").kind).toBe("mjpeg");
    expect(parseFeedEmbed("https://x.com/page").kind).toBe("iframe");
    expect(parseFeedEmbed("javascript:alert(1)")).toEqual({ kind: "iframe", url: "" });
  });
  it("normalizeMediaAsset infers folder and kind and clears src once relative", () => {
    const asset = normalizeMediaAsset({ id: "a1", name: "clip.mp4", kind: "video", src: "C:\\lib\\videos\\clip.mp4", folder: "", tags: undefined } as never, "C:\\lib");
    expect(asset.kind).toBe("video");
    expect(asset.folder).toBe("Videos");
    expect(asset.relativePath).toBeTruthy();
    expect(asset.src).toBe("");
    expect(defaultFolderForCategory("feed")).toBe("Live Feeds");
  });
  it("resolveMediaAssetUrl prefers relativePath and falls back to legacy drive paths", () => {
    const rel = resolveMediaAssetUrl({ id: "a", name: "n", kind: "video", src: "", relativePath: "videos\\v.mp4" } as never, "D:\\lib");
    expect(String(rel)).toContain("D:\\lib\\videos\\v.mp4");
    const legacy = resolveMediaAssetUrl({ id: "a", name: "n", kind: "video", src: "C:\\old\\v.mp4", relativePath: null } as never, null);
    expect(String(legacy)).toContain("C:\\old\\v.mp4");
    expect(resolveMediaAssetUrl({ id: "a", name: "n", kind: "video", src: "", relativePath: null } as never, null)).toBe("");
    const thumb = resolveMediaThumbUrl({ id: "a", name: "n", kind: "video", src: "", relativePath: null, thumbnailRelativePath: null } as never, null);
    expect(thumb).toBeNull();
  });
});

describe("B50 audit wave 3 — lexicon helpers + layout clamps", () => {
  it("normalizes Strong numbers and parses tagged text", () => {
    expect(normalizeStrongNumber("h430")).toBe("H430");
    expect(normalizeStrongNumber("  G0026 ")).toBe("G26");
    expect(normalizeStrongNumber("x26")).toBeNull();
    expect(isGzipBytes(new Uint8Array([0x1f, 0x8b, 0]))).toBe(true);
    expect(isGzipBytes(new Uint8Array([0x7b, 0x22, 0]))).toBe(false);
    const tokens = parseTaggedText("In the beginning God[H430][H853] created[H1254]");
    expect(tokens.map((t) => t.text)).toEqual(["In", "the", "beginning", "God", "created"]);
    expect(tokens[3].refs).toEqual(["H430", "H853"]);
    expect(tokens[4].refs).toEqual(["H1254"]);
  });
  it("clamps layout percentages into their ranges", () => {
    const clamped = clampLayout({ ...DEFAULT_OPERATOR_LAYOUT, leftWidthPct: 5, rightWidthPct: 90, slideGridHeightPct: 99, leftScheduleHeightPct: 10, rightLiveHeightPct: 99, previewViewMode: "bogus" as never, liveViewMode: "list" });
    expect(clamped.leftWidthPct).toBe(15);
    expect(clamped.rightWidthPct).toBe(42);
    expect(clamped.slideGridHeightPct).toBe(72);
    expect(clamped.leftScheduleHeightPct).toBe(28);
    expect(clamped.rightLiveHeightPct).toBe(76);
    expect(clamped.previewViewMode).toBe("grid");
    expect(clamped.liveViewMode).toBe("list");
  });
});
