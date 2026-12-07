import { CANONICAL_BOOKS } from "./bibleParser";

export type QuickFindStage = "book" | "chapter" | "verse";

export interface QuickFindState {
  stage: QuickFindStage;
  bookInput: string;
  selectedBook: string | null;
  chapterInput: string;
  selectedChapter: number | null;
  verseInput: string;
}

export interface QuickFindResolvedRef {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}

const SINGLE_CHAPTER_BOOKS = new Set(["Obadiah", "Philemon", "2 John", "3 John", "Jude"]);

export const INITIAL_QUICK_FIND_STATE: QuickFindState = {
  stage: "book",
  bookInput: "",
  selectedBook: null,
  chapterInput: "",
  selectedChapter: null,
  verseInput: "",
};

/**
 * Autocompletes a partial Bible book input in EasyWorship order:
 * 1. Exact canonical or alias match ("jude" -> Jude, "ps" -> Psalms, "1 co" -> 1 Corinthians)
 * 2. Canonical name prefix match ("gen" -> Genesis, "1 co" -> 1 Corinthians)
 * 3. Alias prefix match ("1co" -> 1 Corinthians, "rom" -> Romans)
 *
 * Returns null if input is empty, only a leading ordinal ("1", "2", "3"), or matches no book.
 */
export function autocompleteBibleBook(rawInput: string): string | null {
  const cleaned = rawInput
    .toLowerCase()
    .replace(/\bfirst\b/g, "1")
    .replace(/\bsecond\b/g, "2")
    .replace(/\bthird\b/g, "3")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return null;
  // Wait for letters after "1", "2", "3" so operator can type "1 co", "2 ti", "3 jn"
  if (/^[123]$/.test(cleaned)) return null;

  // 1. Exact canonical or alias match
  for (const entry of CANONICAL_BOOKS) {
    if (entry.canonical.toLowerCase() === cleaned || entry.aliases.includes(cleaned)) {
      return entry.canonical;
    }
  }

  // 2. Canonical prefix match (e.g. "gen" -> "Genesis", "1 co" -> "1 Corinthians")
  for (const entry of CANONICAL_BOOKS) {
    if (entry.canonical.toLowerCase().startsWith(cleaned)) {
      return entry.canonical;
    }
  }

  // 3. Alias prefix match (e.g. "1co" -> "1 Corinthians", "exod" -> "Exodus")
  const compact = cleaned.replace(/\s+/g, "");
  for (const entry of CANONICAL_BOOKS) {
    if (entry.aliases.some((a) => a.startsWith(cleaned) || a.replace(/\s+/g, "").startsWith(compact))) {
      return entry.canonical;
    }
  }

  return null;
}

/**
 * Computes the inline ghost completion suffix when `bookInput` is a clean prefix of the matched book.
 * Example: bookInput="gen", match="Genesis" -> "esis".
 */
export function getBookGhostSuffix(bookInput: string, matchedBook: string | null): string {
  if (!matchedBook || !bookInput) return "";
  if (matchedBook.toLowerCase().startsWith(bookInput.toLowerCase())) {
    return matchedBook.slice(bookInput.length);
  }
  return "";
}

export function parseVerseInputRange(raw: string): { verseStart: number; verseEnd: number } | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const m = /^(\d{1,3})(?:\s*-\s*(\d{1,3}))?$/.exec(cleaned);
  if (!m) return null;
  const start = parseInt(m[1], 10);
  const end = m[2] ? parseInt(m[2], 10) : start;
  if (!start || start < 1) return null;
  return { verseStart: start, verseEnd: Math.max(start, end) };
}

/**
 * Resolves the current QuickFindState into a concrete Bible reference whenever a book is selected/matched.
 */
export function resolveQuickFindRef(
  state: QuickFindState,
  getChapterCount?: (book: string) => number,
  getVerseCount?: (book: string, chapter: number) => number
): QuickFindResolvedRef | null {
  const book = state.selectedBook ?? autocompleteBibleBook(state.bookInput);
  if (!book) return null;

  const maxCh = getChapterCount ? Math.max(1, getChapterCount(book)) : 150;
  let chapter = state.selectedChapter ?? (state.chapterInput ? parseInt(state.chapterInput, 10) : 1);
  if (!Number.isFinite(chapter) || chapter < 1) chapter = 1;
  chapter = Math.min(chapter, maxCh);

  const maxV = getVerseCount ? Math.max(1, getVerseCount(book, chapter)) : 176;
  const parsedRange = parseVerseInputRange(state.verseInput);
  const verseStart = Math.min(parsedRange?.verseStart ?? 1, maxV);
  const verseEnd = Math.min(Math.max(verseStart, parsedRange?.verseEnd ?? verseStart), maxV);

  return { book, chapter, verseStart, verseEnd };
}

export interface QuickFindKeyResult {
  nextState: QuickFindState;
  handled: boolean;
  submitRef?: QuickFindResolvedRef;
  escapedWhenEmpty?: boolean;
}

/**
 * Pure keystroke reducer implementing EasyWorship's exact Quick-Find rhythm:
 * - Book mode: Space accepts autocompleted book -> Chapter mode (or Verse mode for 1-ch books)
 *   Exception: "1", "2", "3" + Space keeps typing ("1 co" -> 1 Corinthians).
 * - Chapter mode: digits select chapter; Space or ':' accepts chapter -> Verse mode;
 *   Backspace on empty -> Book mode; Enter -> Go Live (chapter:1).
 * - Verse mode: digits (or range 4-7) select verse; Enter -> Go Live;
 *   Backspace on empty -> Chapter mode (or Book mode for 1-ch books).
 * - Escape: clears to empty Book mode (or signals escapedWhenEmpty if already empty).
 */
export function handleQuickFindKeyDown(
  state: QuickFindState,
  key: string,
  getChapterCount?: (book: string) => number,
  getVerseCount?: (book: string, chapter: number) => number
): QuickFindKeyResult {
  if (key === "Escape") {
    const isAlreadyEmpty =
      state.stage === "book" && !state.bookInput && !state.selectedBook;
    if (isAlreadyEmpty) {
      return { nextState: state, handled: true, escapedWhenEmpty: true };
    }
    return { nextState: { ...INITIAL_QUICK_FIND_STATE }, handled: true };
  }

  if (state.stage === "book") {
    // Space or Tab accepts an autocompleted book (unless typing "1 ", "2 ", "3 " or searching non-book text)
    if (key === " " || key === "Tab" || key === ":") {
      const trimmed = state.bookInput.trim();
      if (/^[123]$/.test(trimmed)) {
        return { nextState: state, handled: false };
      }
      const matched = autocompleteBibleBook(trimmed);
      if (matched) {
        if (SINGLE_CHAPTER_BOOKS.has(matched)) {
          return {
            nextState: {
              stage: "verse",
              bookInput: matched,
              selectedBook: matched,
              chapterInput: "1",
              selectedChapter: 1,
              verseInput: "",
            },
            handled: true,
          };
        }
        return {
          nextState: {
            stage: "chapter",
            bookInput: matched,
            selectedBook: matched,
            chapterInput: "",
            selectedChapter: null,
            verseInput: "",
          },
          handled: true,
        };
      }
      return { nextState: state, handled: false };
    }

    if (key === "Enter") {
      const ref = resolveQuickFindRef(state, getChapterCount, getVerseCount);
      if (ref) {
        return { nextState: state, handled: true, submitRef: ref };
      }
      return { nextState: state, handled: false };
    }

    return { nextState: state, handled: false };
  }

  if (state.stage === "chapter") {
    if (key === "Backspace" && state.chapterInput === "") {
      return {
        nextState: {
          stage: "book",
          bookInput: state.selectedBook ?? state.bookInput,
          selectedBook: null,
          chapterInput: "",
          selectedChapter: null,
          verseInput: "",
        },
        handled: true,
      };
    }

    if (key === " " || key === ":" || key === "Tab") {
      const book = state.selectedBook!;
      const maxCh = getChapterCount ? Math.max(1, getChapterCount(book)) : 150;
      const parsed = state.chapterInput ? parseInt(state.chapterInput, 10) : 1;
      const ch = Math.max(1, Math.min(Number.isFinite(parsed) ? parsed : 1, maxCh));
      return {
        nextState: {
          ...state,
          stage: "verse",
          chapterInput: String(ch),
          selectedChapter: ch,
          verseInput: "",
        },
        handled: true,
      };
    }

    if (key === "Enter") {
      const ref = resolveQuickFindRef(state, getChapterCount, getVerseCount);
      if (ref) {
        return { nextState: state, handled: true, submitRef: ref };
      }
      return { nextState: state, handled: true };
    }

    return { nextState: state, handled: false };
  }

  // Stage: "verse"
  if (key === "Backspace" && state.verseInput === "") {
    if (state.selectedBook && SINGLE_CHAPTER_BOOKS.has(state.selectedBook)) {
      return {
        nextState: {
          stage: "book",
          bookInput: state.selectedBook,
          selectedBook: null,
          chapterInput: "",
          selectedChapter: null,
          verseInput: "",
        },
        handled: true,
      };
    }
    return {
      nextState: {
        ...state,
        stage: "chapter",
        selectedChapter: null,
        verseInput: "",
      },
      handled: true,
    };
  }

  if (key === "Enter") {
    const ref = resolveQuickFindRef(state, getChapterCount, getVerseCount);
    if (ref) {
      return { nextState: state, handled: true, submitRef: ref };
    }
    return { nextState: state, handled: true };
  }

  return { nextState: state, handled: false };
}

export function handleQuickFindInputChange(
  state: QuickFindState,
  value: string
): QuickFindState {
  if (state.stage === "book") {
    return { ...state, bookInput: value, selectedBook: null };
  }
  if (state.stage === "chapter") {
    const digitsOnly = value.replace(/[^0-9]/g, "").slice(0, 3);
    return { ...state, chapterInput: digitsOnly };
  }
  // Verse stage allows digits and optional hyphen range ("16" or "28-30")
  const verseChars = value.replace(/[^0-9-]/g, "").slice(0, 7);
  return { ...state, verseInput: verseChars };
}
