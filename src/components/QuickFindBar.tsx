import React, { useEffect, useRef } from "react";
import { BookOpen, Search, X } from "lucide-react";
import {
  autocompleteBibleBook,
  getBookGhostSuffix,
  handleQuickFindInputChange,
  handleQuickFindKeyDown,
  INITIAL_QUICK_FIND_STATE,
  QuickFindResolvedRef,
  QuickFindState,
  resolveQuickFindRef,
} from "../lib/quickFind";
import { bibleStore } from "../lib/bibleStore";

interface QuickFindBarProps {
  state: QuickFindState;
  onStateChange: (next: QuickFindState) => void;
  translation: string;
  kjvReady: boolean;
  autoFocus?: boolean;
  focusTrigger?: number;
  placeholder?: string;
  onGoLive: (ref: QuickFindResolvedRef) => void;
  onSelectionSync?: (ref: QuickFindResolvedRef) => void;
  onEscapeWhenEmpty?: () => void;
  /** Fired whenever the bar is fully cleared (X button or Escape), so hosts can
   *  also deselect their Book / Chapter / Verse pickers and search the whole Bible. */
  onClear?: () => void;
  onFreeTextEnter?: (rawText: string) => void;
  compact?: boolean;
}

/**
 * EasyWorship-style Quick-Find input bar (PRD v1.2).
 * Shared identically by the Scripture Browser AND the Ctrl+K Quick Jump modal:
 *   Type book ("gen", "1 co") -> Space -> Chapter digits -> Space -> Verse digits -> Enter (Go Live!)
 *   Backspace steps back a level; Escape clears.
 */
export const QuickFindBar: React.FC<QuickFindBarProps> = ({
  state,
  onStateChange,
  translation,
  kjvReady,
  autoFocus = false,
  focusTrigger = 0,
  placeholder = 'Quick-Find: type "gen" ␣ "1" ␣ "26" ↵ (or keyword)',
  onGoLive,
  onSelectionSync,
  onEscapeWhenEmpty,
  onClear,
  onFreeTextEnter,
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus || focusTrigger > 0) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [autoFocus, focusTrigger]);

  const getChCount = (book: string) =>
    kjvReady ? bibleStore.getChapterCount(book, translation) : 150;
  const getVCount = (book: string, ch: number) =>
    kjvReady ? bibleStore.getVerseCount(book, ch, translation) : 176;

  // Keep the mouse picker synced live whenever Book / Chapter / Verse changes
  useEffect(() => {
    if (!onSelectionSync) return;
    const resolved = resolveQuickFindRef(state, getChCount, getVCount);
    if (resolved) {
      onSelectionSync(resolved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.stage, state.selectedBook, state.chapterInput, state.selectedChapter, state.verseInput]);

  const matchedBook =
    state.stage === "book" ? autocompleteBibleBook(state.bookInput) : state.selectedBook;
  const ghostSuffix =
    state.stage === "book" ? getBookGhostSuffix(state.bookInput, matchedBook) : "";

  const activeInputValue =
    state.stage === "book"
      ? state.bookInput
      : state.stage === "chapter"
      ? state.chapterInput
      : state.verseInput;

  const currentMaxChapters =
    state.selectedBook && kjvReady ? bibleStore.getChapterCount(state.selectedBook, translation) : null;
  const currentMaxVerses =
    state.selectedBook && state.selectedChapter && kjvReady
      ? bibleStore.getVerseCount(state.selectedBook, state.selectedChapter, translation)
      : null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const res = handleQuickFindKeyDown(state, e.key, getChCount, getVCount);
    if (res.handled) {
      e.preventDefault();
      if (res.escapedWhenEmpty) {
        onEscapeWhenEmpty?.();
        return;
      }
      if (res.nextState !== state) {
        onStateChange(res.nextState);
      }
      if (e.key === "Escape") {
        onClear?.();
      }
      if (res.submitRef) {
        onGoLive(res.submitRef);
      }
      return;
    }

    // If in book mode with free text (not matching a Bible book) and user hits Enter -> fallback handler
    if (e.key === "Enter" && state.stage === "book" && state.bookInput.trim()) {
      e.preventDefault();
      onFreeTextEnter?.(state.bookInput.trim());
    }
  };

  const hasAnyValue =
    state.stage !== "book" || Boolean(state.bookInput) || Boolean(state.selectedBook);

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      className={`flex min-w-0 w-full items-center gap-1.5 overflow-hidden rounded-lg border border-neutral-700 bg-neutral-900 focus-within:border-blue-500 transition ${
        compact ? "px-2 py-1" : "px-3 py-2"
      }`}
    >
      {state.stage === "book" ? (
        <Search className="h-3.5 w-3.5 shrink-0 text-blue-400" />
      ) : (
        <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-400" />
      )}

      {/* Accepted stage tokens (Book chip, Chapter chip) */}
      {state.selectedBook && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStateChange({
              stage: "book",
              bookInput: state.selectedBook ?? "",
              selectedBook: null,
              chapterInput: "",
              selectedChapter: null,
              verseInput: "",
            });
            inputRef.current?.focus();
          }}
          className="shrink-0 rounded bg-blue-950/50 border border-blue-500/50 px-1.5 py-0.5 text-xs font-bold text-blue-300 hover:bg-blue-900/60"
          title="Click or Backspace to change Book"
        >
          {state.selectedBook}
        </button>
      )}

      {state.selectedChapter !== null && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStateChange({
              ...state,
              stage: "chapter",
              selectedChapter: null,
              verseInput: "",
            });
            inputRef.current?.focus();
          }}
          className="shrink-0 rounded bg-blue-950/40 border border-blue-500/50 px-1.5 py-0.5 font-mono text-xs font-bold text-neutral-100"
          title="Click or Backspace to change Chapter"
        >
          Ch {state.selectedChapter}
        </button>
      )}

      {/* Input with inline EasyWorship ghost autocomplete */}
      <div className="relative flex-1 min-w-[70px] overflow-hidden">
        {state.stage === "book" && ghostSuffix && (
          <div className="pointer-events-none absolute inset-0 flex items-center text-xs whitespace-pre overflow-hidden">
            <span className="invisible">{state.bookInput}</span>
            <span className="text-blue-400/55 font-medium">{ghostSuffix}</span>
          </div>
        )}
        <input
          ref={inputRef}
          value={activeInputValue}
          onChange={(e) => onStateChange(handleQuickFindInputChange(state, e.target.value))}
          onKeyDown={handleKeyDown}
          placeholder={
            state.stage === "book"
              ? placeholder
              : state.stage === "chapter"
              ? currentMaxChapters
                ? `Chapter (1–${currentMaxChapters}) → Space`
                : "Chapter → Space"
              : currentMaxVerses
              ? `Verse (1–${currentMaxVerses}, or 4-7) → Enter`
              : "Verse → Enter"
          }
          className="relative z-10 w-full bg-transparent text-xs text-white placeholder-neutral-500 outline-none"
        />
      </div>

      {/* Autocomplete hint pill when alias matched (e.g. "1 co" -> "1 Corinthians") */}
      {state.stage === "book" && matchedBook && !ghostSuffix && (
        <span className="hidden sm:inline shrink-0 rounded bg-blue-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-300">
          ␣ {matchedBook}
        </span>
      )}

      {/* Book / Chapter / Verse Mode Indicator */}
      <div className="flex shrink-0 items-center gap-0.5 rounded-md bg-neutral-950 p-0.5 text-[9px] font-bold uppercase tracking-wider border border-neutral-800">
        {(["book", "chapter", "verse"] as const).map((s) => (
          <span
            key={s}
            className={`rounded px-1.5 py-0.5 transition ${
              state.stage === s
                ? "bg-blue-600 text-white"
                : "text-neutral-500"
            }`}
          >
            {s === "book" ? "Book" : s === "chapter" ? "Ch" : "Verse"}
          </span>
        ))}
      </div>

      {hasAnyValue && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStateChange({ ...INITIAL_QUICK_FIND_STATE });
            onClear?.();
            inputRef.current?.focus();
          }}
          title="Clear Quick-Find (Esc)"
          className="shrink-0 rounded p-0.5 text-neutral-500 hover:bg-neutral-800 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};
