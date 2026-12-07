import { describe, it, expect } from "vitest";
import {
  decodeEw7RtfToPlain,
  parseEw7RtfLyrics,
  normalizeSongTitleKey,
  buildMigrationReportMarkdown,
  EwDryRunReport,
} from "../ewImporter";

describe("EasyWorship 7 Migration Importer (PRD v1.4)", () => {
  it("parses EW2009-migrated RTF with explicit Chorus/Verse headers and blank \\par separators", () => {
    const ew2009Rtf =
      "{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red255\\green255\\blue255;}\\pard\\cf1 " +
      "Chorus 1\\par " +
      "A heart like Thine, O Lord\\par " +
      "Is all I ask of Thee\\par\\par " +
      "Verse 1\\par " +
      "Take my life and let it be\\par " +
      "Consecrated Lord to Thee\\par}";

    const parsed = parseEw7RtfLyrics(ew2009Rtf, "ew-1");
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.sections[0].label).toBe("Chorus 1");
    expect(parsed.sections[0].lines).toBe(
      "A heart like Thine, O Lord\nIs all I ask of Thee"
    );
    expect(parsed.sections[1].label).toBe("Verse 1");
    expect(parsed.sections[1].lines).toBe(
      "Take my life and let it be\nConsecrated Lord to Thee"
    );
    expect(parsed.sequence).toEqual(["Chorus 1", "Verse 1"]);
  });

  it("parses EW7-native RTF with \\sdslidemarker breaks and strips ignorable destinations cleanly", () => {
    const ew7Rtf =
      "{\\rtf1\\ansi\\uc1{\\fonttbl{\\f0 Calibri;}}" +
      "{\\*\\sdfsreal 60}{\\*\\sdfsdef 60}{\\*\\sdasfactor 1}" +
      "\\pard Praise the Lord all ye nations\\par Clap your hands\\par" +
      "\\sdslidemarker " +
      "{\\*\\sdfsreal 54}Bridge\\par Hallelujah to the King\\par Forever He reigns\\par}";

    const decoded = decodeEw7RtfToPlain(ew7Rtf);
    expect(decoded).not.toContain("sdfsreal");
    expect(decoded).not.toContain("sdfsdef");
    expect(decoded).not.toContain("sdasfactor");
    expect(decoded).not.toContain("60");
    expect(decoded).not.toContain("54");

    const parsed = parseEw7RtfLyrics(ew7Rtf, "ew-970");
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.sections[0].label).toBe("Verse 1");
    expect(parsed.sections[0].lines).toBe(
      "Praise the Lord all ye nations\nClap your hands"
    );
    expect(parsed.sections[1].label).toBe("Bridge");
    expect(parsed.sections[1].lines).toBe(
      "Hallelujah to the King\nForever He reigns"
    );
    expect(parsed.sequence).toEqual(["Verse 1", "Bridge"]);
  });

  it("decodes Windows-1252 hex escapes and Unicode \\uN? escapes accurately", () => {
    const rtf =
      "{\\rtf1\\ansi\\uc1\\pard It\\'92s \\'93Amazing Grace\\'94 \\u8212? Forever\\par}";
    const plain = decodeEw7RtfToPlain(rtf).trim();
    expect(plain).toBe("It’s “Amazing Grace” — Forever");
  });

  it("terminates immediately on malformed or hostile RTF inputs without ever hanging", () => {
    const malformedCases = [
      "{\\rtf1\\uc999999999\\u65\\",
      "{\\rtf1" + "{".repeat(500) + "Hello" + "}".repeat(10),
      "{\\rtf1\\'",
      "{\\rtf1\\pard\\u-1\\'zz\\par\\",
    ];
    for (const bad of malformedCases) {
      const start = performance.now();
      const out = decodeEw7RtfToPlain(bad);
      expect(typeof out).toBe("string");
      expect(performance.now() - start).toBeLessThan(100);
    }
  });

  it("normalizes song titles consistently for duplicate-title skipping", () => {
    expect(normalizeSongTitleKey("  Amazing   Grace  ")).toBe("amazing grace");
    expect(normalizeSongTitleKey("AMAZING GRACE")).toBe(
      normalizeSongTitleKey("Amazing Grace")
    );
  });

  it("builds a complete Markdown Manual Follow-Up report excluding Bible extraction", () => {
    const report: EwDryRunReport = {
      sourceDir: "C:\\Users\\Public\\Documents\\Softouch\\Easyworship\\JCC",
      ewProcessRunning: false,
      dbVersion: "7.4.1.3 / 6.5.1.0",
      totalSongsInDb: 970,
      songsToImport: 940,
      songsDuplicateSkipped: 30,
      songSamples: [],
      skippedDuplicates: [
        { title: "Way Maker", reason: "Duplicate title inside EasyWorship Songs.db" },
      ],
      mediaTotal: 72,
      mediaImages: 62,
      mediaVideos: 10,
      mediaLegacyWmvCount: 5,
      mediaMissingCount: 0,
      mediaItems: [
        {
          rowid: "1",
          title: "Countdown",
          kind: "video",
          filename: "countdown.wmv",
          sourcePath: "C:\\ew\\Resources\\Videos\\countdown.wmv",
          extension: ".wmv",
          sizeBytes: 5 * 1024 * 1024,
          width: 1280,
          height: 720,
          exists: true,
          legacyWmv: true,
        },
      ],
      presentationsTotal: 25,
      presentationsPptxImportable: 0,
      presentationsManualFollowUp: 25,
      presentations: [
        {
          rowid: "1",
          presentationId: "10",
          title: "BUY A CHAIR FOR THE LORD",
          kind: "ew_internal_ewpx",
          sourcePath: "C:\\ew\\Resources\\Presentations\\OFFERING.ewpx",
          slideCount: 1,
          importable: false,
          manualFollowUpReason: "EasyWorship internal .ewpx package (no original .pptx present)",
        },
      ],
      warnings: [],
    };

    const md = buildMigrationReportMarkdown(report);
    expect(md).toContain("EasyWorship Bible texts were intentionally NOT extracted");
    expect(md).toContain("BUY A CHAIR FOR THE LORD");
    expect(md).toContain("countdown.wmv");
    expect(md).toContain("**Way Maker**");
    expect(md).toContain("940");
  });
});
