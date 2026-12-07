#!/usr/bin/env node
/**
 * Offline EasyWorship 7 (7.4.0.7) Dry-Run Verifier & Migration Bundle Exporter.
 * Reads ONLY from the specified EasyWorship data folder (or backup copy) in read-only mode.
 * Never extracts Bible texts from EasyWorship.
 *
 * Usage:
 *   node scripts/import-easyworship.mjs --source "C:\Users\bened\JewelCityBackups\EasyWorship_JCC_backup_20261207" --dry-run
 *   node scripts/import-easyworship.mjs --source "C:\Users\Public\Documents\Softouch\Easyworship\JCC" --export-bundle "jcc-migration-bundle.json"
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const CP1252_MAP = {
  0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡",
  0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x8e: "Ž", 0x91: "‘",
  0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x98: "˜",
  0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
};

const SKIP_DEST = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "object",
  "header", "footer", "headerl", "headerr", "headerf", "footerl",
  "footerr", "footerf", "listtable", "listoverridetable", "revtbl",
  "rsidtbl", "generator", "xmlnstbl", "mmathPr", "fldinst", "datafield",
]);

const SECTION_RE =
  /^(verse|chorus|pre-?chorus|bridge|tag|ending|outro|intro|vamp|hook|refrain|interlude|coda|turnaround|channel|part|slide|stanza)(\s+\d+[a-z]?|\s+[a-z])?(\s*\(.*\))?\s*:?$/i;
const SLIDE_BREAK = "\u001E";

function decodeRtf(rtf) {
  if (!rtf || !rtf.trim()) return "";
  if (!rtf.trimStart().startsWith("{\\rtf")) return rtf.replace(/\r\n/g, "\n").trim();

  let out = "";
  const len = rtf.length;
  let i = 0;
  const stack = [{ skip: false, uc: 1 }];
  const top = () => stack[stack.length - 1];

  while (i < len) {
    const ch = rtf[i];
    if (ch === "{") {
      stack.push({ skip: top().skip, uc: top().uc });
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
      if (next === "*") { top().skip = true; i++; continue; }
      if (next === "\\" || next === "{" || next === "}") { if (!top().skip) out += next; i++; continue; }
      if (next === "~") { if (!top().skip) out += " "; i++; continue; }
      if (next === "_") { if (!top().skip) out += "-"; i++; continue; }
      if (next === "-") { i++; continue; }
      if (next === "\r" || next === "\n") { if (!top().skip) out += "\n"; i++; continue; }
      if (next === "'") {
        const code = parseInt(rtf.slice(i + 1, i + 3), 16);
        if (!Number.isNaN(code) && !top().skip) out += CP1252_MAP[code] ?? String.fromCharCode(code);
        i += 3;
        continue;
      }
      if (/[a-zA-Z]/.test(next)) {
        const start = i;
        while (i < len && /[a-zA-Z]/.test(rtf[i])) i++;
        const word = rtf.slice(start, i);
        let param = "";
        if (i < len && (rtf[i] === "-" || /[0-9]/.test(rtf[i]))) {
          const ps = i;
          if (rtf[i] === "-") i++;
          while (i < len && /[0-9]/.test(rtf[i])) i++;
          param = rtf.slice(ps, i);
        }
        if (i < len && rtf[i] === " ") i++;
        if (SKIP_DEST.has(word)) { top().skip = true; continue; }
        if (top().skip) continue;
        if (word === "uc") {
          const n = parseInt(param, 10);
          if (!Number.isNaN(n) && n >= 0) top().uc = n;
        } else if (word === "u") {
          let code = parseInt(param, 10);
          if (!Number.isNaN(code)) {
            if (code < 0) code += 65536;
            out += String.fromCharCode(code);
            let toSkip = top().uc;
            while (toSkip > 0 && i < len) {
              if (rtf[i] === "\\" && rtf[i + 1] === "'") i += 4;
              else if (rtf[i] === "{" || rtf[i] === "}") break;
              else i++;
              toSkip--;
            }
          }
        } else if (word === "sdslidemarker" || word === "page") out += `\n${SLIDE_BREAK}\n`;
        else if (word === "par" || word === "line") out += "\n";
        else if (word === "tab") out += " ";
        else if (word === "emdash") out += "—";
        else if (word === "endash") out += "–";
        else if (word === "lquote") out += "‘";
        else if (word === "rquote") out += "’";
        else if (word === "ldblquote") out += "“";
        else if (word === "rdblquote") out += "”";
        continue;
      }
      i++;
      continue;
    }
    if (!top().skip) out += ch;
    i++;
  }
  return out;
}

function parseLyrics(rtf, songKey) {
  const decoded = decodeRtf(rtf);
  if (!decoded.trim()) return { sections: [], sequence: [] };
  const chunks = decoded
    .split(SLIDE_BREAK)
    .flatMap((part) => part.split(/\n\s*\n/))
    .map((c) => c.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean))
    .filter((lines) => lines.length > 0);

  const sections = [];
  let pending = null;
  let autoNum = 1;
  for (const lines of chunks) {
    if (lines.length === 1 && SECTION_RE.test(lines[0])) {
      pending = lines[0].replace(/:$/, "").trim();
      continue;
    }
    let label = pending;
    let bodyLines = lines;
    pending = null;
    if (lines.length > 1 && SECTION_RE.test(lines[0])) {
      label = lines[0].replace(/:$/, "").trim();
      bodyLines = lines.slice(1);
    }
    const body = bodyLines.join("\n").trim();
    if (!body) continue;
    sections.push({
      id: `${songKey}-s-${sections.length + 1}`,
      label: label || `Verse ${autoNum++}`,
      lines: body,
    });
  }
  return { sections, sequence: sections.map((s) => s.label) };
}

function isEasyWorshipRunning() {
  try {
    const out = execSync('tasklist /FI "IMAGENAME eq EasyWorship*" /NH', { encoding: "utf8" });
    return /EasyWorship/i.test(out);
  } catch {
    return false;
  }
}

// Parse CLI args
const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};

const sourceDir = getArg("--source", "C:\\Users\\Public\\Documents\\Softouch\\Easyworship\\JCC");
const exportBundle = getArg("--export-bundle", "");
const dataDir = path.join(sourceDir, "v6.1", "Databases", "Data");

if (!fs.existsSync(path.join(dataDir, "Songs.db"))) {
  console.error("Songs.db not found in:", dataDir);
  process.exit(1);
}

const ewRunning = isEasyWorshipRunning();
const dbVersion = fs.existsSync(path.join(dataDir, "version.dat"))
  ? fs.readFileSync(path.join(dataDir, "version.dat"), "utf8").replace(/\r?\n/g, " / ").trim()
  : "unknown";

const sdb = new DatabaseSync(path.join(dataDir, "Songs.db"), { readOnly: true, readBigInts: true });
const wdb = new DatabaseSync(path.join(dataDir, "SongWords.db"), { readOnly: true, readBigInts: true });
const mdb = new DatabaseSync(path.join(dataDir, "Media.db"), { readOnly: true, readBigInts: true });
const pdb = new DatabaseSync(path.join(dataDir, "Presentations.db"), { readOnly: true, readBigInts: true });
const ldb = new DatabaseSync(path.join(dataDir, "PresentationLayouts.db"), { readOnly: true, readBigInts: true });

const wordsMap = new Map();
for (const w of wdb.prepare("SELECT song_id, words FROM word").all()) {
  wordsMap.set(String(w.song_id), String(w.words ?? ""));
}

const seenTitles = new Set();
const importedSongs = [];
const skippedDuplicates = [];
let leakedRtfSongs = 0;
let emptyLyricSongs = 0;
const leakSamples = [];

for (const row of sdb.prepare("SELECT rowid, title, author, copyright, tags, reference_number FROM song").all()) {
  const title = String(row.title ?? "").trim();
  const key = title.toLowerCase().replace(/\s+/g, " ");
  if (seenTitles.has(key)) {
    skippedDuplicates.push({ title, reason: "Duplicate title inside EasyWorship Songs.db" });
    continue;
  }
  seenTitles.add(key);

  const rtf = wordsMap.get(String(row.rowid)) ?? "";
  const { sections, sequence } = parseLyrics(rtf, `ew-${row.rowid}`);
  if (sections.length === 0) emptyLyricSongs++;

  const joined = sections.map((s) => s.lines).join("\n");
  if (/\\par|\\sd[a-z]|fntnamaut|sdfsreal|\{\\\*|Arial;|Verdana;/i.test(joined)) {
    leakedRtfSongs++;
    if (leakSamples.length < 5) leakSamples.push({ id: String(row.rowid), title, sample: joined.slice(0, 160) });
  }

  importedSongs.push({
    id: `ew-song-${row.rowid}`,
    title,
    author: String(row.author ?? "").trim() || "Unknown",
    copyright: String(row.copyright ?? "").trim() || "EasyWorship Import",
    tags: ["easyworship-import", ...sequence.slice(0, 0)],
    sections,
    sequence,
    updatedAt: new Date().toISOString(),
  });
}

// Media check
const mediaRows = mdb.prepare("SELECT rowid, media_type, title, filename, path, filesize, width, height FROM media").all();
const mediaItems = mediaRows.map((m) => {
  const kind = Number(m.media_type) === 1 ? "video" : "image";
  const filename = String(m.filename ?? "");
  const ext = path.extname(filename).toLowerCase();
  const folder = m.path === "<images>" ? "Resources/Images" : m.path === "<videos>" ? "Resources/Videos" : String(m.path ?? "");
  const fullPath = folder.startsWith("Resources/") ? path.join(sourceDir, folder, filename) : path.join(folder, filename);
  return {
    rowid: String(m.rowid),
    title: String(m.title ?? filename),
    kind,
    filename,
    sourcePath: fullPath,
    extension: ext,
    sizeBytes: Number(m.filesize ?? 0),
    width: Number(m.width ?? 0),
    height: Number(m.height ?? 0),
    exists: fs.existsSync(fullPath),
    legacyWmv: ext === ".wmv",
  };
});

// Presentations + slide counts
const slideCountByPres = new Map();
for (const sc of ldb.prepare("SELECT presentation_id, COUNT(*) AS c FROM slide GROUP BY presentation_id").all()) {
  slideCountByPres.set(String(sc.presentation_id), Number(sc.c));
}

const presRows = pdb.prepare("SELECT rowid, presentation_id, title, path, filename, file_based FROM file_item").all();
const presentations = presRows.map((p) => {
  const filename = String(p.filename ?? "");
  const isPptx = /\.pptx$/i.test(filename);
  const isEwpx = /\.ewpx$/i.test(filename);
  const slideCount = slideCountByPres.get(String(p.presentation_id)) ?? 0;
  return {
    rowid: String(p.rowid),
    presentationId: String(p.presentation_id),
    title: String(p.title ?? filename),
    kind: isPptx ? "pptx" : isEwpx ? "ew_internal_ewpx" : "ew_internal_db",
    slideCount,
    importable: isPptx,
    manualFollowUpReason: isPptx
      ? undefined
      : isEwpx
      ? "EasyWorship internal .ewpx package (no original .pptx present)"
      : "EasyWorship database-internal presentation (no original .pptx present)",
  };
});

sdb.close(); wdb.close(); mdb.close(); pdb.close(); ldb.close();

console.log("=== EASYWORSHIP 7.4.0.7 REAL-DATA VERIFICATION ===");
console.log(`Source: ${sourceDir}`);
console.log(`EasyWorship Running: ${ewRunning} | DB Version: ${dbVersion}`);
console.log(`Songs: ${importedSongs.length} ready | ${skippedDuplicates.length} duplicate-skipped | ${emptyLyricSongs} empty | ${leakedRtfSongs} RTF leaks`);
if (leakSamples.length > 0) console.log("Leak samples:", leakSamples);
console.log("Sample Song 1 (EW2009-migrated):", importedSongs[0].title, "-> sections:", importedSongs[0].sequence.join(", "));
console.log("Sample Last Song (EW7-native):", importedSongs[importedSongs.length - 1].title, "-> sections:", importedSongs[importedSongs.length - 1].sequence.join(", "));
console.log("  Last Song Slide 1 preview:", JSON.stringify(importedSongs[importedSongs.length - 1].sections[0]?.lines.slice(0, 140)));
console.log(`Media: ${mediaItems.length} total (${mediaItems.filter(m=>m.kind==='image').length} images, ${mediaItems.filter(m=>m.kind==='video').length} videos, ${mediaItems.filter(m=>m.legacyWmv).length} legacy .wmv, ${mediaItems.filter(m=>!m.exists).length} missing)`);
console.log(`Presentations: ${presentations.length} total (${presentations.filter(p=>p.importable).length} .pptx importable, ${presentations.filter(p=>!p.importable).length} manual follow-up)`);

if (exportBundle) {
  fs.writeFileSync(
    exportBundle,
    JSON.stringify({ schemaVersion: 1, source: "EasyWorship 7", dbVersion, songs: importedSongs, skippedDuplicates, mediaItems, presentations }, null, 2),
    "utf8"
  );
  console.log("Exported offline migration bundle to:", exportBundle);
}
