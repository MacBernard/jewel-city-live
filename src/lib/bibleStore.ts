import { BibleSearchHit, BibleTranslationMeta, RawBibleBook, ScriptureRef } from "../types/domain";
import { CANONICAL_BOOKS } from "./bibleParser";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "./bibleCatalog";

/**
 * Offline-first pluggable Bible Store for Jewel City Live (PRD v1.1).
 * - Ships with public-domain offline bundles (KJV, ASV, BBE, WEB).
 * - Maintains the full 18-translation Jewel City registry including Hausa, Yoruba, Igbo,
 *   and Nigerian Pidgin alongside the church's English translation set.
 * - Supports one-keystroke translation cycling (`T`) and cross-translation keyword search.
 */

function normalizeBookName(rawName: string): string {
  const lower = rawName.trim().toLowerCase();
  for (const entry of CANONICAL_BOOKS) {
    if (entry.canonical.toLowerCase() === lower || entry.aliases.includes(lower)) {
      return entry.canonical;
    }
  }
  return rawName.trim();
}

export interface LoadedTranslation {
  meta: BibleTranslationMeta;
  books: RawBibleBook[];
  byName: Map<string, RawBibleBook>;
}

class BibleStore {
  private catalog = new Map<string, BibleTranslationMeta>();
  private loaded = new Map<string, LoadedTranslation>();
  private loadingMap = new Map<string, Promise<boolean>>();

  constructor() {
    for (const meta of JEWEL_CITY_TRANSLATION_CATALOG) {
      this.catalog.set(meta.code.toUpperCase(), { ...meta });
    }
  }

  /**
   * Loads KJV immediately (guaranteed offline floor), then eagerly loads any other
   * bundled public-domain packs (ASV, BBE, WEB) present in /bibles/*.json.
   */
  async ensureBundledLoaded(): Promise<string[]> {
    await this.loadBundledTranslation("KJV");
    const extras = ["ASV", "BBE", "WEB"];
    await Promise.allSettled(extras.map((code) => this.loadBundledTranslation(code)));
    return this.listInstalledTranslations().map((t) => t.code);
  }

  async ensureKjvLoaded(): Promise<void> {
    await this.ensureBundledLoaded();
  }

  async loadBundledTranslation(code: string): Promise<boolean> {
    const upper = code.toUpperCase();
    if (this.loaded.has(upper)) return true;

    const existingPromise = this.loadingMap.get(upper);
    if (existingPromise) return existingPromise;

    const meta = this.catalog.get(upper);
    if (!meta?.bundlePath) return false;

    const promise = (async () => {
      try {
        const resp = await fetch(meta.bundlePath!);
        if (!resp.ok) return false;
        const rawBooks = (await resp.json()) as RawBibleBook[];
        if (!Array.isArray(rawBooks) || rawBooks.length === 0) return false;
        this.registerTranslation({ ...meta, installed: true }, rawBooks);
        return true;
      } catch {
        return false;
      } finally {
        this.loadingMap.delete(upper);
      }
    })();

    this.loadingMap.set(upper, promise);
    return promise;
  }

  registerTranslation(meta: BibleTranslationMeta, rawBooks: RawBibleBook[]): void {
    const code = meta.code.toUpperCase();
    const byName = new Map<string, RawBibleBook>();
    const normalizedBooks = rawBooks.map((bk) => {
      const canonical = normalizeBookName(bk.name);
      const copy: RawBibleBook = { ...bk, name: canonical };
      byName.set(canonical.toLowerCase(), copy);
      return copy;
    });

    const existingCatalog = this.catalog.get(code);
    const mergedMeta: BibleTranslationMeta = {
      ...(existingCatalog ?? meta),
      ...meta,
      code,
      installed: true,
    };

    this.catalog.set(code, mergedMeta);
    this.loaded.set(code, {
      meta: mergedMeta,
      books: normalizedBooks,
      byName,
    });
  }

  /** Returns the entire 18-translation Jewel City catalog (both installed and pending license/pack). */
  listCatalog(): BibleTranslationMeta[] {
    return Array.from(this.catalog.values());
  }

  /** Returns only translations whose full text is currently available offline. */
  listInstalledTranslations(): BibleTranslationMeta[] {
    return Array.from(this.loaded.values()).map((t) => t.meta);
  }

  listTranslations(): BibleTranslationMeta[] {
    const installed = this.listInstalledTranslations();
    return installed.length > 0 ? installed : [this.catalog.get("KJV")!];
  }

  isInstalled(code: string): boolean {
    return this.loaded.has(code.toUpperCase());
  }

  /** One-keystroke translation cycling (`T` forward, `Shift+T` backward). */
  cycleInstalledTranslation(currentCode: string, delta: 1 | -1 = 1): string {
    const installed = this.listInstalledTranslations().map((t) => t.code);
    if (installed.length === 0) return "KJV";
    const idx = installed.indexOf(currentCode.toUpperCase());
    if (idx === -1) return installed[0];
    const nextIdx = (idx + delta + installed.length) % installed.length;
    return installed[nextIdx];
  }

  getBooks(translationCode = "KJV"): RawBibleBook[] {
    const code = translationCode.toUpperCase();
    return (this.loaded.get(code) ?? this.loaded.get("KJV"))?.books ?? [];
  }

  getBook(bookName: string, translationCode = "KJV"): RawBibleBook | undefined {
    const code = translationCode.toUpperCase();
    const t = this.loaded.get(code) ?? this.loaded.get("KJV");
    if (!t) return undefined;
    return t.byName.get(normalizeBookName(bookName).toLowerCase());
  }

  getChapterCount(bookName: string, translationCode = "KJV"): number {
    return this.getBook(bookName, translationCode)?.chapters.length ?? 0;
  }

  getVerseCount(bookName: string, chapter: number, translationCode = "KJV"): number {
    const bk = this.getBook(bookName, translationCode);
    if (!bk || chapter < 1 || chapter > bk.chapters.length) return 0;
    return bk.chapters[chapter - 1].length;
  }

  getChapterVerses(
    bookName: string,
    chapter: number,
    translationCode = "KJV"
  ): { verse: number; text: string }[] {
    const bk = this.getBook(bookName, translationCode);
    if (!bk || chapter < 1 || chapter > bk.chapters.length) return [];
    return bk.chapters[chapter - 1].map((text, idx) => ({
      verse: idx + 1,
      text: cleanVerseText(text),
    }));
  }

  getVerseRange(ref: ScriptureRef): { verse: number; text: string }[] {
    const bk = this.getBook(ref.book, ref.translation);
    if (!bk) return [];
    const chIdx = ref.chapter - 1;
    if (chIdx < 0 || chIdx >= bk.chapters.length) return [];
    const ch = bk.chapters[chIdx];
    const start = Math.max(1, Math.min(ref.verseStart, ch.length));
    const end = Math.max(start, Math.min(ref.verseEnd, ch.length));
    const out: { verse: number; text: string }[] = [];
    for (let v = start; v <= end; v++) {
      out.push({ verse: v, text: cleanVerseText(ch[v - 1]) });
    }
    return out;
  }

  stepVerse(ref: ScriptureRef, delta: -1 | 1): ScriptureRef | null {
    const t = this.loaded.get(ref.translation.toUpperCase()) ?? this.loaded.get("KJV");
    if (!t) return null;
    const bookIdx = t.books.findIndex(
      (b) => b.name.toLowerCase() === normalizeBookName(ref.book).toLowerCase()
    );
    if (bookIdx === -1) return null;

    const bk = t.books[bookIdx];
    const chIdx = ref.chapter - 1;
    if (chIdx < 0 || chIdx >= bk.chapters.length) return null;

    if (delta === 1) {
      const nextVerse = ref.verseEnd + 1;
      if (nextVerse <= bk.chapters[chIdx].length) {
        return { ...ref, verseStart: nextVerse, verseEnd: nextVerse };
      }
      if (chIdx + 1 < bk.chapters.length) {
        return { ...ref, chapter: ref.chapter + 1, verseStart: 1, verseEnd: 1 };
      }
      if (bookIdx + 1 < t.books.length) {
        return {
          ...ref,
          book: t.books[bookIdx + 1].name,
          chapter: 1,
          verseStart: 1,
          verseEnd: 1,
        };
      }
      return null;
    } else {
      const prevVerse = ref.verseStart - 1;
      if (prevVerse >= 1) {
        return { ...ref, verseStart: prevVerse, verseEnd: prevVerse };
      }
      if (chIdx - 1 >= 0) {
        const prevChLen = bk.chapters[chIdx - 1].length;
        return { ...ref, chapter: ref.chapter - 1, verseStart: prevChLen, verseEnd: prevChLen };
      }
      if (bookIdx - 1 >= 0) {
        const prevBook = t.books[bookIdx - 1];
        const lastCh = prevBook.chapters.length;
        const lastV = prevBook.chapters[lastCh - 1].length;
        return {
          ...ref,
          book: prevBook.name,
          chapter: lastCh,
          verseStart: lastV,
          verseEnd: lastV,
        };
      }
      return null;
    }
  }

  /** Searches either a single translation or ALL installed translations (`translationCode = "ALL"`). */
  searchKeyword(query: string, translationCode = "KJV", limit = 40): BibleSearchHit[] {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];

    const targets: LoadedTranslation[] =
      translationCode.toUpperCase() === "ALL"
        ? Array.from(this.loaded.values())
        : [this.loaded.get(translationCode.toUpperCase()) ?? this.loaded.get("KJV")].filter(
            (x): x is LoadedTranslation => Boolean(x)
          );

    const terms = q.split(/\s+/).filter(Boolean);
    const hits: BibleSearchHit[] = [];

    for (const t of targets) {
      for (const bk of t.books) {
        for (let c = 0; c < bk.chapters.length; c++) {
          const ch = bk.chapters[c];
          for (let v = 0; v < ch.length; v++) {
            const text = cleanVerseText(ch[v]);
            const lower = text.toLowerCase();
            if (terms.every((term) => lower.includes(term))) {
              hits.push({
                book: bk.name,
                chapter: c + 1,
                verse: v + 1,
                text,
                translation: t.meta.code,
              });
              if (hits.length >= limit) return hits;
            }
          }
        }
      }
    }
    return hits;
  }
}

export function cleanVerseText(raw: string): string {
  return raw.replace(/\{([^}]+)\}/g, "$1").replace(/\s+/g, " ").trim();
}

export const bibleStore = new BibleStore();
