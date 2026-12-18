/**
 * B53c (fix-list item 4): automatic slide-category detection for song lyrics.
 *
 * Splits a pasted block of lyrics into song sections (Verse 1, Chorus, Bridge, ...)
 * so the operator does not have to capture each section manually. Sections written
 * with an explicit marker (Verse 1, Chorus:, Bridge, Pre-Chorus, ...) keep their
 * names; unmarked blocks that repeat an earlier block are treated as the chorus;
 * the remaining unmarked blocks are numbered as verses in order.
 */

export interface DetectedSongSection {
  label: string;
  lines: string;
}

interface MarkerMatch {
  base: string;
  num: number | null;
}

const MARKER_WORDS: Record<string, string> = {
  verse: "Verse",
  v: "Verse",
  chorus: "Chorus",
  refrain: "Chorus",
  hook: "Chorus",
  c: "Chorus",
  bridge: "Bridge",
  b: "Bridge",
  "pre-chorus": "Pre-Chorus",
  tag: "Tag",
  intro: "Intro",
  outro: "Outro",
  coda: "Outro",
  ending: "Ending",
};

function parseMarker(rawLine: string): MarkerMatch | null {
  const line = rawLine
    .trim()
    .replace(/^[[({]+/, "")
    .replace(/[\])}]+$/, "")
    .trim();
  if (!line) return null;
  const match = line.match(/^(pre[\s-]?chorus|[a-z]+)\s*(\d+)?\s*[:.)\-\u2013\u2014]*$/i);
  if (!match) return null;
  const word = match[1].toLowerCase().replace(/\s+/g, " ");
  const key = word.startsWith("pre") ? "pre-chorus" : word;
  const base = MARKER_WORDS[key];
  if (!base) return null;
  const num = match[2] ? parseInt(match[2], 10) : null;
  // A bare "v" / "c" / "b" on its own is too ambiguous to treat as a marker
  if (word.length === 1 && num === null) return null;
  return { base, num };
}

function normalizeBlock(block: string): string {
  return block
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectSongSections(raw: string): DetectedSongSection[] {
  if (!raw || !raw.trim()) return [];
  const blocks = raw
    .split(/\r?\n\s*\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const seen = new Map<string, { label: string; explicit: boolean }>();
  const sections: DetectedSongSection[] = [];
  let verseCount = 0;

  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim());
    const marker = parseMarker(lines[0] ?? "");
    if (marker && lines.length <= 1) continue; // a marker line with no lyrics: skip

    let label: string;
    let explicit: boolean;
    if (marker) {
      label = marker.num !== null ? `${marker.base} ${marker.num}` : marker.base;
      explicit = true;
      lines.shift();
    } else {
      const prior = seen.get(normalizeBlock(block));
      if (prior) {
        // A repeated block becomes the chorus when the earlier copy was an auto-numbered
        // verse; a repeat of an explicitly named section keeps that section's name
        label = prior.explicit ? prior.label : "Chorus";
        explicit = prior.explicit;
      } else {
        verseCount += 1;
        label = `Verse ${verseCount}`;
        explicit = false;
      }
    }

    const body = lines.join("\n").trim();
    if (!body) continue;
    sections.push({ label, lines: body });

    const norm = normalizeBlock(marker ? body : block);
    if (!seen.has(norm)) seen.set(norm, { label, explicit });
  }

  return sections;
}
