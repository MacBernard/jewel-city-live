import { Song, SongSection } from "../types/domain";

export const DEFAULT_EW7_DATA_PATH =
  "C:\\Users\\Public\\Documents\\Softouch\\Easyworship\\JCC";

export interface EwScanProgressEvent {
  phase: string;
  currentTarget: string;
  songsFound: number;
  mediaFound: number;
  presentationsFound: number;
  elapsedMs: number;
  message: string;
  logPath: string;
}

export interface EwParsedSongPreview {
  rowid: string;
  title: string;
  author: string;
  copyright: string;
  tags: string[];
  sections: SongSection[];
  sequence: string[];
  duplicateSkipped: boolean;
  skipReason?: string;
}

export interface EwMediaPreviewItem {
  rowid: string;
  title: string;
  kind: "image" | "video";
  filename: string;
  sourcePath: string;
  extension: string;
  sizeBytes: number;
  width: number;
  height: number;
  exists: boolean;
  legacyWmv: boolean;
}

export interface EwPresentationPreviewItem {
  rowid: string;
  presentationId: string;
  title: string;
  kind: "pptx" | "ew_internal_db" | "ew_internal_ewpx";
  sourcePath?: string;
  slideCount: number;
  importable: boolean;
  manualFollowUpReason?: string;
}

export interface EwDryRunReport {
  sourceDir: string;
  ewProcessRunning: boolean;
  dbVersion: string;
  totalSongsInDb: number;
  songsToImport: number;
  songsDuplicateSkipped: number;
  songSamples: EwParsedSongPreview[];
  skippedDuplicates: { title: string; reason: string }[];
  mediaTotal: number;
  mediaImages: number;
  mediaVideos: number;
  mediaLegacyWmvCount: number;
  mediaMissingCount: number;
  mediaItems: EwMediaPreviewItem[];
  presentationsTotal: number;
  presentationsPptxImportable: number;
  presentationsManualFollowUp: number;
  presentations: EwPresentationPreviewItem[];
  warnings: string[];
  logPath?: string;
  elapsedMs?: number;
}

export interface EwExecuteImportResult {
  songsImported: Song[];
  songsSkippedCount: number;
  mediaImportedCount: number;
  mediaCopiedDir: string;
  mediaAssets: {
    id: string;
    name: string;
    folder: string;
    kind: "image" | "video";
    filePath: string;
    thumbnailPath?: string;
    legacyWmv: boolean;
  }[];
  pptxSlidesImportedCount: number;
  manualFollowUpItems: EwPresentationPreviewItem[];
  reportMarkdown: string;
  logPath?: string;
}

// Windows-1252 high-byte lookup (0x80..0x9F) for EasyWorship RTF \'xx hex escapes
const CP1252_MAP: Record<number, string> = {
  0x80: "€",
  0x82: "‚",
  0x83: "ƒ",
  0x84: "„",
  0x85: "…",
  0x86: "†",
  0x87: "‡",
  0x88: "ˆ",
  0x89: "‰",
  0x8a: "Š",
  0x8b: "‹",
  0x8c: "Œ",
  0x8e: "Ž",
  0x91: "‘",
  0x92: "’",
  0x93: "“",
  0x94: "”",
  0x95: "•",
  0x96: "–",
  0x97: "—",
  0x98: "˜",
  0x99: "™",
  0x9a: "š",
  0x9b: "›",
  0x9c: "œ",
  0x9e: "ž",
  0x9f: "Ÿ",
};

const SKIP_DESTINATIONS = new Set([
  "fonttbl",
  "colortbl",
  "stylesheet",
  "info",
  "pict",
  "object",
  "header",
  "footer",
  "headerl",
  "headerr",
  "headerf",
  "footerl",
  "footerr",
  "footerf",
  "listtable",
  "listoverridetable",
  "revtbl",
  "rsidtbl",
  "generator",
  "xmlnstbl",
  "mmathPr",
  "fldinst",
  "datafield",
]);

const SECTION_HEADER_REGEX =
  /^(verse|chorus|pre-?chorus|bridge|tag|ending|outro|intro|vamp|hook|refrain|interlude|coda|turnaround|channel|part|slide|stanza)(\s+\d+[a-z]?|\s+[a-z])?(\s*\(.*\))?\s*:?$/i;

const SLIDE_BREAK_SENTINEL = "\u001E";

/**
 * Dual-dialect EasyWorship 6/7 RTF decoder verified against JCC's EasyWorship 7.4.0.7 files:
 * - Strips RTF headers & ignorable destinations (`{\*\sdfsreal 60}`, `{\*\sdfsdef 60}`, `{\*\pnseclvl...}`, fonttbl, colortbl).
 * - Preserves EW7 `\sdslidemarker` explicit slide breaks AND classic EW2009 `\par` line/blank-line breaks.
 * - Decodes Windows-1252 `\'xx` and Unicode `\uNNNN?` escapes accurately.
 */
export function decodeEw7RtfToPlain(rtf: string): string {
  if (!rtf || !rtf.trim()) return "";
  if (!rtf.trimStart().startsWith("{\\rtf")) {
    return rtf.replace(/\r\n/g, "\n").trim();
  }

  let out = "";
  const len = Math.min(rtf.length, 2 * 1024 * 1024);
  let i = 0;

  interface GroupState {
    skip: boolean;
    ucCount: number;
  }
  const stack: GroupState[] = [{ skip: false, ucCount: 1 }];
  const top = () => stack[stack.length - 1];
  const maxSteps = len * 2 + 16;
  let steps = 0;

  while (i < len) {
    if (++steps > maxSteps) break;
    const prevI = i;
    const ch = rtf[i];

    if (ch === "{") {
      const parent = top();
      if (stack.length < 256) {
        stack.push({ skip: parent.skip, ucCount: parent.ucCount });
      }
      i++;
      continue;
    }

    if (ch === "}") {
      if (stack.length > 1) stack.pop();
      i++;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      i++;
      continue;
    }

    if (ch === "\\") {
      i++;
      if (i >= len) break;
      const next = rtf[i];

      // Ignorable destination marker: {\*\...}
      if (next === "*") {
        top().skip = true;
        i++;
        continue;
      }

      // Escaped literal characters
      if (next === "\\" || next === "{" || next === "}") {
        if (!top().skip) out += next;
        i++;
        continue;
      }

      if (next === "~") {
        if (!top().skip) out += " ";
        i++;
        continue;
      }

      if (next === "_") {
        if (!top().skip) out += "-";
        i++;
        continue;
      }

      if (next === "-") {
        i++;
        continue;
      }

      if (next === "\r" || next === "\n") {
        if (!top().skip) out += "\n";
        i++;
        continue;
      }

      // Hex escape \'xx (Windows-1252)
      if (next === "'") {
        const hex = rtf.slice(i + 1, i + 3);
        const code = parseInt(hex, 16);
        if (!Number.isNaN(code) && !top().skip) {
          out += CP1252_MAP[code] ?? String.fromCharCode(code);
        }
        i += 3;
        continue;
      }

      // Control word: ASCII letters followed by optional signed integer parameter + optional space delimiter
      if (/[a-zA-Z]/.test(next)) {
        const wordStart = i;
        while (i < len && /[a-zA-Z]/.test(rtf[i])) i++;
        const word = rtf.slice(wordStart, i);

        let paramStr = "";
        if (i < len && (rtf[i] === "-" || /[0-9]/.test(rtf[i]))) {
          const pStart = i;
          if (rtf[i] === "-") i++;
          while (i < len && /[0-9]/.test(rtf[i])) i++;
          paramStr = rtf.slice(pStart, i);
        }
        if (i < len && rtf[i] === " ") i++;

        if (SKIP_DESTINATIONS.has(word)) {
          top().skip = true;
          continue;
        }

        if (top().skip) continue;

        if (word === "uc") {
          const n = parseInt(paramStr, 10);
          if (!Number.isNaN(n) && n >= 0) top().ucCount = Math.min(n, 16);
        } else if (word === "u") {
          let code = parseInt(paramStr, 10);
          if (!Number.isNaN(code)) {
            if (code < 0) code += 65536;
            out += String.fromCharCode(code);
            // Skip `ucCount` fallback characters after \uN
            let toSkip = Math.min(top().ucCount, 16);
            while (toSkip > 0 && i < len) {
              if (rtf[i] === "\\" && rtf[i + 1] === "'") {
                i += 4;
              } else if (rtf[i] === "{" || rtf[i] === "}") {
                break;
              } else {
                i++;
              }
              toSkip--;
            }
          }
        } else if (word === "sdslidemarker" || word === "page") {
          out += `\n${SLIDE_BREAK_SENTINEL}\n`;
        } else if (word === "par" || word === "line") {
          out += "\n";
        } else if (word === "tab") {
          out += " ";
        } else if (word === "emdash") {
          out += "—";
        } else if (word === "endash") {
          out += "–";
        } else if (word === "lquote") {
          out += "‘";
        } else if (word === "rquote") {
          out += "’";
        } else if (word === "ldblquote") {
          out += "“";
        } else if (word === "rdblquote") {
          out += "”";
        }
        continue;
      }

      // Unknown single-char escape
      i++;
      continue;
    }

    if (!top().skip) {
      out += ch;
    }
    i++;
    if (i <= prevI) i = prevI + 1;
  }

  return out;
}

function normalizeSectionLabel(raw: string): string {
  const cleaned = raw.replace(/:$/, "").replace(/\s+/g, " ").trim();
  return cleaned
    .split(" ")
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}

/**
 * Splits decoded EasyWorship song lyrics into clean `SongSection[]` + section sequence:
 * - Supports explicit EW7 `\sdslidemarker` breaks AND EW2009 blank-line / header splits.
 * - Detects Verse / Chorus / Pre-Chorus / Bridge / Tag / Ending headers cleanly.
 */
export function parseEw7RtfLyrics(
  rtf: string,
  songKey = "ew"
): { sections: SongSection[]; sequence: string[] } {
  const decoded = decodeEw7RtfToPlain(rtf);
  if (!decoded.trim()) {
    return { sections: [], sequence: [] };
  }

  // Split first by explicit EW7 slide markers, then by blank lines within each chunk
  const rawChunks = decoded
    .split(SLIDE_BREAK_SENTINEL)
    .flatMap((part) => part.split(/\n\s*\n/))
    .map((chunk) =>
      chunk
        .split("\n")
        .map((l) => l.replace(/\s+/g, " ").trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  const sections: SongSection[] = [];
  let pendingHeader: string | null = null;
  let autoVerseNum = 1;

  for (const lines of rawChunks) {
    // Handle standalone header chunk (e.g. "Chorus 1" followed by a blank line)
    if (lines.length === 1 && SECTION_HEADER_REGEX.test(lines[0])) {
      pendingHeader = normalizeSectionLabel(lines[0]);
      continue;
    }

    let label: string | null = pendingHeader;
    let bodyLines = lines;
    pendingHeader = null;

    // Check if the first line of the stanza is a section header (e.g. "Chorus 1", "Verse 2", "Bridge")
    if (lines.length > 1 && SECTION_HEADER_REGEX.test(lines[0])) {
      label = normalizeSectionLabel(lines[0]);
      bodyLines = lines.slice(1);
    }

    const body = bodyLines.join("\n").trim();
    if (!body) continue;

    const finalLabel = label ?? `Verse ${autoVerseNum++}`;
    sections.push({
      id: `${songKey}-s-${sections.length + 1}`,
      label: finalLabel,
      lines: body,
    });
  }

  return {
    sections,
    sequence: sections.map((s) => s.label),
  };
}

export function normalizeSongTitleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Generates a clean Markdown Manual Follow-Up & Migration Summary Report (PRD v1.4).
 */
export function buildMigrationReportMarkdown(
  report: EwDryRunReport,
  executed?: { songsImported: number; mediaImported: number; pptxImported: number }
): string {
  const header = executed
    ? `# Jewel City Presenter — EasyWorship 7 Migration Report (Completed)`
    : `# Jewel City Presenter — EasyWorship 7 Migration Dry-Run Report`;

  const followUpRows =
    report.presentations.filter((p) => !p.importable).length > 0
      ? report.presentations
          .filter((p) => !p.importable)
          .map(
            (p, idx) =>
              `| ${idx + 1} | ${p.title.replace(/\|/g, "/")} | ${p.kind === "ew_internal_ewpx" ? "EW7 .ewpx package" : "EW7 internal DB"} | ${p.slideCount} | ${p.manualFollowUpReason || "Recreate or export from EasyWorship as .pptx / images"} |`
          )
          .join("\n")
      : "| — | None | — | 0 | All presentations imported |";

  const wmvRows = report.mediaItems
    .filter((m) => m.legacyWmv)
    .map((m) => `- \`${m.filename}\` (${(m.sizeBytes / 1024 / 1024).toFixed(2)} MB) — legacy WMV; copied & indexed, recommend converting to MP4 (H.264) for WebView2 playback.`)
    .join("\n");

  const dupRows =
    report.skippedDuplicates.length > 0
      ? report.skippedDuplicates
          .slice(0, 80)
          .map((d) => `- **${d.title}** (${d.reason})`)
          .join("\n")
      : "- None";

  return `${header}

- **Source EasyWorship Folder:** \`${report.sourceDir}\`
- **Database Version:** \`${report.dbVersion}\`
- **Generated At:** ${new Date().toISOString()}
- **Bible Store Note:** EasyWorship Bible texts were intentionally NOT extracted; Jewel City Presenter uses its own 18-translation scripture store.

---

## Summary Counts
- **Songs in EasyWorship:** ${report.totalSongsInDb}
- **Songs ${executed ? "Imported" : "Ready to Import"}:** ${executed ? executed.songsImported : report.songsToImport}
- **Songs Skipped (Duplicate Title):** ${report.songsDuplicateSkipped}
- **Media Files (${report.mediaImages} images, ${report.mediaVideos} videos):** ${executed ? executed.mediaImported : report.mediaTotal - report.mediaMissingCount} ready (${report.mediaMissingCount} missing)
- **Original \`.pptx\` Presentations:** ${executed ? executed.pptxImported : report.presentationsPptxImportable}
- **EW-Internal Presentations (Manual Follow-Up):** ${report.presentationsManualFollowUp}

---

## Presentations Requiring Manual Follow-Up (${report.presentationsManualFollowUp})
These items exist only as EasyWorship-internal formats (no original \`.pptx\` file on disk):

| # | Title | Format | Slides | Action Needed |
| --- | --- | --- | --- | --- |
${followUpRows}

---

## Legacy WMV Videos (${report.mediaLegacyWmvCount})
${wmvRows || "- None"}

---

## Skipped Duplicate Song Titles (${report.songsDuplicateSkipped})
${dupRows}
`;
}
