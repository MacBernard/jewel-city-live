import React, { useEffect, useRef, useState } from "react";
import { Palette, RotateCcw, X } from "lucide-react";
import { ScheduleItem, ThemeConfig } from "../types/domain";
import { CANONICAL_BOOKS, formatReferenceLabel } from "../lib/bibleParser";
import { bibleStore } from "../lib/bibleStore";
import { wrapSelectionWithMarkup } from "../lib/richText";
import { InlineFormatBar } from "./InlineFormatBar";

interface ScheduleItemEditorModalProps {
  item: ScheduleItem | null;
  themes: ThemeConfig[];
  onClose: () => void;
  onSave: (updated: ScheduleItem) => void;
}

const COLOR_SWATCHES = [
  { label: "Cream", value: "#FBF7F0" },
  { label: "Royal Gold", value: "#D4AF37" },
  { label: "Pure White", value: "#FFFFFF" },
  { label: "Soft Gold", value: "#F0D78C" },
  { label: "Sky", value: "#7DD3FC" },
  { label: "Mint", value: "#86EFAC" },
  { label: "Coral", value: "#FCA5A5" },
];

/**
 * Non-destructive Schedule Item Editor (PRD v1.3):
 * Edit a scripture's wording, verse range, and text colour directly on the schedule item
 * without touching the master Bible or Song library.
 */
export const ScheduleItemEditorModal: React.FC<ScheduleItemEditorModalProps> = ({
  item,
  themes,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [book, setBook] = useState("John");
  const [chapter, setChapter] = useState(3);
  const [verseStart, setVerseStart] = useState(16);
  const [verseEnd, setVerseEnd] = useState(16);
  const [translation, setTranslation] = useState("KJV");
  const [customScriptureText, setCustomScriptureText] = useState("");
  const [useCustomText, setUseCustomText] = useState(false);
  const wordingAreaRef = useRef<HTMLTextAreaElement>(null);

  const applyWordingFormat = (prefix: string, suffix: string) => {
    const el = wordingAreaRef.current;
    const start = el ? el.selectionStart : customScriptureText.length;
    const end = el ? el.selectionEnd : customScriptureText.length;
    const res = wrapSelectionWithMarkup(customScriptureText, start, end, prefix, suffix);
    setCustomScriptureText(res.nextText);
    setUseCustomText(true);
    requestAnimationFrame(() => {
      if (wordingAreaRef.current) {
        wordingAreaRef.current.focus();
        wordingAreaRef.current.setSelectionRange(res.nextCursorStart, res.nextCursorEnd);
      }
    });
  };
  const [textColorOverride, setTextColorOverride] = useState<string>("");
  const [accentColorOverride, setAccentColorOverride] = useState<string>("");
  const [themeId, setThemeId] = useState<string>("");
  const [slideHeading, setSlideHeading] = useState("");
  const [slideBody, setSlideBody] = useState("");
  const [slideFooter, setSlideFooter] = useState("");

  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setSubtitle(item.subtitle ?? "");
    setTextColorOverride(item.textColorOverride ?? "");
    setAccentColorOverride(item.accentColorOverride ?? "");
    setThemeId(item.themeId ?? "");

    if (item.kind === "scripture" && item.scriptureRef) {
      setBook(item.scriptureRef.book);
      setChapter(item.scriptureRef.chapter);
      setVerseStart(item.scriptureRef.verseStart);
      setVerseEnd(item.scriptureRef.verseEnd);
      setTranslation(item.scriptureRef.translation);
      if (item.customScriptureText) {
        setCustomScriptureText(item.customScriptureText);
        setUseCustomText(true);
      } else {
        const masterVerses = bibleStore.getVerseRange(item.scriptureRef);
        setCustomScriptureText(
          masterVerses.length === 1
            ? masterVerses[0].text
            : masterVerses.map((v) => `${v.verse} ${v.text}`).join("  ")
        );
        setUseCustomText(false);
      }
    }

    if ((item.kind === "slide" || item.kind === "announcement") && item.customSlides?.[0]) {
      setSlideHeading(item.customSlides[0].heading ?? "");
      setSlideBody(item.customSlides[0].body ?? "");
      setSlideFooter(item.customSlides[0].footer ?? "");
    }
  }, [item]);

  if (!item) return null;

  const reloadMasterVerseText = (
    b: string,
    c: number,
    vs: number,
    ve: number,
    tr: string
  ) => {
    const verses = bibleStore.getVerseRange({
      book: b,
      chapter: c,
      verseStart: vs,
      verseEnd: Math.max(vs, ve),
      translation: tr,
    });
    const combined =
      verses.length === 1
        ? verses[0].text
        : verses.map((v) => `${v.verse} ${v.text}`).join("  ");
    setCustomScriptureText(combined);
    setUseCustomText(false);
  };

  const handleSave = () => {
    const updated: ScheduleItem = {
      ...item,
      title: title.trim() || item.title,
      subtitle: subtitle.trim() || undefined,
      themeId: themeId || undefined,
      textColorOverride: textColorOverride.trim() || undefined,
      accentColorOverride: accentColorOverride.trim() || undefined,
    };

    if (item.kind === "scripture") {
      const safeStart = Math.max(1, verseStart);
      const safeEnd = Math.max(safeStart, verseEnd);
      updated.scriptureRef = {
        book,
        chapter: Math.max(1, chapter),
        verseStart: safeStart,
        verseEnd: safeEnd,
        translation,
      };
      updated.title = `${formatReferenceLabel(book, Math.max(1, chapter), safeStart, safeEnd)} (${translation})${
        useCustomText ? " • Edited" : ""
      }`;
      updated.customScriptureText = useCustomText ? customScriptureText.trim() : undefined;
    }

    if ((item.kind === "slide" || item.kind === "announcement") && item.customSlides) {
      const rest = item.customSlides.slice(1);
      updated.customSlides = [
        {
          id: item.customSlides[0]?.id ?? `s-${crypto.randomUUID()}`,
          heading: slideHeading.trim() || undefined,
          body: slideBody,
          footer: slideFooter.trim() || undefined,
        },
        ...rest,
      ];
    }

    onSave(updated);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-blue-500/45 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900 px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-blue-300">
              Edit Schedule Item ({item.kind.toUpperCase()})
            </h3>
            <p className="text-[11px] text-neutral-400">
              Changes apply only to this schedule item — master library text stays untouched.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-4 space-y-3 text-xs">
          {/* Title & Subtitle */}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-neutral-400">Schedule Title</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-neutral-400">Subtitle / Note</span>
              <input
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="e.g. Call to Worship"
                className="rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-white"
              />
            </label>
          </div>

          {/* Scripture-specific range & wording override */}
          {item.kind === "scripture" && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-2.5">
              <div className="grid grid-cols-5 gap-1.5">
                <label className="col-span-2 flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">Book</span>
                  <select
                    value={book}
                    onChange={(e) => {
                      setBook(e.target.value);
                      reloadMasterVerseText(e.target.value, 1, 1, 1, translation);
                      setChapter(1);
                      setVerseStart(1);
                      setVerseEnd(1);
                    }}
                    className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                  >
                    {CANONICAL_BOOKS.map((b) => (
                      <option key={b.canonical} value={b.canonical}>
                        {b.canonical}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">Ch</span>
                  <input
                    type="number"
                    min={1}
                    value={chapter}
                    onChange={(e) => {
                      const c = Math.max(1, Number(e.target.value));
                      setChapter(c);
                      reloadMasterVerseText(book, c, verseStart, verseEnd, translation);
                    }}
                    className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">From V</span>
                  <input
                    type="number"
                    min={1}
                    value={verseStart}
                    onChange={(e) => {
                      const vs = Math.max(1, Number(e.target.value));
                      const ve = Math.max(vs, verseEnd);
                      setVerseStart(vs);
                      setVerseEnd(ve);
                      reloadMasterVerseText(book, chapter, vs, ve, translation);
                    }}
                    className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">To V</span>
                  <input
                    type="number"
                    min={verseStart}
                    value={verseEnd}
                    onChange={(e) => {
                      const ve = Math.max(verseStart, Number(e.target.value));
                      setVerseEnd(ve);
                      reloadMasterVerseText(book, chapter, verseStart, ve, translation);
                    }}
                    className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                  />
                </label>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-blue-300">
                    Schedule Scripture Wording {useCustomText ? "(Custom Override Active)" : "(Master Library Text)"}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      reloadMasterVerseText(book, chapter, verseStart, verseEnd, translation)
                    }
                    className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-300 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset to Master Bible
                  </button>
                </div>
                <InlineFormatBar onFormat={applyWordingFormat} />
                <textarea
                  ref={wordingAreaRef}
                  rows={4}
                  value={customScriptureText}
                  onChange={(e) => {
                    setCustomScriptureText(e.target.value);
                    setUseCustomText(true);
                  }}
                  placeholder="Edit wording for this service only (blank lines split into multiple slides)..."
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-900 p-2.5 text-xs text-white leading-relaxed"
                />
              </div>
            </div>
          )}

          {/* Custom Slide / Announcement editor */}
          {(item.kind === "slide" || item.kind === "announcement") && (
            <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-2">
              <input
                value={slideHeading}
                onChange={(e) => setSlideHeading(e.target.value)}
                placeholder="Slide Heading"
                className="w-full rounded border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-white"
              />
              <textarea
                rows={4}
                value={slideBody}
                onChange={(e) => setSlideBody(e.target.value)}
                placeholder="Slide Body"
                className="w-full rounded border border-neutral-700 bg-neutral-900 p-2.5 text-white"
              />
              <input
                value={slideFooter}
                onChange={(e) => setSlideFooter(e.target.value)}
                placeholder="Slide Footer"
                className="w-full rounded border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-white"
              />
            </div>
          )}

          {/* Per-Item Theme & Text Colour Overrides */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-blue-300">
              <Palette className="h-3.5 w-3.5" />
              <span>Per-Item Theme &amp; Text Colour Overrides</span>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-neutral-400">Theme Override</span>
              <select
                value={themeId}
                onChange={(e) => setThemeId(e.target.value)}
                className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-white"
              >
                <option value="">Use Default Theme for {item.kind.toUpperCase()}</option>
                {themes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-neutral-400">
                  Body Text Colour {textColorOverride ? `(${textColorOverride})` : "(Theme Default)"}
                </span>
                {textColorOverride && (
                  <button
                    type="button"
                    onClick={() => setTextColorOverride("")}
                    className="text-[10px] text-blue-400 hover:underline"
                  >
                    Use Theme Default
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    title={sw.label}
                    onClick={() => setTextColorOverride(sw.value)}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      textColorOverride.toLowerCase() === sw.value.toLowerCase()
                        ? "border-blue-500 scale-110"
                        : "border-neutral-700"
                    }`}
                    style={{ backgroundColor: sw.value }}
                  />
                ))}
                <input
                  type="color"
                  value={textColorOverride || "#FBF7F0"}
                  onChange={(e) => setTextColorOverride(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded bg-transparent"
                  title="Custom text colour"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[10px] text-neutral-400">
                Reference / Heading Accent {accentColorOverride ? `(${accentColorOverride})` : "(Theme Default)"}
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={accentColorOverride || "#D4AF37"}
                  onChange={(e) => setAccentColorOverride(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded bg-transparent"
                />
                {accentColorOverride && (
                  <button
                    type="button"
                    onClick={() => setAccentColorOverride("")}
                    className="text-[10px] text-neutral-400 hover:text-white"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-neutral-800 bg-neutral-950/70 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-neutral-800 px-3.5 py-1.5 text-xs text-neutral-300"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white"
          >
            Save Schedule Item
          </button>
        </div>
      </div>
    </div>
  );
};
