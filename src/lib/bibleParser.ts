import { VerseDetectionEvent } from "../types/domain";

/**
 * Pass A — Offline, sub-second Bible reference parser & spoken transcript detector.
 * Handles canonical references ("John 3:16", "1 Cor 13:4-7"), shorthand ("rom 8 28"),
 * and natural preacher speech ("open your Bibles to Second Timothy chapter two verse fifteen").
 */

export interface ParsedScriptureReference {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  matchedText: string;
  confidence: number;
}

interface BookAliasEntry {
  canonical: string;
  aliases: string[];
}

export const CANONICAL_BOOKS: BookAliasEntry[] = [
  { canonical: "Genesis", aliases: ["genesis", "gen", "ge", "gn"] },
  { canonical: "Exodus", aliases: ["exodus", "exod", "exo", "ex"] },
  { canonical: "Leviticus", aliases: ["leviticus", "lev", "le", "lv"] },
  { canonical: "Numbers", aliases: ["numbers", "num", "nu", "nm", "nb"] },
  { canonical: "Deuteronomy", aliases: ["deuteronomy", "deut", "deu", "dt"] },
  { canonical: "Joshua", aliases: ["joshua", "josh", "jos", "jsh"] },
  { canonical: "Judges", aliases: ["judges", "judg", "jdg", "jg", "jdgs"] },
  { canonical: "Ruth", aliases: ["ruth", "rth", "ru"] },
  { canonical: "1 Samuel", aliases: ["1 samuel", "1samuel", "1 sam", "1sam", "1 sa", "i samuel", "first samuel"] },
  { canonical: "2 Samuel", aliases: ["2 samuel", "2samuel", "2 sam", "2sam", "2 sa", "ii samuel", "second samuel"] },
  { canonical: "1 Kings", aliases: ["1 kings", "1kings", "1 kgs", "1kgs", "1 ki", "i kings", "first kings"] },
  { canonical: "2 Kings", aliases: ["2 kings", "2kings", "2 kgs", "2kgs", "2 ki", "ii kings", "second kings"] },
  { canonical: "1 Chronicles", aliases: ["1 chronicles", "1chronicles", "1 chron", "1chron", "1 chr", "1chr", "i chronicles", "first chronicles"] },
  { canonical: "2 Chronicles", aliases: ["2 chronicles", "2chronicles", "2 chron", "2chron", "2 chr", "2chr", "ii chronicles", "second chronicles"] },
  { canonical: "Ezra", aliases: ["ezra", "ezr"] },
  { canonical: "Nehemiah", aliases: ["nehemiah", "neh", "ne"] },
  { canonical: "Esther", aliases: ["esther", "esth", "est", "es"] },
  { canonical: "Job", aliases: ["job", "jb"] },
  { canonical: "Psalms", aliases: ["psalms", "psalm", "psa", "ps", "pss"] },
  { canonical: "Proverbs", aliases: ["proverbs", "proverb", "prov", "pro", "prv", "pr"] },
  { canonical: "Ecclesiastes", aliases: ["ecclesiastes", "eccles", "eccl", "ecc", "qoh"] },
  { canonical: "Song of Solomon", aliases: ["song of solomon", "song of songs", "songs", "song", "sos", "sng", "cant"] },
  { canonical: "Isaiah", aliases: ["isaiah", "isa", "is"] },
  { canonical: "Jeremiah", aliases: ["jeremiah", "jer", "je", "jr"] },
  { canonical: "Lamentations", aliases: ["lamentations", "lam", "la"] },
  { canonical: "Ezekiel", aliases: ["ezekiel", "ezek", "eze", "ezk"] },
  { canonical: "Daniel", aliases: ["daniel", "dan", "da", "dn"] },
  { canonical: "Hosea", aliases: ["hosea", "hos", "ho"] },
  { canonical: "Joel", aliases: ["joel", "joe", "jl"] },
  { canonical: "Amos", aliases: ["amos", "amo", "am"] },
  { canonical: "Obadiah", aliases: ["obadiah", "obad", "oba", "ob"] },
  { canonical: "Jonah", aliases: ["jonah", "jon", "jnh"] },
  { canonical: "Micah", aliases: ["micah", "mic", "mc"] },
  { canonical: "Nahum", aliases: ["nahum", "nah", "na"] },
  { canonical: "Habakkuk", aliases: ["habakkuk", "hab", "hb"] },
  { canonical: "Zephaniah", aliases: ["zephaniah", "zeph", "zep", "zp"] },
  { canonical: "Haggai", aliases: ["haggai", "hag", "hg"] },
  { canonical: "Zechariah", aliases: ["zechariah", "zech", "zec", "zc"] },
  { canonical: "Malachi", aliases: ["malachi", "mal", "ml"] },
  { canonical: "Matthew", aliases: ["matthew", "matt", "mat", "mt"] },
  { canonical: "Mark", aliases: ["mark", "mrk", "mar", "mk", "mr"] },
  { canonical: "Luke", aliases: ["luke", "luk", "lk"] },
  { canonical: "John", aliases: ["john", "joh", "jhn", "jn"] },
  { canonical: "Acts", aliases: ["acts", "acts of the apostles", "act", "ac"] },
  { canonical: "Romans", aliases: ["romans", "rom", "ro", "rm"] },
  { canonical: "1 Corinthians", aliases: ["1 corinthians", "1corinthians", "1 cor", "1cor", "1 co", "i corinthians", "first corinthians"] },
  { canonical: "2 Corinthians", aliases: ["2 corinthians", "2corinthians", "2 cor", "2cor", "2 co", "ii corinthians", "second corinthians"] },
  { canonical: "Galatians", aliases: ["galatians", "gal", "ga"] },
  { canonical: "Ephesians", aliases: ["ephesians", "eph", "ephes"] },
  { canonical: "Philippians", aliases: ["philippians", "phil", "php", "pp"] },
  { canonical: "Colossians", aliases: ["colossians", "col", "co"] },
  { canonical: "1 Thessalonians", aliases: ["1 thessalonians", "1thessalonians", "1 thess", "1thess", "1 th", "i thessalonians", "first thessalonians"] },
  { canonical: "2 Thessalonians", aliases: ["2 thessalonians", "2thessalonians", "2 thess", "2thess", "2 th", "ii thessalonians", "second thessalonians"] },
  { canonical: "1 Timothy", aliases: ["1 timothy", "1timothy", "1 tim", "1tim", "1 ti", "i timothy", "first timothy"] },
  { canonical: "2 Timothy", aliases: ["2 timothy", "2timothy", "2 tim", "2tim", "2 ti", "ii timothy", "second timothy"] },
  { canonical: "Titus", aliases: ["titus", "tit", "ti"] },
  { canonical: "Philemon", aliases: ["philemon", "philem", "phm", "pm"] },
  { canonical: "Hebrews", aliases: ["hebrews", "heb", "he"] },
  { canonical: "James", aliases: ["james", "jas", "jm"] },
  { canonical: "1 Peter", aliases: ["1 peter", "1peter", "1 pet", "1pet", "1 pe", "1 pt", "i peter", "first peter"] },
  { canonical: "2 Peter", aliases: ["2 peter", "2peter", "2 pet", "2pet", "2 pe", "2 pt", "ii peter", "second peter"] },
  { canonical: "1 John", aliases: ["1 john", "1john", "1 jn", "1jn", "1 joh", "i john", "first john"] },
  { canonical: "2 John", aliases: ["2 john", "2john", "2 jn", "2jn", "2 joh", "ii john", "second john"] },
  { canonical: "3 John", aliases: ["3 john", "3john", "3 jn", "3jn", "3 joh", "iii john", "third john"] },
  { canonical: "Jude", aliases: ["jude", "jud", "jd"] },
  { canonical: "Revelation", aliases: ["revelation", "revelations", "rev", "re"] },
];

const SINGLE_CHAPTER_BOOKS = new Set(["Obadiah", "Philemon", "2 John", "3 John", "Jude"]);

const ALIAS_MAP = new Map<string, string>();
const ALL_ALIASES_SORTED: string[] = [];

for (const entry of CANONICAL_BOOKS) {
  for (const alias of entry.aliases) {
    ALIAS_MAP.set(alias, entry.canonical);
    ALL_ALIASES_SORTED.push(alias);
  }
}
// Longest aliases first so "1 john" matches before "john", "song of solomon" before "song"
ALL_ALIASES_SORTED.sort((a, b) => b.length - a.length);

const BOOK_PATTERN = ALL_ALIASES_SORTED.map((a) =>
  a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")
).join("|");

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
};

/**
 * Normalizes spoken English number words ("twenty-eight", "one hundred and nineteen", "three sixteen")
 * into digits while preserving book ordinals ("first", "second", "third") cleanly.
 */
export function normalizeSpokenNumbers(input: string): string {
  const text = input
    .toLowerCase()
    .replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[-–—](one|two|three|four|five|six|seven|eight|nine)\b/g,
      "$1 $2"
    )
    .replace(/\bfirst\b/g, "1")
    .replace(/\bsecond\b/g, "2")
    .replace(/\bthird\b/g, "3")
    .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
    .replace(/[-–—]/g, " - ")
    .replace(/\b(a|the)\s+book\s+of\b/g, " ")
    .replace(/\bfrom\s+verse\b/g, "verse")
    .replace(/\bverses?\b/g, "verse")
    .replace(/\bchapters?\b/g, "chapter");

  const tokens = text.split(/\s+/);
  const out: string[] = [];

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i].replace(/[^a-z0-9:.-]/g, "");
    const cleanWord = tok.replace(/[^a-z]/g, "");
    if (cleanWord && cleanWord in WORD_NUMBERS && cleanWord === tok) {
      let value = 0;
      let consumed = 0;
      while (i + consumed < tokens.length) {
        const w = tokens[i + consumed].replace(/[^a-z]/g, "");
        if (w === "and" && i + consumed + 1 < tokens.length) {
          const nextW = tokens[i + consumed + 1].replace(/[^a-z]/g, "");
          if (nextW in WORD_NUMBERS && value >= 100) {
            consumed++;
            continue;
          }
          break;
        }
        if (!(w in WORD_NUMBERS)) break;
        const num = WORD_NUMBERS[w];
        if (num === 100) {
          value = value === 0 ? 100 : value * 100;
        } else if (value > 0 && value < 20 && num < 20) {
          // Spoken pair like "John three sixteen" -> keep separate numbers ("3", "16")
          break;
        } else if (value > 0 && value % 10 !== 0 && value < 100) {
          // e.g., "three twenty" -> keep separate ("3", "20")
          break;
        } else if (value >= 20 && value % 10 === 0 && num < 10) {
          // e.g., "twenty eight" -> 28
          value += num;
        } else if (value >= 100 && num < 100) {
          value += num;
        } else if (value === 0) {
          value = num;
        } else {
          break;
        }
        consumed++;
      }
      out.push(String(value));
      i += Math.max(1, consumed);
    } else {
      out.push(tokens[i]);
      i++;
    }
  }

  return out.join(" ");
}

const REFERENCE_REGEX = new RegExp(
  `\\b(${BOOK_PATTERN})\\b\\.?\\s*(?:chapter\\s+)?(\\d{1,3})(?:\\s*(?::|verse|\\.|\\s)\\s*(\\d{1,3})(?:\\s*(?:-|to|through|thru)\\s*(\\d{1,3}))?)?`,
  "i"
);

/**
 * Parses a scripture reference from direct user input OR a live spoken transcript.
 */
export function parseScriptureReference(input: string): ParsedScriptureReference | null {
  if (!input || !input.trim()) return null;

  const normalized = normalizeSpokenNumbers(input);
  const match = REFERENCE_REGEX.exec(normalized);
  if (!match) return null;

  const rawBook = match[1].toLowerCase().replace(/\s+/g, " ").trim();
  const canonical = ALIAS_MAP.get(rawBook);
  if (!canonical) return null;

  const num1 = parseInt(match[2], 10);
  const num2 = match[3] ? parseInt(match[3], 10) : undefined;
  const num3 = match[4] ? parseInt(match[4], 10) : undefined;

  if (Number.isNaN(num1) || num1 <= 0) return null;

  let chapter = num1;
  let verseStart = num2 ?? 1;
  let verseEnd = num3 ?? verseStart;

  // Handle single-chapter books like "Jude 24" or "Philemon 6"
  if (SINGLE_CHAPTER_BOOKS.has(canonical) && num2 === undefined) {
    chapter = 1;
    verseStart = num1;
    verseEnd = num1;
  }

  if (verseEnd < verseStart) {
    verseEnd = verseStart;
  }

  // Higher confidence when both chapter and verse are explicitly present
  const hasExplicitVerse = num2 !== undefined || SINGLE_CHAPTER_BOOKS.has(canonical);
  const confidence = hasExplicitVerse ? 0.96 : 0.84;

  return {
    book: canonical,
    chapter,
    verseStart,
    verseEnd,
    matchedText: match[0].trim(),
    confidence,
  };
}

export function formatReferenceLabel(
  book: string,
  chapter: number,
  verseStart: number,
  verseEnd?: number
): string {
  if (verseEnd && verseEnd > verseStart) {
    return `${book} ${chapter}:${verseStart}-${verseEnd}`;
  }
  return `${book} ${chapter}:${verseStart}`;
}

/**
 * Runs Pass A detection on a rolling transcript chunk and returns a VerseDetectionEvent.
 */
export function detectScripturePassA(transcriptSnippet: string): VerseDetectionEvent | null {
  const parsed = parseScriptureReference(transcriptSnippet);
  if (!parsed) return null;

  return {
    id: crypto.randomUUID(),
    book: parsed.book,
    chapter: parsed.chapter,
    verseStart: parsed.verseStart,
    verseEnd: parsed.verseEnd,
    referenceLabel: formatReferenceLabel(
      parsed.book,
      parsed.chapter,
      parsed.verseStart,
      parsed.verseEnd
    ),
    pass: "pass_a_offline",
    confidence: parsed.confidence,
    transcriptSnippet: transcriptSnippet.trim(),
    detectedAt: new Date().toISOString(),
  };
}
