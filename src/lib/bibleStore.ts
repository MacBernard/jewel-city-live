import {
  BibleSearchHit,
  BibleTranslationMeta,
  RawBibleBook,
  ScriptureRef,
  TranslationAvailabilityStatus,
} from "../types/domain";
import { CANONICAL_BOOKS, registerVerseCountResolver } from "./bibleParser";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "./bibleCatalog";
import { ApiBibleEntry, loadApiBibleKey } from "./apiBibleClient";
import { isTauriRuntime, tauriDbGetCollection, tauriDbUpsert } from "./tauriBridge";

/**
 * Offline-first pluggable Bible Store for Jewel City Presenter (PRD Section 06).
 * - Path 1: Ships with 4 bundled public-domain offline texts (KJV, ASV, BBE, WEB).
 * - Path 2: Connects API.Bible for the remaining 14 translations (NIV, NLT, TPT, MSG, AMP,
 *   NKJV, ESV, NASB, NET, ERV, HAU, YOR, IGB, PCM), caching full text locally in SQLite
 *   (`bible_packs` namespace) on first selection so it works 100% offline afterwards.
 */

const BIBLE_PACK_NAMESPACE = "bible_packs";
const LS_CACHED_INDEX_KEY = "jcl_v1_cached_bible_codes";
const LS_CACHED_PACK_PREFIX = "jcl_v1_bible_pack_";

interface PersistedBiblePack {
  id: string; // translation code
  meta: BibleTranslationMeta;
  books: RawBibleBook[];
  cachedAt: string;
}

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
  private cachedLoaded = false;
  private listeners = new Set<(code: string) => void>();

  /** Subscribe to newly loaded or downloaded translations (used by Pass B2 vector index). */
  onTranslationLoaded(listener: (code: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Returns loaded translation snapshots for local indexing (read-only). */
  getLoadedTranslationsSnapshot(): LoadedTranslation[] {
    return Array.from(this.loaded.values());
  }

  constructor() {
    for (const meta of JEWEL_CITY_TRANSLATION_CATALOG) {
      this.catalog.set(meta.code.toUpperCase(), { ...meta });
    }
  }

  /**
   * Loads KJV immediately (guaranteed offline floor), then eagerly loads all bundled
   * public-domain packs (ASV, BBE, WEB) + any locally cached API.Bible / JSON packs from SQLite.
   */
  async ensureBundledLoaded(): Promise<string[]> {
    await this.loadBundledTranslation("KJV");
    const extras = ["ASV", "BBE", "WEB"];
    await Promise.allSettled([
      ...extras.map((code) => this.loadBundledTranslation(code)),
      this.loadCachedTranslations(),
    ]);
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
        this.registerTranslation(
          {
            ...meta,
            bundled: true,
            installed: true,
            availabilityStatus: "bundled",
          },
          rawBooks
        );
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

  /**
   * Restores any previously downloaded API.Bible or church-imported Bible packs
   * from SQLite (Tauri) or localStorage (browser preview) for 100% offline use.
   */
  async loadCachedTranslations(): Promise<string[]> {
    if (this.cachedLoaded) return this.listInstalledTranslations().map((t) => t.code);
    this.cachedLoaded = true;
    const restored: string[] = [];

    if (isTauriRuntime()) {
      try {
        const packs = await tauriDbGetCollection<PersistedBiblePack>(BIBLE_PACK_NAMESPACE);
        if (packs) {
          for (const pack of packs) {
            if (pack?.meta?.code && Array.isArray(pack.books) && pack.books.length > 0) {
              this.registerTranslation(
                {
                  ...pack.meta,
                  bundled: false,
                  installed: true,
                  availabilityStatus: "downloaded",
                },
                pack.books
              );
              restored.push(pack.meta.code.toUpperCase());
            }
          }
        }
      } catch {
        // ignore sqlite errors on startup
      }
      return restored;
    }

    // Browser preview fallback cache
    try {
      const codes = JSON.parse(localStorage.getItem(LS_CACHED_INDEX_KEY) || "[]") as string[];
      for (const code of codes) {
        const raw = localStorage.getItem(LS_CACHED_PACK_PREFIX + code);
        if (!raw) continue;
        const pack = JSON.parse(raw) as PersistedBiblePack;
        if (pack?.meta?.code && Array.isArray(pack.books) && pack.books.length > 0) {
          this.registerTranslation(
            {
              ...pack.meta,
              bundled: false,
              installed: true,
              availabilityStatus: "downloaded",
            },
            pack.books
          );
          restored.push(pack.meta.code.toUpperCase());
        }
      }
    } catch {
      // ignore localStorage errors
    }
    return restored;
  }

  /**
   * Registers a downloaded/imported translation in memory AND persists it locally so
   * every future launch works 100% offline without re-fetching from API.Bible.
   */
  async registerAndCacheTranslation(
    meta: BibleTranslationMeta,
    rawBooks: RawBibleBook[]
  ): Promise<void> {
    const code = meta.code.toUpperCase();
    const cachedMeta: BibleTranslationMeta = {
      ...meta,
      code,
      bundled: false,
      installed: true,
      availabilityStatus: "downloaded",
    };
    this.registerTranslation(cachedMeta, rawBooks);

    const pack: PersistedBiblePack = {
      id: code,
      meta: cachedMeta,
      books: rawBooks,
      cachedAt: new Date().toISOString(),
    };

    if (isTauriRuntime()) {
      await tauriDbUpsert(BIBLE_PACK_NAMESPACE, code, pack);
      return;
    }

    try {
      const codes = JSON.parse(localStorage.getItem(LS_CACHED_INDEX_KEY) || "[]") as string[];
      if (!codes.includes(code)) {
        codes.push(code);
        localStorage.setItem(LS_CACHED_INDEX_KEY, JSON.stringify(codes));
      }
      localStorage.setItem(LS_CACHED_PACK_PREFIX + code, JSON.stringify(pack));
    } catch {
      // Browser localStorage quota (~5MB) may reject full Bible JSON; SQLite in Tauri has no such limit.
    }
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
    const isBundled = Boolean(meta.bundled || existingCatalog?.bundled);
    const mergedMeta: BibleTranslationMeta = {
      ...(existingCatalog ?? meta),
      ...meta,
      code,
      bundled: isBundled,
      installed: true,
      availabilityStatus: isBundled ? "bundled" : "downloaded",
    };

    this.catalog.set(code, mergedMeta);
    this.loaded.set(code, {
      meta: mergedMeta,
      books: normalizedBooks,
      byName,
    });
    for (const listener of this.listeners) {
      try {
        listener(code);
      } catch {
        // never break translation registration on observer errors
      }
    }
  }

  /**
   * Updates catalog entries dynamically after querying `GET /v1/bibles` with the user's API.Bible key.
   */
  applyApiBibleCatalog(
    matches: Record<string, ApiBibleEntry>,
    hasApiKey: boolean
  ): void {
    for (const [code, meta] of this.catalog.entries()) {
      if (this.loaded.has(code) || meta.bundled) {
        this.catalog.set(code, {
          ...meta,
          installed: this.loaded.has(code),
          availabilityStatus: meta.bundled ? "bundled" : "downloaded",
        });
        continue;
      }

      const matched = matches[code];
      if (!hasApiKey) {
        this.catalog.set(code, {
          ...meta,
          apiBibleId: undefined,
          availabilityStatus: meta.apiBibleExpected === false ? "unavailable" : "needs_api_key",
        });
      } else if (matched) {
        this.catalog.set(code, {
          ...meta,
          apiBibleId: matched.id,
          availabilityStatus: "ready_to_download",
          followUpNote: undefined,
        });
      } else {
        this.catalog.set(code, {
          ...meta,
          apiBibleId: undefined,
          availabilityStatus: "unavailable",
          followUpNote:
            meta.followUpNote ||
            "Not enabled on your API.Bible key — enable it in your API.Bible dashboard / publisher tier or import a local JSON pack.",
        });
      }
    }
  }

  getStatus(code: string, hasApiKey = Boolean(loadApiBibleKey().trim())): TranslationAvailabilityStatus {
    const upper = code.toUpperCase();
    const meta = this.catalog.get(upper);
    if (!meta) return "unavailable";
    if (this.loaded.has(upper)) {
      return meta.bundled ? "bundled" : "downloaded";
    }
    if (meta.availabilityStatus) {
      if (meta.availabilityStatus === "ready_to_download" && !hasApiKey) {
        return "needs_api_key";
      }
      return meta.availabilityStatus;
    }
    if (meta.apiBibleExpected === false) return "unavailable";
    return hasApiKey ? "ready_to_download" : "needs_api_key";
  }

  /** Returns the entire 18-translation Jewel City catalog with real availability statuses. */
  listCatalog(): BibleTranslationMeta[] {
    return Array.from(this.catalog.values());
  }

  /** Returns only translations whose full text is currently available offline (bundled + downloaded). */
  listInstalledTranslations(): BibleTranslationMeta[] {
    return Array.from(this.loaded.values()).map((t) => t.meta);
  }

  /**
   * Returns every translation marked available for Pass B uncited scripture matching
   * (bundled + downloaded + API.Bible-available — never limited to just the bundled set).
   */
  listAvailableForPassB(): BibleTranslationMeta[] {
    return Array.from(this.catalog.values()).filter(
      (m) => m.installed || m.availabilityStatus !== "unavailable"
    );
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
    if (!ch || ch.length === 0) return [];
    if (ref.verseStart < 1 || ref.verseStart > ch.length) return [];
    const start = ref.verseStart;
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
        if (lastCh === 0) return null;
        const lastV = prevBook.chapters[lastCh - 1]?.length ?? 0;
        if (lastV === 0) return null;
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

registerVerseCountResolver((book, chapter) => {
  const installed = bibleStore.listInstalledTranslations();
  if (installed.length === 0) return null;
  const preferred = bibleStore.isInstalled("KJV") ? "KJV" : installed[0].code;
  // If the translation doesn't contain this book at all (e.g. NT-only pack), skip verse-level check
  const bk = bibleStore.getBook(book, preferred);
  if (!bk) return null;
  return bibleStore.getVerseCount(book, chapter, preferred);
});
