/**
 * Offline Strong's lexicon for Jewel City Presenter (PRD: Word Study).
 *
 * Ships two public-domain datasets built by scripts/build_lexicon.py:
 *   /lexicon/kjv-tags.json.gz  - every KJV verse with inline [H####]/[G####] tags
 *   /lexicon/strongs.json.gz   - Strong's Hebrew/Greek dictionary (12,040 entries)
 *
 * Everything loads on demand and runs 100% offline: fetch + DecompressionStream,
 * no network, no API keys.
 */

export interface StrongEntry {
  num: string;
  word: string; // original Hebrew/Greek
  transliteration: string;
  partOfSpeech: string;
  definition: string;
  occurrences: string; // how the KJV renders it ("god(244x), judge(5x), ...")
}

export interface TaggedToken {
  text: string; // surface word, punctuation included
  refs: string[]; // Strong's numbers attached to this word
}

interface TaggedVerseFile {
  books: string[];
  verses: [number, number, number, string][]; // [bookIndex(1-based), chapter, verse, taggedText]
}

export interface LexiconData {
  books: string[];
  verseCount: number;
}

const TAGS_URL = "/lexicon/kjv-tags.json.gz";
const STRONGS_URL = "/lexicon/strongs.json.gz";
const REF_RE = /\[([HG]\d+)\]/g;
const TOKEN_RE = /^(.*?)(\[[HG]\d+\](?:\[[HG]\d+\])*)$/;


/** True when the bytes start with the gzip magic number (0x1f 0x8b). */
export function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Inflate gzip bytes with the runtime's native DecompressionStream. */
export async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("gzip decompression unavailable in this runtime");
  }
  const stream = new Blob([bytes as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

class LexiconStore {
  private tagsPromise: Promise<TaggedVerseFile> | null = null;
  private strongsPromise: Promise<Record<string, { w: string; t: string; p: string; d: string; o: string }>> | null = null;
  private verseIndex: Map<string, string> | null = null;
  private searchIndex: { num: string; t: string; w: string; d: string }[] | null = null;

  private async loadJsonBytes(url: string): Promise<Uint8Array> {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`lexicon asset unavailable: ${url} (${resp.status})`);
    let bytes = new Uint8Array(await resp.arrayBuffer());
    if (isGzipBytes(bytes)) {
      bytes = new Uint8Array(await gunzipBytes(bytes));
    }
    // Else: a transparently-decompressing server (or a dev proxy) already
    // handed us plain JSON, so use the bytes as they are.
    return bytes;
  }

  private loadTags(): Promise<TaggedVerseFile> {
    if (!this.tagsPromise) {
      this.tagsPromise = this.loadJsonBytes(TAGS_URL).then((bytes) => {
        const file = JSON.parse(new TextDecoder().decode(bytes)) as TaggedVerseFile;
        const index = new Map<string, string>();
        for (const [bi, c, v, text] of file.verses) index.set(`${bi}|${c}|${v}`, text);
        this.verseIndex = index;
        return file;
      });
      this.tagsPromise.catch(() => {
        this.tagsPromise = null;
        this.verseIndex = null;
      });
    }
    return this.tagsPromise;
  }

  private loadStrongs() {
    if (!this.strongsPromise) {
      this.strongsPromise = this.loadJsonBytes(STRONGS_URL).then((bytes) => {
        const raw = JSON.parse(new TextDecoder().decode(bytes)) as Record<
          string,
          { w: string; t: string; p: string; d: string; o: string }
        >;
        this.searchIndex = Object.keys(raw)
          .sort((a, b) => (a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a.localeCompare(b)))
          .map((num) => ({ num, t: raw[num].t, w: raw[num].w, d: raw[num].d }));
        return raw;
      });
      this.strongsPromise.catch(() => {
        this.strongsPromise = null;
        this.searchIndex = null;
      });
    }
    return this.strongsPromise;
  }

  async load(): Promise<LexiconData> {
    const [tags] = await Promise.all([this.loadTags(), this.loadStrongs()]);
    return { books: tags.books, verseCount: tags.verses.length };
  }

  /** Tagged KJV text for one verse, or null when out of range. */
  async getVerseText(bookIndex: number, chapter: number, verse: number): Promise<string | null> {
    await this.load();
    return this.verseIndex?.get(`${bookIndex}|${chapter}|${verse}`) ?? null;
  }

  async getEntry(num: string): Promise<StrongEntry | null> {
    const normalized = normalizeStrongNumber(num);
    if (!normalized) return null;
    const raw = (await this.loadStrongs())[normalized];
    if (!raw) return null;
    return {
      num: normalized,
      word: raw.w,
      transliteration: raw.t,
      partOfSpeech: raw.p,
      definition: raw.d,
      occurrences: raw.o,
    };
  }

  async search(query: string, limit = 40): Promise<StrongEntry[]> {
    await this.loadStrongs();
    const raw = await this.strongsPromise!;
    const idx = this.searchIndex!;
    const q = query.trim();
    if (!q) return [];
    const numMatch = normalizeStrongNumber(q);
    if (numMatch && raw[numMatch]) return [toEntry(numMatch, raw[numMatch])];
    // Bare number without a language prefix: try Hebrew first, then Greek.
    if (/^\d{1,5}$/.test(q)) {
      const out: StrongEntry[] = [];
      for (const prefix of ["H", "G"]) {
        const candidate = raw[`${prefix}${q}`];
        if (candidate) out.push(toEntry(`${prefix}${q}`, candidate));
      }
      if (out.length) return out;
    }
    const needle = q.toLowerCase();
    const results: StrongEntry[] = [];
    for (const row of idx) {
      if (
        row.t.toLowerCase().includes(needle) ||
        row.w.toLowerCase().includes(needle) ||
        row.d.toLowerCase().includes(needle)
      ) {
        results.push(toEntry(row.num, raw[row.num]));
        if (results.length >= limit) break;
      }
    }
    return results;
  }
}

function toEntry(num: string, raw: { w: string; t: string; p: string; d: string; o: string }): StrongEntry {
  return {
    num,
    word: raw.w,
    transliteration: raw.t,
    partOfSpeech: raw.p,
    definition: raw.d,
    occurrences: raw.o,
  };
}

/** "h430", "H430", "G26", "  g26 " -> canonical "H430"/"G26"; otherwise null. */
export function normalizeStrongNumber(input: string): string | null {
  const m = /^\s*([HG])0*(\d{1,5})\s*$/i.exec(input);
  return m ? `${m[1].toUpperCase()}${Number(m[2])}` : null;
}

/**
 * Parse a tagged verse string into words with their Strong's references.
 * "created[H1254][H853]" -> { text: "created,", ... } punctuation stays with the word.
 */
export function parseTaggedText(text: string): TaggedToken[] {
  const tokens: TaggedToken[] = [];
  for (const rawToken of text.split(/\s+/)) {
    if (!rawToken) continue;
    const m = TOKEN_RE.exec(rawToken);
    if (m && m[1]) {
      const refs = [...m[2].matchAll(REF_RE)].map((r) => r[1]);
      tokens.push({ text: m[1], refs });
    } else if (m && tokens.length) {
      // A tag that landed as its own bracket group attaches to the previous word.
      tokens[tokens.length - 1].refs.push(
        ...[...m[2].matchAll(REF_RE)].map((r) => r[1]),
      );
    } else {
      tokens.push({ text: rawToken, refs: [] });
    }
  }
  // Attach a trailing tag that landed on its own bracket group to the previous word.
  return tokens;
}

export const lexiconStore = new LexiconStore();
