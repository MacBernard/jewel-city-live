import { RawBibleBook } from "../types/domain";

/**
 * API.Bible licensed translation provider client (PRD Section 06).
 * - API key lives strictly in local app settings (never hardcoded in source).
 * - Queries live /v1/bibles catalog to match Jewel City's 14 non-bundled translations.
 * - Downloads all 66 canonical books on first selection and parses chapters into compact
 *   RawBibleBook[] so the full Bible caches offline in SQLite.
 */

const API_BIBLE_BASES = [
  "https://rest.api.bible/v1",
  "https://api.scripture.api.bible/v1",
];
const API_KEY_STORAGE = "jcl_v1_apibible_key";

export interface ApiBibleEntry {
  id: string;
  abbreviation: string;
  abbreviationLocal?: string;
  name: string;
  nameLocal?: string;
  description?: string;
  language: { id: string; name: string };
}

export interface ApiBibleDownloadProgress {
  code: string;
  currentBook: string;
  completedChapters: number;
  totalChapters: number;
}

const USFM_TO_CANONICAL: [string, string][] = [
  ["GEN", "Genesis"],
  ["EXO", "Exodus"],
  ["LEV", "Leviticus"],
  ["NUM", "Numbers"],
  ["DEU", "Deuteronomy"],
  ["JOS", "Joshua"],
  ["JDG", "Judges"],
  ["RUT", "Ruth"],
  ["1SA", "1 Samuel"],
  ["2SA", "2 Samuel"],
  ["1KI", "1 Kings"],
  ["2KI", "2 Kings"],
  ["1CH", "1 Chronicles"],
  ["2CH", "2 Chronicles"],
  ["EZR", "Ezra"],
  ["NEH", "Nehemiah"],
  ["EST", "Esther"],
  ["JOB", "Job"],
  ["PSA", "Psalms"],
  ["PRO", "Proverbs"],
  ["ECC", "Ecclesiastes"],
  ["SNG", "Song of Solomon"],
  ["ISA", "Isaiah"],
  ["JER", "Jeremiah"],
  ["LAM", "Lamentations"],
  ["EZK", "Ezekiel"],
  ["DAN", "Daniel"],
  ["HOS", "Hosea"],
  ["JOL", "Joel"],
  ["AMO", "Amos"],
  ["OBA", "Obadiah"],
  ["JON", "Jonah"],
  ["MIC", "Micah"],
  ["NAM", "Nahum"],
  ["HAB", "Habakkuk"],
  ["ZEP", "Zephaniah"],
  ["HAG", "Haggai"],
  ["ZEC", "Zechariah"],
  ["MAL", "Malachi"],
  ["MAT", "Matthew"],
  ["MRK", "Mark"],
  ["LUK", "Luke"],
  ["JHN", "John"],
  ["ACT", "Acts"],
  ["ROM", "Romans"],
  ["1CO", "1 Corinthians"],
  ["2CO", "2 Corinthians"],
  ["GAL", "Galatians"],
  ["EPH", "Ephesians"],
  ["PHP", "Philippians"],
  ["COL", "Colossians"],
  ["1TH", "1 Thessalonians"],
  ["2TH", "2 Thessalonians"],
  ["1TI", "1 Timothy"],
  ["2TI", "2 Timothy"],
  ["TIT", "Titus"],
  ["PHM", "Philemon"],
  ["HEB", "Hebrews"],
  ["JAS", "James"],
  ["1PE", "1 Peter"],
  ["2PE", "2 Peter"],
  ["1JN", "1 John"],
  ["2JN", "2 John"],
  ["3JN", "3 John"],
  ["JUD", "Jude"],
  ["REV", "Revelation"],
];

const USFM_BOOK_MAP = new Map<string, string>(USFM_TO_CANONICAL);

export function loadApiBibleKey(): string {
  try {
    return localStorage.getItem(API_KEY_STORAGE) ?? "";
  } catch {
    return "";
  }
}

export function saveApiBibleKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (!trimmed) {
      localStorage.removeItem(API_KEY_STORAGE);
    } else {
      localStorage.setItem(API_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

async function fetchApiBibleJson<T>(
  path: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  let lastErr: Error | null = null;
  for (const base of API_BIBLE_BASES) {
    try {
      const resp = await fetchImpl(`${base}${path}`, {
        headers: { "api-key": apiKey.trim() },
      });
      if (resp.status === 401 || resp.status === 403) {
        let detail = "";
        try {
          const body = (await resp.json()) as { message?: string };
          if (body?.message) detail = body.message;
        } catch {
          // non-JSON body: fall through to the generic message
        }
        if (resp.status === 403 && /monthly limit/i.test(detail)) {
          throw new Error(
            "API.Bible 403 — monthly limit exceeded. Your key is valid; the free plan's monthly quota is used up. Already-downloaded translations keep working offline."
          );
        }
        throw new Error(`API.Bible returned ${resp.status} — ${detail || "verify your API key."}`);
      }
      if (!resp.ok) {
        lastErr = new Error(`API.Bible HTTP ${resp.status}`);
        continue;
      }
      return (await resp.json()) as T;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error("API.Bible request failed");
      if (lastErr.message.includes("401") || lastErr.message.includes("403")) {
        throw lastErr;
      }
    }
  }
  throw lastErr ?? new Error("Unable to reach API.Bible.");
}

export async function listAvailableApiBibles(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<ApiBibleEntry[]> {
  const payload = await fetchApiBibleJson<{ data?: ApiBibleEntry[] }>(
    "/bibles",
    apiKey,
    fetchImpl
  );
  return payload.data ?? [];
}

/**
 * Matches API.Bible `/v1/bibles` entries against Jewel City's 14 non-bundled translations
 * by abbreviation, translation name, and ISO-639-3 language code (hau/yor/ibo/pcm).
 */
export function matchApiBiblesToCatalog(
  entries: ApiBibleEntry[]
): Record<string, ApiBibleEntry> {
  const matches: Record<string, ApiBibleEntry> = {};

  const pick = (predicate: (b: ApiBibleEntry) => boolean): ApiBibleEntry | undefined => {
    const candidates = entries.filter(predicate);
    if (candidates.length === 0) return undefined;
    // Prefer Protestant / non-apocrypha / full-Bible editions when multiple exist
    const preferred = candidates.find(
      (c) =>
        !/apocrypha|deuterocanon|catholic|nt only|new testament only/i.test(
          `${c.name} ${c.description ?? ""}`
        )
    );
    return preferred ?? candidates[0];
  };

  const abbrEq = (b: ApiBibleEntry, codes: string[]) => {
    const a = (b.abbreviation || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const al = (b.abbreviationLocal || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return codes.includes(a) || codes.includes(al);
  };

  const nameHas = (b: ApiBibleEntry, re: RegExp) =>
    re.test(`${b.name || ""} ${b.nameLocal || ""}`);

  const langIs = (b: ApiBibleEntry, iso3List: string[]) =>
    iso3List.includes((b.language?.id || "").toLowerCase());

  const rules: [string, (b: ApiBibleEntry) => boolean][] = [
    ["NIV", (b) => abbrEq(b, ["NIV", "NIV11", "NIV84"]) || nameHas(b, /\bNew International Version\b/i)],
    ["NLT", (b) => abbrEq(b, ["NLT", "NLT15"]) || nameHas(b, /\bNew Living Translation\b/i)],
    ["TPT", (b) => abbrEq(b, ["TPT"]) || nameHas(b, /\bPassion Translation\b/i)],
    ["MSG", (b) => abbrEq(b, ["MSG"]) || nameHas(b, /\bThe Message\b/i)],
    ["AMP", (b) => abbrEq(b, ["AMP", "AMPC"]) || nameHas(b, /\bAmplified Bible\b/i)],
    ["NKJV", (b) => abbrEq(b, ["NKJV"]) || nameHas(b, /\bNew King James\b/i)],
    ["ESV", (b) => abbrEq(b, ["ESV"]) || nameHas(b, /\bEnglish Standard Version\b/i)],
    ["NASB", (b) => abbrEq(b, ["NASB", "NASB95", "NASB20"]) || nameHas(b, /\bNew American Standard\b/i)],
    ["NET", (b) => abbrEq(b, ["NET"]) || nameHas(b, /\bNew English Translation\b/i)],
    ["ERV", (b) => abbrEq(b, ["ERV", "ENGERV"]) || nameHas(b, /\bEasy[- ]to[- ]Read Version\b/i)],
    ["HAU", (b) => langIs(b, ["hau", "ha"]) || nameHas(b, /\bHausa\b|Littafi Mai Tsarki/i)],
    ["YOR", (b) => langIs(b, ["yor", "yo"]) || nameHas(b, /\bYoruba\b|Bibeli/i)],
    ["IGB", (b) => langIs(b, ["ibo", "igb", "ig"]) || nameHas(b, /\bIgbo\b|Ba[iị]b[uụ]l/i)],
    ["PCM", (b) => langIs(b, ["pcm"]) || nameHas(b, /\bPidgin\b/i)],
  ];

  for (const [code, pred] of rules) {
    const found = pick(pred);
    if (found) matches[code] = found;
  }

  return matches;
}

/**
 * Parses API.Bible plain-text chapter content (`content-type=text&include-verse-numbers=true`)
 * into a 0-indexed array of clean verse strings.
 * Handles both `[1] In the beginning... [2] Now the earth...` and `1 In the beginning...` formats.
 */
export function parseApiBibleChapterText(rawText: string): string[] {
  const normalized = rawText
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .trim();
  if (!normalized) return [];

  // Format 1: Bracketed verse numbers `[1] ... [2] ...` (API.Bible default for content-type=text)
  if (/\[\d+\]/.test(normalized)) {
    const parts = normalized.split(/\[(\d+)\]/);
    const versesMap = new Map<number, string>();
    for (let i = 1; i < parts.length; i += 2) {
      const vNum = parseInt(parts[i], 10);
      const text = (parts[i + 1] ?? "").replace(/\s+/g, " ").trim();
      if (Number.isFinite(vNum) && vNum > 0 && text) {
        const existing = versesMap.get(vNum);
        versesMap.set(vNum, existing ? `${existing} ${text}` : text);
      }
    }
    if (versesMap.size > 0) {
      const maxV = Math.max(...versesMap.keys());
      const out: string[] = [];
      for (let v = 1; v <= maxV; v++) {
        out.push(versesMap.get(v) ?? "");
      }
      return out;
    }
  }

  // Format 2: Plain leading verse numbers `1 In the beginning... 2 Now the earth...`
  const tokenRegex = /(?:^|\s)(\d{1,3})\s+(?=[A-Za-z“"‘'(])/g;
  const markers: { vNum: number; start: number; textStart: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(normalized)) !== null) {
    const vNum = parseInt(match[1], 10);
    const expectedMin = markers.length === 0 ? 1 : markers[markers.length - 1].vNum;
    if (vNum >= expectedMin && vNum <= expectedMin + 3) {
      markers.push({
        vNum,
        start: match.index,
        textStart: match.index + match[0].length,
      });
    }
  }

  if (markers.length > 0) {
    // Key verses by their real number (mirroring the bracketed format above) so a skipped or
    // repeated marker never shifts every later verse into the wrong position.
    const versesMap = new Map<number, string>();
    for (let i = 0; i < markers.length; i++) {
      const end = i + 1 < markers.length ? markers[i + 1].start : normalized.length;
      const text = normalized.slice(markers[i].textStart, end).replace(/\s+/g, " ").trim();
      if (!text) continue;
      const existing = versesMap.get(markers[i].vNum);
      versesMap.set(markers[i].vNum, existing ? `${existing} ${text}` : text);
    }
    if (versesMap.size > 0) {
      const maxV = Math.max(...versesMap.keys());
      const out: string[] = [];
      for (let v = 1; v <= maxV; v++) {
        out.push(versesMap.get(v) ?? "");
      }
      return out;
    }
  }

  // Fallback: single block
  return [normalized.replace(/\s+/g, " ")];
}

interface ApiBibleBookResp {
  id: string;
  name: string;
  chapters?: { id: string; number: string }[];
}

interface ApiBibleChapterResp {
  data?: {
    id: string;
    number: string;
    content?: string;
  };
}

/**
 * Downloads the full 66-book Bible text from API.Bible so it can be cached locally offline.
 */
export async function downloadFullApiBible(
  apiKey: string,
  bibleId: string,
  code: string,
  onProgress?: (progress: ApiBibleDownloadProgress) => void,
  fetchImpl: typeof fetch = fetch
): Promise<RawBibleBook[]> {
  const booksPayload = await fetchApiBibleJson<{ data?: ApiBibleBookResp[] }>(
    `/bibles/${encodeURIComponent(bibleId)}/books?include-chapters=true`,
    apiKey,
    fetchImpl
  );
  const rawBooks = booksPayload.data ?? [];

  const canonicalJobs: {
    usfm: string;
    canonicalName: string;
    chapters: { id: string; num: number }[];
  }[] = [];

  for (const bk of rawBooks) {
    const canonicalName = USFM_BOOK_MAP.get(bk.id.toUpperCase());
    if (!canonicalName) continue;
    const numericChapters = (bk.chapters ?? [])
      .map((ch) => ({ id: ch.id, num: parseInt(ch.number, 10) }))
      .filter((ch) => Number.isFinite(ch.num) && ch.num > 0)
      .sort((a, b) => a.num - b.num);
    if (numericChapters.length > 0) {
      canonicalJobs.push({ usfm: bk.id, canonicalName, chapters: numericChapters });
    }
  }

  if (canonicalJobs.length === 0) {
    throw new Error("No canonical Bible chapters returned by API.Bible for this translation.");
  }

  const totalChapters = canonicalJobs.reduce((acc, j) => acc + j.chapters.length, 0);
  let completedChapters = 0;

  const resultBooks: RawBibleBook[] = [];
  const CONCURRENCY = 5;

  for (const job of canonicalJobs) {
    const chapterVerses: string[][] = new Array(job.chapters.length).fill([]);
    for (let i = 0; i < job.chapters.length; i += CONCURRENCY) {
      const batch = job.chapters.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (ch, offset) => {
          const chData = await fetchApiBibleJson<ApiBibleChapterResp>(
            `/bibles/${encodeURIComponent(bibleId)}/chapters/${encodeURIComponent(ch.id)}?content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true`,
            apiKey,
            fetchImpl
          );
          const content = chData.data?.content ?? "";
          chapterVerses[i + offset] = parseApiBibleChapterText(content);
          completedChapters++;
          onProgress?.({
            code,
            currentBook: job.canonicalName,
            completedChapters,
            totalChapters,
          });
        })
      );
    }

    resultBooks.push({
      abbrev: job.usfm.toLowerCase(),
      name: job.canonicalName,
      chapters: chapterVerses,
    });
  }

  return resultBooks;
}
