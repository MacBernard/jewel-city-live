import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Loader2, Search, Languages } from "lucide-react";
import {
  lexiconStore,
  parseTaggedText,
  StrongEntry,
  TaggedToken,
} from "../lib/lexiconStore";

const MAX_CHAPTERS = 150;

/**
 * Lexicon tab (PRD: Word Study) - offline Strong's Hebrew/Greek word study.
 * Browse any KJV verse with its Strong's tags, tap a word to read the full
 * Hebrew/Greek entry, or search the dictionary directly. All data ships with
 * the app; nothing here touches the network.
 */
export function LexiconView() {
  const [books, setBooks] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bookIdx, setBookIdx] = useState(1); // 1-based
  const [chapter, setChapter] = useState(1);
  const [verse, setVerse] = useState(1);
  const [verseText, setVerseText] = useState<string | null>(null);
  const [selectedNum, setSelectedNum] = useState<string | null>(null);
  const [entry, setEntry] = useState<StrongEntry | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StrongEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const searchSeq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    lexiconStore
      .load()
      .then((data) => {
        if (cancelled) return;
        setBooks(data.books);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err?.message ?? err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!books.length) return;
    let cancelled = false;
    lexiconStore
      .getVerseText(bookIdx, chapter, verse)
      .then((text) => {
        if (!cancelled) setVerseText(text);
      })
      .catch(() => {
        if (!cancelled) setVerseText(null);
      });
    return () => {
      cancelled = true;
    };
  }, [books.length, bookIdx, chapter, verse]);

  useEffect(() => {
    if (!selectedNum) {
      setEntry(null);
      return;
    }
    let cancelled = false;
    lexiconStore
      .getEntry(selectedNum)
      .then((found) => {
        if (!cancelled) setEntry(found);
      })
      .catch(() => {
        if (!cancelled) setEntry(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedNum]);

  const tokens: TaggedToken[] = useMemo(
    () => (verseText ? parseTaggedText(verseText) : []),
    [verseText],
  );

  const cancelledRef = useRef(false);
  useEffect(() => () => {
    cancelledRef.current = true;
  }, []);

  const runSearch = async (q: string) => {
    const seq = ++searchSeq.current;
    setQuery(q);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const found = await lexiconStore.search(q, 40);
      if (searchSeq.current === seq && !cancelledRef.current) setResults(found);
    } catch {
      if (searchSeq.current === seq && !cancelledRef.current) setResults([]);
    } finally {
      if (searchSeq.current === seq) setSearching(false);
    }
  };
  const openEntry = (num: string) => {
    setSelectedNum(num);
    setResults([]);
    setQuery("");
  };

  const isHebrew = selectedNum?.startsWith("H");

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-[11px] text-neutral-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading offline lexicon (first open unpacks ~2.5 MB)…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <div className="text-[11px] font-semibold text-red-400">Lexicon data failed to load</div>
        <div className="text-[10px] text-neutral-500">{error}</div>
      </div>
    );
  }

  return (
    <div className="grid h-full grid-cols-1 lg:grid-cols-12 gap-2.5 overflow-hidden min-w-0">
      {/* LEFT: verse browser */}
      <div className="lg:col-span-7 flex flex-col gap-2 min-w-0 overflow-y-auto pr-1">
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 p-2">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-1.5">
            <Languages className="h-3.5 w-3.5" /> Word Study Browser
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <select
              value={bookIdx}
              onChange={(e) => {
                setBookIdx(Number(e.target.value));
                setChapter(1);
                setVerse(1);
              }}
              className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-neutral-100 focus:border-amber-500 outline-none max-w-44"
            >
              {books.map((b, i) => (
                <option key={b} value={i + 1}>
                  {b}
                </option>
              ))}
            </select>
            <select
              value={chapter}
              onChange={(e) => {
                setChapter(Number(e.target.value));
                setVerse(1);
              }}
              className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-neutral-100 focus:border-amber-500 outline-none"
            >
              {Array.from({ length: MAX_CHAPTERS }, (_, i) => i + 1).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={verse}
              onChange={(e) => setVerse(Number(e.target.value))}
              className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-neutral-100 focus:border-amber-500 outline-none"
            >
              {Array.from({ length: 176 }, (_, i) => i + 1).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <span className="text-[10px] text-neutral-500">
              {books[bookIdx - 1]} {chapter}:{verse} (KJV, Strong's tagged)
            </span>
          </div>
          <div className="mt-2 rounded border border-neutral-800 bg-neutral-950/80 p-2.5 text-[13px] leading-relaxed text-neutral-200">
            {verseText === null ? (
              <span className="text-neutral-500 text-[11px]">No verse here in the tagged text.</span>
            ) : (
              tokens.map((tok, i) => {
                const hebrew = tok.refs.some((r) => r.startsWith("H"));
                const greek = tok.refs.some((r) => r.startsWith("G"));
                const active = tok.refs.includes(selectedNum ?? "");
                return (
                  <span key={i}>
                    {tok.refs.length ? (
                      <button
                        type="button"
                        onClick={() => setSelectedNum(tok.refs[0])}
                        title={tok.refs.join(", ")}
                        className={[
                          "cursor-pointer rounded px-0.5 underline decoration-dotted decoration-1 underline-offset-4 hover:bg-neutral-800",
                          active ? "bg-amber-500/20" : "",
                          hebrew ? "text-amber-200" : greek ? "text-sky-200" : "",
                        ].join(" ")}
                      >
                        {tok.text}
                      </button>
                    ) : (
                      <span>{tok.text}</span>
                    )}{" "}
                  </span>
                );
              })
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-3 text-[9.5px] text-neutral-500">
            <span className="whitespace-nowrap text-amber-300">Amber = Hebrew (OT)</span>
            <span className="whitespace-nowrap text-sky-300">Blue = Greek (NT)</span>
            <span>Tap any underlined word for its Strong's entry.</span>
          </div>
        </div>
      </div>

      {/* RIGHT: search + entry detail */}
      <div className="lg:col-span-5 flex flex-col gap-2 min-w-0 overflow-y-auto pr-1">
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 p-2">
          <div className="flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 text-neutral-500" />
            <input
              value={query}
              onChange={(e) => void runSearch(e.target.value)}
              placeholder="Search Strong's: H430, G26, agape, grace…"
              className="min-w-0 flex-1 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-100 placeholder:text-neutral-600 focus:border-amber-500 outline-none"
            />
          </div>
          {searching && (
            <div className="mt-1 flex items-center gap-1 text-[10px] text-neutral-500">
              <Loader2 className="h-3 w-3 animate-spin" /> searching…
            </div>
          )}
          {results.length > 0 && (
            <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
              {results.map((r) => (
                <button
                  key={r.num}
                  type="button"
                  onClick={() => openEntry(r.num)}
                  className="block w-full rounded border border-neutral-800 bg-neutral-950/80 px-2 py-1 text-left text-[11px] hover:border-amber-600/60 hover:bg-neutral-900"
                >
                  <span className={r.num.startsWith("H") ? "font-bold text-amber-300" : "font-bold text-sky-300"}>
                    {r.num}
                  </span>{" "}
                  <span className="text-neutral-100">{r.word}</span>{" "}
                  <span className="text-neutral-500">{r.transliteration}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 p-2.5">
          {entry ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span
                  className={[
                    "rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wider",
                    entry.num.startsWith("H")
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-sky-500/15 text-sky-300",
                  ].join(" ")}
                >
                  STRONG'S {entry.num}
                </span>
                <span className="text-[9.5px] text-neutral-500">{entry.partOfSpeech}</span>
              </div>
              <div
                dir={isHebrew ? "rtl" : "ltr"}
                className={isHebrew ? "text-right text-3xl text-neutral-100" : "text-3xl text-neutral-100"}
              >
                {entry.word}
              </div>
              <div className="text-[11px] text-amber-200/90">{entry.transliteration}</div>
              <div className="text-[11px] leading-relaxed text-neutral-300">{entry.definition}</div>
              {entry.occurrences && (
                <div className="rounded border border-neutral-800 bg-neutral-950/80 p-1.5 text-[10px] leading-relaxed text-neutral-400">
                  <span className="font-semibold text-neutral-300">KJV renderings: </span>
                  {entry.occurrences}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 py-4 text-[11px] text-neutral-500">
              <BookOpen className="h-4 w-4 text-neutral-600" />
              Tap a tagged word in the verse, or search a number like H430.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
