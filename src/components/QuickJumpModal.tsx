import React, { useEffect, useMemo, useState } from "react";
import { BookOpen, Music, Zap, X } from "lucide-react";
import { ScriptureRef, Song } from "../types/domain";
import { formatReferenceLabel, parseScriptureReference } from "../lib/bibleParser";
import { bibleStore } from "../lib/bibleStore";
import {
  INITIAL_QUICK_FIND_STATE,
  QuickFindState,
  resolveQuickFindRef,
} from "../lib/quickFind";
import { QuickFindBar } from "./QuickFindBar";

interface QuickJumpModalProps {
  open: boolean;
  onClose: () => void;
  songs: Song[];
  translation: string;
  kjvReady?: boolean;
  onGoLiveScripture: (ref: ScriptureRef) => void;
  onGoLiveSong: (song: Song) => void;
}

/**
 * Ctrl+K Quick Jump Box with EasyWorship's exact Quick-Find flow (PRD v1.2):
 *   Type book ("gen", "1 co") -> Space -> Chapter -> Space -> Verse -> Enter -> Live!
 *   Backspace steps back a level; Escape clears (or closes when empty).
 *   Also supports direct song title jump and keyword scripture search.
 */
export const QuickJumpModal: React.FC<QuickJumpModalProps> = ({
  open,
  onClose,
  songs,
  translation,
  kjvReady = true,
  onGoLiveScripture,
  onGoLiveSong,
}) => {
  const [qfState, setQfState] = useState<QuickFindState>({ ...INITIAL_QUICK_FIND_STATE });

  useEffect(() => {
    if (open) {
      setQfState({ ...INITIAL_QUICK_FIND_STATE });
    }
  }, [open]);

  const rawBookText = qfState.stage === "book" ? qfState.bookInput.trim() : "";

  // Check either staged Quick-Find reference OR a full pasted reference like "John 3:16"
  const activeRef = useMemo(() => {
    const staged = resolveQuickFindRef(
      qfState,
      (b) => (kjvReady ? bibleStore.getChapterCount(b, translation) : 150),
      (b, c) => (kjvReady ? bibleStore.getVerseCount(b, c, translation) : 176)
    );
    if (staged) return staged;
    if (rawBookText) {
      const fullParsed = parseScriptureReference(rawBookText);
      if (fullParsed) {
        return {
          book: fullParsed.book,
          chapter: fullParsed.chapter,
          verseStart: fullParsed.verseStart,
          verseEnd: fullParsed.verseEnd,
        };
      }
    }
    return null;
  }, [qfState, rawBookText, kjvReady, translation]);

  const previewVerses = useMemo(() => {
    if (!activeRef) return [];
    return bibleStore.getVerseRange({
      ...activeRef,
      translation,
    });
  }, [activeRef, translation]);

  const matchingSongs = useMemo(() => {
    if (qfState.stage !== "book") return [];
    const q = rawBookText.toLowerCase();
    if (!q) return songs.slice(0, 5);
    return songs
      .filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.author.toLowerCase().includes(q) ||
          s.sections.some((sec) => sec.lines.toLowerCase().includes(q))
      )
      .slice(0, 5);
  }, [qfState.stage, rawBookText, songs]);

  const keywordHits = useMemo(() => {
    if (qfState.stage !== "book" || activeRef || rawBookText.length < 3) return [];
    return bibleStore.searchKeyword(rawBookText, translation, 5);
  }, [qfState.stage, activeRef, rawBookText, translation]);

  if (!open) return null;

  const commitScripture = (ref: {
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
  }) => {
    onGoLiveScripture({ ...ref, translation });
    onClose();
  };

  const handleFreeTextEnter = (text: string) => {
    const fullParsed = parseScriptureReference(text);
    if (fullParsed) {
      commitScripture(fullParsed);
      return;
    }
    if (matchingSongs.length > 0) {
      onGoLiveSong(matchingSongs[0]);
      onClose();
      return;
    }
    if (keywordHits.length > 0) {
      const h = keywordHits[0];
      commitScripture({
        book: h.book,
        chapter: h.chapter,
        verseStart: h.verse,
        verseEnd: h.verse,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 pt-[11vh] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#D4AF37]/40 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-neutral-800 px-3.5 py-3">
          <div className="flex-1">
            <QuickFindBar
              state={qfState}
              onStateChange={setQfState}
              translation={translation}
              kjvReady={kjvReady}
              autoFocus
              placeholder='EasyWorship Quick-Find: "gen" ␣ "1" ␣ "26" ↵  •  or song title / keyword'
              onGoLive={commitScripture}
              onEscapeWhenEmpty={onClose}
              onFreeTextEnter={handleFreeTextEnter}
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-3 space-y-3">
          {activeRef && (
            <button
              type="button"
              onClick={() => commitScripture(activeRef)}
              className="flex w-full items-start gap-3 rounded-xl border border-[#D4AF37]/50 bg-[#4A0E1E]/50 p-3.5 text-left hover:bg-[#4A0E1E]/75 transition"
            >
              <Zap className="mt-0.5 h-5 w-5 shrink-0 text-[#D4AF37]" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#FBF7F0]">
                    {formatReferenceLabel(
                      activeRef.book,
                      activeRef.chapter,
                      activeRef.verseStart,
                      activeRef.verseEnd
                    )}{" "}
                    ({translation})
                  </span>
                  <span className="rounded bg-[#D4AF37] px-2 py-0.5 text-xs font-bold text-[#24060F]">
                    {qfState.stage === "book"
                      ? "SPACE → CH  •  ENTER → LIVE"
                      : qfState.stage === "chapter"
                      ? "SPACE → VERSE  •  ENTER → LIVE"
                      : "ENTER → GO LIVE"}
                  </span>
                </div>
                <p className="mt-1 line-clamp-3 text-sm text-neutral-200">
                  {previewVerses.map((v) => `${v.verse} ${v.text}`).join(" ") ||
                    "Verse text loading..."}
                </p>
              </div>
            </button>
          )}

          {matchingSongs.length > 0 && (
            <div>
              <div className="mb-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Songs
              </div>
              <div className="space-y-1">
                {matchingSongs.map((song) => (
                  <button
                    key={song.id}
                    type="button"
                    onClick={() => {
                      onGoLiveSong(song);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left hover:bg-neutral-800"
                  >
                    <div className="flex items-center gap-2.5">
                      <Music className="h-4 w-4 text-[#D4AF37]" />
                      <div>
                        <div className="text-sm font-medium text-neutral-100">{song.title}</div>
                        <div className="text-xs text-neutral-400">
                          {song.author} • {song.sections.length} slides
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-neutral-400">Go Live</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {keywordHits.length > 0 && (
            <div>
              <div className="mb-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Scripture Keyword Matches ({translation})
              </div>
              <div className="space-y-1">
                {keywordHits.map((hit) => (
                  <button
                    key={`${hit.book}-${hit.chapter}-${hit.verse}`}
                    type="button"
                    onClick={() =>
                      commitScripture({
                        book: hit.book,
                        chapter: hit.chapter,
                        verseStart: hit.verse,
                        verseEnd: hit.verse,
                      })
                    }
                    className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-neutral-800"
                  >
                    <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F0D78C]">
                        {hit.book} {hit.chapter}:{hit.verse}
                      </div>
                      <div className="line-clamp-2 text-xs text-neutral-300">{hit.text}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-neutral-800 bg-neutral-950/70 px-4 py-2 text-[10px] text-neutral-400">
          <span>
            <strong className="text-neutral-200">Book</strong> → <kbd className="rounded bg-neutral-800 px-1">Space</kbd> → <strong className="text-neutral-200">Ch</strong> → <kbd className="rounded bg-neutral-800 px-1">Space</kbd> → <strong className="text-neutral-200">Verse</strong> → <kbd className="rounded bg-neutral-800 px-1">Enter</kbd>
          </span>
          <span>
            <kbd className="rounded bg-neutral-800 px-1">Backspace</kbd> step back • <kbd className="rounded bg-neutral-800 px-1">Esc</kbd> clear
          </span>
        </div>
      </div>
    </div>
  );
};
