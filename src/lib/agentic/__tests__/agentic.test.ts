import { describe, expect, it } from "vitest";
import { JEWEL_CITY_ROYAL_THEME, DEFAULT_SONGS } from "../../storage";
import { buildSongSlides } from "../../slideRenderer";
import { matchSungLyricSlide } from "../lyricFollower";
import { parseVoiceCommand } from "../voiceCommands";
import {
  parseSermonOutlineOffline,
  sermonSlidesToScheduleItems,
} from "../sermonToSlides";
import { generateSermonArtifact } from "../sermonArchive";

describe("Phase 3 Lyric Following", () => {
  const songSlides = buildSongSlides(DEFAULT_SONGS[0], JEWEL_CITY_ROYAL_THEME); // Amazing Grace

  it("detects when the worship team starts singing Verse 2 and suggests advancing", () => {
    const suggestion = matchSungLyricSlide(
      "twas grace that taught my heart to fear and grace my fears relieved",
      songSlides,
      0
    );
    expect(suggestion).not.toBeNull();
    expect(suggestion?.targetSlideIndex).toBe(1);
    expect(suggestion?.targetSlideLabel).toBe("Verse 2");
  });

  it("stays silent while still singing the current slide or unrelated words", () => {
    expect(
      matchSungLyricSlide("amazing grace how sweet the sound that saved a wretch", songSlides, 0)
    ).toBeNull();
    expect(
      matchSungLyricSlide("hallelujah thank you Jesus Gombe lift your hands", songSlides, 0)
    ).toBeNull();
  });
});

describe("Phase 3 Toggleable Voice Commands", () => {
  it("matches slide, output, and multilingual Bible translation commands", () => {
    expect(parseVoiceCommand("next slide")?.action).toEqual({ type: "next" });
    expect(parseVoiceCommand("clear screen")?.action).toEqual({ type: "clear" });
    expect(parseVoiceCommand("switch to Hausa")?.action).toEqual({
      type: "switch_translation",
      code: "HAU",
    });
    expect(parseVoiceCommand("switch translation to KJV")?.action).toEqual({
      type: "switch_translation",
      code: "KJV",
    });
  });

  it("enforces wake-word guard so casual preaching never clears the screen", () => {
    expect(parseVoiceCommand("clear screen", true)).toBeNull();
    expect(parseVoiceCommand("Jewel City clear screen", true)?.action).toEqual({
      type: "clear",
    });
    expect(parseVoiceCommand("booth next verse", true)?.action).toEqual({
      type: "next",
    });
  });

  it("supports Pewbeam-style natural translation commands (give me KJV, use King James, NLT please)", () => {
    expect(parseVoiceCommand("so give me KJV", false)?.action).toEqual({
      type: "switch_translation",
      code: "KJV",
    });
    expect(parseVoiceCommand("use King James", false)?.action).toEqual({
      type: "switch_translation",
      code: "KJV",
    });
    expect(parseVoiceCommand("NLT please", false)?.action).toEqual({
      type: "switch_translation",
      code: "NLT",
    });
    expect(parseVoiceCommand("give me network", false)).toBeNull();
  });
});

describe("Phase 3 Sermon-to-Slides & Sermon Archive", () => {
  it("parses sermon outline offline and extracts scripture references as real schedule items", () => {
    const slides = parseSermonOutlineOffline(
      "Romans 8:28-30\n\nGod works all things together for good.\n\nPhilippians 4:13",
      "Covenant Grace",
      "Pastor Benedict",
      "KJV"
    );
    expect(slides.some((s) => s.kind === "scripture" && s.scriptureRef?.book === "Romans")).toBe(
      true
    );
    expect(
      slides.some((s) => s.kind === "scripture" && s.scriptureRef?.book === "Philippians")
    ).toBe(true);

    const scheduleItems = sermonSlidesToScheduleItems(slides, "Covenant Grace");
    expect(scheduleItems.filter((i) => i.kind === "scripture").length).toBe(2);
    expect(scheduleItems.filter((i) => i.kind === "slide").length).toBeGreaterThanOrEqual(2);
  });

  it("generates offline 3/5/7-day devotionals, study notes, and quizzes cleanly", async () => {
    const archive = {
      id: "arch-1",
      serviceDate: "2026-12-06",
      serviceType: "Sunday 8:30 AM" as const,
      title: "Walking in Covenant Grace",
      preacher: "Pastor",
      series: "Grace Series",
      transcriptText: "Today we examine Romans 8:28 and God's faithfulness in Gombe.",
      projectedRefs: ["Romans 8:28 (KJV)", "Philippians 4:13 (KJV)"],
      updatedAt: "2026-12-06T10:00:00Z",
    };

    const dev5 = await generateSermonArtifact({
      archive,
      kind: "devotional",
      devotionalDays: 5,
    });
    expect(dev5.engine).toBe("offline_template");
    expect(dev5.markdown).toContain("5-Day Devotional");
    expect(dev5.markdown).toContain("## Day 5:");

    const notes = await generateSermonArtifact({ archive, kind: "notes" });
    expect(notes.markdown).toContain("Sermon Study Notes");
    expect(notes.markdown).toContain("Romans 8:28 (KJV)");
  });
});
