import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  renderRichSlideText,
  stripRichMarkup,
  wrapSelectionWithMarkup,
} from "../richText";
import {
  applyStyleOverridesToTheme,
  DEFAULT_THEME_ASSIGNMENTS,
  renderScheduleItemSlides,
} from "../slideRenderer";
import { DEFAULT_THEMES, JEWEL_CITY_ROYAL_THEME } from "../storage";
import { ScheduleItem, Song, ThemeAssignments } from "../../types/domain";
import { tauriWhisperDiagnosticsProbe } from "../tauriBridge";
import { describeSignalHealth } from "../pipeline/audioCapture";

const EMPTY_ASSIGNMENTS: ThemeAssignments = { ...DEFAULT_THEME_ASSIGNMENTS };

describe("Rich text slide formatting (EasyWorship Slide Editor)", () => {
  it("wraps selected words with bold, underline, color, and size tags", () => {
    const base = "Welcome to Jewel City Church";
    const bold = wrapSelectionWithMarkup(base, 11, 21, "**", "**");
    expect(bold.nextText).toBe("Welcome to **Jewel City** Church");

    const colored = wrapSelectionWithMarkup(base, 11, 21, "[color=#D4AF37]", "[/color]");
    expect(colored.nextText).toBe("Welcome to [color=#D4AF37]Jewel City[/color] Church");
  });

  it("strips rich markup cleanly for character-length auto-sizing", () => {
    const raw = "Praise **God** __forever__ [color=#D4AF37][size=1.4]Amen![/size][/color]";
    expect(stripRichMarkup(raw)).toBe("Praise God forever Amen!");
  });

  it("renders valid formatting tags safely to React elements and blocks invalid color injection", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        "div",
        null,
        renderRichSlideText(
          "He is **Risen** __Indeed__ [color=#D4AF37]Hallelujah[/color] [size=1.5]Amen[/size]"
        )
      )
    );
    expect(html).toContain("<strong");
    expect(html).toContain("Risen");
    expect(html).toContain("underline");
    expect(html).toContain("Indeed");
    expect(html).toContain("color:#D4AF37");
    expect(html).toContain("font-size:1.5em");

    const xssHtml = renderToStaticMarkup(
      React.createElement(
        "div",
        null,
        renderRichSlideText("[color=red;background:url(javascript:alert(1))]<script>x</script>[/color]")
      )
    );
    expect(xssHtml).not.toContain("<script>");
    expect(xssHtml).not.toContain("javascript:");
  });
});

describe("EasyWorship per-item & per-section style overrides (non-destructive)", () => {
  it("applies item and section overrides without mutating the base theme", () => {
    const baseSnapshot = JSON.stringify(JEWEL_CITY_ROYAL_THEME);
    const merged = applyStyleOverridesToTheme(
      JEWEL_CITY_ROYAL_THEME,
      "slide",
      {
        fontFamily: "Georgia, serif",
        fontSizePx: 64,
        textColor: "#FFFFFF",
        align: "left",
        verticalAlign: "top",
        backgroundKind: "solid",
        backgroundColorStart: "#0B1120",
      },
      {
        textColor: "#7DD3FC",
        align: "right",
      }
    );

    expect(merged.slide.fontFamily).toBe("Georgia, serif");
    expect(merged.slide.fontSizePx).toBe(64);
    expect(merged.slide.textColor).toBe("#7DD3FC");
    expect(merged.slide.align).toBe("right");
    expect(merged.slide.verticalAlign).toBe("top");
    expect(merged.background.kind).toBe("solid");
    expect(merged.background.colorStart).toBe("#0B1120");

    // Base theme stays completely untouched
    expect(JSON.stringify(JEWEL_CITY_ROYAL_THEME)).toBe(baseSnapshot);
  });

  it("renders non-destructive schedule song overrides without touching master song library", () => {
    const masterSong: Song = {
      id: "song-1",
      title: "Way Maker",
      author: "Sinach",
      copyright: "Integrity Music",
      tags: ["worship"],
      sections: [
        { id: "s1", label: "Verse 1", lines: "You are here moving in our midst" },
        { id: "s2", label: "Chorus", lines: "Way maker, miracle worker" },
      ],
      updatedAt: new Date().toISOString(),
    };

    const scheduleItem: ScheduleItem = {
      id: "item-1",
      kind: "song",
      title: "Way Maker (Sunday Acoustic)",
      songId: "song-1",
      styleOverride: { textColor: "#FFFFFF", align: "left" },
      customSongSections: [
        {
          id: "s1",
          label: "Verse 1",
          lines: "You are here moving in our midst (Edited for Sunday)",
          styleOverride: { fontSizePx: 72 },
        },
        {
          id: "s2",
          label: "Bridge",
          lines: "Even when I don't see it You're working",
          styleOverride: { textColor: "#D4AF37" },
        },
      ],
    };

    const slides = renderScheduleItemSlides(
      scheduleItem,
      [masterSong],
      [],
      DEFAULT_THEMES,
      EMPTY_ASSIGNMENTS,
      null
    );

    expect(slides).toHaveLength(2);
    expect(slides[0].body).toContain("(Edited for Sunday)");
    expect(slides[0].theme.song.fontSizePx).toBe(72);
    expect(slides[0].theme.song.align).toBe("left");
    expect(slides[1].label).toBe("Bridge");
    expect(slides[1].theme.song.textColor).toBe("#D4AF37");
    // Master song untouched
    expect(masterSong.sections[0].lines).toBe("You are here moving in our midst");
  });

  it("renders presentation multi-slide items including image slides", () => {
    const presItem: ScheduleItem = {
      id: "pres-1",
      kind: "slide",
      title: "Sunday Announcements",
      subtitle: "Presentation Deck",
      customSlides: [
        { id: "p1", heading: "WELCOME", body: "**Good Morning!**" },
        { id: "p2", body: "", mediaSrc: "blob:slide-2", mediaKind: "image" },
      ],
    };

    const slides = renderScheduleItemSlides(
      presItem,
      [],
      [],
      DEFAULT_THEMES,
      EMPTY_ASSIGNMENTS,
      null
    );
    expect(slides).toHaveLength(2);
    expect(slides[0].kind).toBe("slide");
    expect(slides[1].kind).toBe("media");
    expect(slides[1].mediaSrc).toBe("blob:slide-2");
  });
});

describe("Whisper worker diagnostics probe & honest signal health (Bugs 12, 13.1, 13.2)", () => {
  it("returns explicit feature, worker instance ID, active worker model, raw/gated counters, and adaptive VAD metadata", async () => {
    const diag = await tauriWhisperDiagnosticsProbe("medium.en");
    expect(diag.modelId).toBe("medium.en");
    expect(diag.workerInstanceId).toBeNull();
    expect(diag.activeWorkerModelId).toBeNull();
    expect(diag.workerActive).toBe(false);
    expect(diag.chunksRawPerSec).toBe(0);
    expect(diag.chunksGatedPerSec).toBe(0);
    expect(diag.vadThresholdDb).toBeLessThan(0);
    expect(diag.calibrationWarning).toBeNull();
    expect(diag.utterancesDroppedSilence).toBe(0);
    expect(diag.transcriptTopic).toBe("pipeline://transcript");
    expect(diag.activeCargoFeatures).toBeTruthy();
    expect(diag.modelPath).toContain("ggml-medium.en.bin");
  });

  it("Official Diamond Logo ICO contains all 6 required Windows resolutions (16, 32, 48, 64, 128, 256 px)", async () => {
    const fsMod = (await import(/* @vite-ignore */ "node:" + "fs")) as {
      readFileSync: (p: URL) => Uint8Array;
    };
    const icoBytes = fsMod.readFileSync(
      new URL("../../../src-tauri/icons/icon.ico", import.meta.url)
    );
    const view = new DataView(icoBytes.buffer, icoBytes.byteOffset, icoBytes.byteLength);
    expect(view.getUint16(0, true)).toBe(0); // reserved
    expect(view.getUint16(2, true)).toBe(1); // type = ICO
    const count = view.getUint16(4, true);
    expect(count).toBe(6);

    const sizes: number[] = [];
    for (let i = 0; i < count; i++) {
      const w = icoBytes[6 + i * 16];
      sizes.push(w === 0 ? 256 : w);
    }
    expect(sizes).toEqual([16, 32, 48, 64, 128, 256]);
  });

  it("Bug 13.1: labels audio below the adaptive voice gate as 'Too quiet for the voice gate', never GOOD", () => {
    const quiet = describeSignalHealth({
      deviceName: "USB Mixer",
      rmsDb: -42,
      peakDb: -35,
      status: "below_gate",
      speechActive: false,
      vadThresholdDb: -38,
      noiseFloorDb: -44,
    });
    expect(quiet.isBelowGate).toBe(true);
    expect(quiet.shortBadge).toBe("TOO QUIET FOR GATE");
    expect(quiet.hint).toContain("Too quiet for the voice gate");
    expect(quiet.hint).toContain("raise gain or feed louder");

    const loud = describeSignalHealth({
      deviceName: "USB Mixer",
      rmsDb: -28,
      peakDb: -18,
      status: "good",
      speechActive: true,
      vadThresholdDb: -38,
      noiseFloorDb: -44,
    });
    expect(loud.isBelowGate).toBe(false);
    expect(loud.shortBadge).toBe("SPEECH");
    expect(loud.hint).toBeNull();
  });
});
