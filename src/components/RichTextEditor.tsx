import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bold, Highlighter, Palette, Underline } from "lucide-react";
import { htmlToMarkup, markupToHtml, splitEditableAtCaret } from "../lib/richText";

const SIZE_PRESETS = [
  { label: "S", mult: "0.8" },
  { label: "L", mult: "1.25" },
  { label: "XL", mult: "1.55" },
];

export interface RichTextEditorProps {
  /** Stored rich markup string (**bold**, __underline__, [color=], [bg=], [size=]). */
  value: string;
  onChange: (markup: string) => void;
  showBold?: boolean;
  showUnderline?: boolean;
  showColour?: boolean;
  showHighlight?: boolean;
  showSize?: boolean;
  /** Block Enter/line breaks (used for slide titles). */
  singleLine?: boolean;
  /** B53c item 5: on Shift+Enter, split the content at the caret and hand back both halves. */
  onShiftEnterSplit?: (before: string, after: string) => void;
  /** B53c item 5: focus this editor with the caret at the start when it mounts. */
  focusOnMount?: boolean;
  placeholder?: string;
  /** Approximate textarea rows for sizing. */
  rows?: number;
  ariaLabel?: string;
  className?: string;
}

/**
 * B41 WYSIWYG rich text editor: a contentEditable surface that shows formatting as it will
 * project (no markup tags are ever visible). Formatting buttons apply to the selected words
 * only and serialize back to the same stored markup the slide renderer already understands.
 */
export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  showBold = true,
  showUnderline = true,
  showColour = true,
  showHighlight = false,
  showSize = false,
  singleLine = false,
  onShiftEnterSplit,
  focusOnMount = false,
  placeholder,
  rows,
  ariaLabel,
  className,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastRangeRef = useRef<Range | null>(null);
  const [textColour, setTextColour] = useState("#F5C542");
  const [highlightColour, setHighlightColour] = useState("#FFD54A");
  const [isEmpty, setIsEmpty] = useState(true);

  // Mount: initialize the editing surface from stored markup (uncontrolled afterwards).
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.innerHTML = markupToHtml(value);
    setIsEmpty(htmlToMarkup(el).length === 0);
    try {
      document.execCommand("defaultParagraphSeparator", false, "br");
    } catch {
      /* older engines: fall back to block divs, the serializer handles both */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // External value changes (e.g. "Reset to Master") refresh the surface while it is not focused.
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (el === document.activeElement) return;
    const current = htmlToMarkup(el);
    if (current !== value) {
      el.innerHTML = markupToHtml(value);
      setIsEmpty(value.length === 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const emit = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const markup = htmlToMarkup(el);
    setIsEmpty(markup.length === 0);
    onChange(markup);
  }, [onChange]);

  // Remember the last caret/selection inside this editor so toolbar interactions that move
  // focus (the colour picker dialog) do not lose the words being formatted.
  useEffect(() => {
    const remember = () => {
      const el = editorRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (el.contains(range.commonAncestorContainer)) {
        lastRangeRef.current = range.cloneRange();
      }
    };
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, []);

  const restoreSelection = (): boolean => {
    const el = editorRef.current;
    if (!el) return false;
    const sel = window.getSelection();
    const liveInside =
      sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer);
    if (!liveInside && lastRangeRef.current) {
      sel?.removeAllRanges();
      sel?.addRange(lastRangeRef.current);
      el.focus({ preventScroll: true });
      return true;
    }
    if (!liveInside) {
      // No selection at all: place the caret at the end so formatting is still usable.
      el.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(range);
      return true;
    }
    return true;
  };

  const applyCommand = (command: string, valueArg?: string, useCss = false) => {
    if (!restoreSelection()) return;
    try {
      document.execCommand("styleWithCSS", false, useCss ? "true" : "false");
      document.execCommand(command, false, valueArg);
    } catch {
      /* execCommand unsupported: ignore */
    }
    emit();
  };

  const applySize = (mult: string) => {
    if (!restoreSelection()) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const contents = range.extractContents();
    const span = document.createElement("span");
    span.style.fontSize = `${mult}em`;
    span.appendChild(contents);
    range.insertNode(span);
    sel.removeAllRanges();
    emit();
  };

  // B53c item 5: a freshly split editor (new section/slide) starts focused at its first character
  useEffect(() => {
    if (!focusOnMount) return;
    const el = editorRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (onShiftEnterSplit && e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      const el = editorRef.current;
      const parts = el ? splitEditableAtCaret(el) : null;
      if (parts) {
        setIsEmpty(parts.before.length === 0);
        onShiftEnterSplit(parts.before, parts.after);
      }
      return;
    }
    if (singleLine && e.key === "Enter") {
      e.preventDefault();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    const cleaned = singleLine ? text.replace(/[\r\n]+/g, " ") : text;
    document.execCommand("insertText", false, cleaned);
  };

  const showAnyToolbar = showBold || showUnderline || showColour || showHighlight || showSize;

  return (
    <div className={className}>
      {showAnyToolbar && (
        <div className="mb-1 flex flex-wrap items-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1">
          <span className="mr-1 text-[10px] font-semibold text-neutral-400">Selection:</span>
          {showBold && (
            <button
              type="button"
              title="Bold the selected words"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyCommand("bold")}
              className="flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] font-bold text-neutral-200 hover:border-blue-500"
            >
              <Bold className="h-3 w-3" />
              Bold
            </button>
          )}
          {showUnderline && (
            <button
              type="button"
              title="Underline the selected words"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyCommand("underline")}
              className="flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-blue-500"
            >
              <Underline className="h-3 w-3" />
              Underline
            </button>
          )}

          {showColour && (
            <>
              <div className="mx-1 h-4 w-px bg-neutral-800" />
              <div className="flex items-center gap-1">
                <input
                  type="color"
                  value={textColour}
                  onChange={(e) => setTextColour(e.target.value)}
                  title="Pick text colour"
                  className="h-5 w-5 cursor-pointer rounded border border-neutral-700 bg-neutral-950 p-0.5"
                />
                <button
                  type="button"
                  title="Colour only the selected words"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyCommand("foreColor", textColour, true)}
                  className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-blue-500"
                >
                  <Palette className="mr-0.5 inline h-3 w-3" />
                  Colour
                </button>
              </div>
            </>
          )}

          {showHighlight && (
            <div className="flex items-center gap-1">
              <input
                type="color"
                value={highlightColour}
                onChange={(e) => setHighlightColour(e.target.value)}
                title="Pick highlight background colour"
                className="h-5 w-5 cursor-pointer rounded border border-neutral-700 bg-neutral-950 p-0.5"
              />
              <button
                type="button"
                title="Give the selected words a highlight background"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyCommand("hiliteColor", highlightColour, true)}
                className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-blue-500"
              >
                <Highlighter className="mr-0.5 inline h-3 w-3" />
                Highlight
              </button>
            </div>
          )}

          {showSize && (
            <>
              <div className="mx-1 h-4 w-px bg-neutral-800" />
              <span className="text-[10px] text-neutral-400">Size:</span>
              {SIZE_PRESETS.map((sz) => (
                <button
                  key={sz.label}
                  type="button"
                  title={`Scale the selected words to ${sz.mult}x`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applySize(sz.mult)}
                  className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200 hover:border-blue-500"
                >
                  {sz.label}
                </button>
              ))}
            </>
          )}

          <span className="ml-auto hidden text-[10px] text-neutral-500 sm:inline">
            applies to selected words only
          </span>
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline={!singleLine}
        aria-label={ariaLabel}
        data-empty={isEmpty ? "true" : "false"}
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={emit}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        style={{
          minHeight: singleLine ? 34 : (rows ?? 4) * 22,
          maxHeight: singleLine ? undefined : 340,
          overflowY: singleLine ? undefined : "auto",
        }}
        className="w-full whitespace-pre-wrap break-words rounded-lg border border-neutral-700 bg-neutral-900 p-2.5 text-xs text-white leading-relaxed focus:border-blue-500 focus:outline-none empty:before:pointer-events-none empty:before:text-neutral-500 empty:before:content-[attr(data-placeholder)]"
      />

      {showHighlight && !showSize && (
        <p className="mt-1 text-[10px] text-neutral-500">
          Highlight words first, then click Colour or Highlight to format just those words.
        </p>
      )}
    </div>
  );
};
