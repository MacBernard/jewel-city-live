import React from "react";

const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$|^(rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)$|^[a-zA-Z]{3,20}$/;

/**
 * Wraps the active selection range in a slide body textarea with rich formatting markup.
 * Supports bold (`**...**`), underline (`__...__`), per-word colour (`[color=#HEX]...[/color]`),
 * and per-word size (`[size=1.3]...[/size]`).
 */
export function wrapSelectionWithMarkup(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  openTag: string,
  closeTag: string,
  fallbackPlaceholder = "text"
): { nextText: string; nextCursorStart: number; nextCursorEnd: number } {
  const start = Math.max(0, Math.min(selectionStart, text.length));
  const end = Math.max(start, Math.min(selectionEnd, text.length));
  const selected = text.slice(start, end) || fallbackPlaceholder;
  const before = text.slice(0, start);
  const after = text.slice(end);
  const nextText = `${before}${openTag}${selected}${closeTag}${after}`;
  const nextCursorStart = before.length + openTag.length;
  const nextCursorEnd = nextCursorStart + selected.length;
  return { nextText, nextCursorStart, nextCursorEnd };
}

/**
 * Strips rich formatting tags to produce plain text (e.g. for thumbnails/summaries/accessibility).
 */
export function stripRichMarkup(text: string): string {
  return text
    .replace(/\[color=[^\]]+\]/gi, "")
    .replace(/\[\/color\]/gi, "")
    .replace(/\[bg=[^\]]+\]/gi, "")
    .replace(/\[\/bg\]/gi, "")
    .replace(/\[size=[^\]]+\]/gi, "")
    .replace(/\[\/size\]/gi, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1");
}

/**
 * Normalizes legacy markup written by older editors: collapses adjacent
 * same-kind nested tags (keeping the innermost value) and doubled closers, so
 * input like "[SIZE=1.25][SIZE=0.8]X[/SIZE][/SIZE]" parses as one clean pair.
 * Case-insensitive: decks saved before B41 store tokens in any case.
 */
export function normalizeRichMarkup(input: string): string {
  let out = input;
  for (;;) {
    const next = out
      .replace(/\[size=([0-9.]+)\]\s*\[size=([0-9.]+)\]/gi, "[size=$2]")
      .replace(/\[color=([^\]]+)\]\s*\[color=([^\]]+)\]/gi, "[color=$2]")
      .replace(/\[bg=([^\]]+)\]\s*\[bg=([^\]]+)\]/gi, "[bg=$2]")
      .replace(/\[\/size\]\s*\[\/size\]/gi, "[/size]")
      .replace(/\[\/color\]\s*\[\/color\]/gi, "[/color]")
      .replace(/\[\/bg\]\s*\[\/bg\]/gi, "[/bg]");
    if (next === out) break;
    out = next;
  }
  return out;
}

/**
 * Removes leftover markup-token fragments (unmatched openers/closers) from
 * plain text segments, so malformed legacy markup can never render literally.
 */
function scrubStrayTokens(text: string): string {
  return text.replace(/\[\/?(?:size|color|bg)[^\]]*\]/gi, "");
}

/**
 * XSS-safe recursive rich-text parser for projected slide bodies.
 * Renders **bold**, __underline__, [color=#HEX]...[/color], and [size=1.35]...[/size]
 * on selected words without ever using innerHTML.
 */
export function renderRichSlideText(input: string, keyPrefix = "rt"): React.ReactNode[] {
  if (!input) return [];

  // Fast path: plain text with no markup tokens
  const normalized = normalizeRichMarkup(input);
  if (!/\*\*|__|\[(?:color|size|bg)=/i.test(normalized)) {
    return [normalized];
  }
  input = normalized;

  const out: React.ReactNode[] = [];
  let cursor = 0;
  let tokenIdx = 0;

  const patterns: Array<{
    kind: "color" | "size" | "bold" | "underline" | "bg";
    regex: RegExp;
  }> = [
    { kind: "color", regex: /\[color=([^\]]+)\]([\s\S]*?)\[\/color\]/i },
    { kind: "bg", regex: /\[bg=([^\]]+)\]([\s\S]*?)\[\/bg\]/i },
    { kind: "size", regex: /\[size=([0-9.]+)\]([\s\S]*?)\[\/size\]/i },
    { kind: "bold", regex: /\*\*([^\n*][\s\S]*?)\*\*/ },
    { kind: "underline", regex: /__([^\n_][\s\S]*?)__/ },
  ];

  while (cursor < input.length) {
    const rest = input.slice(cursor);
    let earliestIdx = -1;
    let earliestKind: "color" | "size" | "bold" | "underline" | "bg" | null = null;
    let earliestMatch: RegExpExecArray | null = null;

    for (const p of patterns) {
      const m = p.regex.exec(rest);
      if (m && (earliestIdx === -1 || m.index < earliestIdx)) {
        earliestIdx = m.index;
        earliestKind = p.kind;
        earliestMatch = m;
      }
    }

    if (!earliestMatch || earliestKind === null) {
      out.push(scrubStrayTokens(rest));
      break;
    }

    if (earliestIdx > 0) {
      out.push(scrubStrayTokens(rest.slice(0, earliestIdx)));
    }

    const k = `${keyPrefix}-${tokenIdx++}`;
    if (earliestKind === "color") {
      const rawColor = earliestMatch[1].trim();
      const inner = earliestMatch[2];
      const safeColor = SAFE_COLOR_RE.test(rawColor) ? rawColor : undefined;
      out.push(
        <span key={k} style={safeColor ? { color: safeColor } : undefined}>
          {renderRichSlideText(inner, k)}
        </span>
      );
    } else if (earliestKind === "bg") {
      const rawBg = earliestMatch[1].trim();
      const inner = earliestMatch[2];
      const safeBg = SAFE_COLOR_RE.test(rawBg) ? rawBg : undefined;
      out.push(
        <span key={k} style={safeBg ? { backgroundColor: safeBg, borderRadius: 2 } : undefined}>
          {renderRichSlideText(inner, k)}
        </span>
      );
    } else if (earliestKind === "size") {
      const parsed = Number(earliestMatch[1]);
      const clamped = Number.isFinite(parsed) ? Math.max(0.6, Math.min(2.2, parsed)) : 1;
      const inner = earliestMatch[2];
      out.push(
        <span key={k} style={{ fontSize: `${clamped}em`, lineHeight: 1.2 }}>
          {renderRichSlideText(inner, k)}
        </span>
      );
    } else if (earliestKind === "bold") {
      out.push(
        <strong key={k} className="font-extrabold">
          {renderRichSlideText(earliestMatch[1], k)}
        </strong>
      );
    } else if (earliestKind === "underline") {
      out.push(
        <span key={k} className="underline underline-offset-4">
          {renderRichSlideText(earliestMatch[1], k)}
        </span>
      );
    }

    cursor += earliestIdx + earliestMatch[0].length;
  }

  return out;
}

/** Escape plain text for safe interpolation into the WYSIWYG editor's HTML. */
function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Converts stored rich markup (**bold**, __underline__, [color=], [bg=], [size=]) into the
 * HTML shown inside the WYSIWYG editor (contentEditable). Text is always escaped; only
 * tags this function generates can appear, so the editor never interprets foreign markup.
 */
/**
 * B53c item 5: split a contentEditable surface at the caret. The text before the caret stays
 * in the current slide/section; everything from the caret on moves to the new one. Formatting
 * survives on both sides because both halves are serialized through htmlToMarkup.
 */
export function splitEditableAtCaret(
  el: HTMLElement,
  providedRange?: Range | null
): { before: string; after: string } | null {
  let range: Range | null = providedRange ?? null;
  const sel = window.getSelection();
  if (!range) {
    if (!el || !sel || sel.rangeCount === 0) return null;
    range = sel.getRangeAt(0);
  }
  if (!el.contains(range.commonAncestorContainer)) return null;

  const afterRange = range.cloneRange();
  afterRange.selectNodeContents(el);
  afterRange.setStart(range.endContainer, range.endOffset);
  const afterFrag = afterRange.extractContents();
  const holder = document.createElement("div");
  holder.appendChild(afterFrag);
  const after = htmlToMarkup(holder).replace(/^\s+/, "").replace(/\s+$/, "");
  const before = htmlToMarkup(el).replace(/\s+$/, "");

  // Re-render the remaining content cleanly and leave the caret at its end
  el.innerHTML = markupToHtml(before);
  if (!providedRange && sel) {
    const endRange = document.createRange();
    endRange.selectNodeContents(el);
    endRange.collapse(false);
    sel.removeAllRanges();
    sel.addRange(endRange);
  }
  return { before, after };
}

export function markupToHtml(input: string): string {
  if (!input) return "";
  const patterns: Array<{ kind: "color" | "bg" | "size" | "bold" | "underline"; regex: RegExp }> = [
    { kind: "color", regex: /\[color=([^\]]+)\]([\s\S]*?)\[\/color\]/i },
    { kind: "bg", regex: /\[bg=([^\]]+)\]([\s\S]*?)\[\/bg\]/i },
    { kind: "size", regex: /\[size=([0-9.]+)\]([\s\S]*?)\[\/size\]/i },
    { kind: "bold", regex: /\*\*([^\n*][\s\S]*?)\*\*/ },
    { kind: "underline", regex: /__([^\n_][\s\S]*?)__/ },
  ];

  const walk = (text: string): string => {
    text = normalizeRichMarkup(text);
    if (!text) return "";
    let cursor = 0;
    let out = "";
    for (;;) {
      const rest = text.slice(cursor);
      let earliestIdx = -1;
      let earliestKind: "color" | "bg" | "size" | "bold" | "underline" | null = null;
      let earliestMatch: RegExpExecArray | null = null;
      for (const p of patterns) {
        const m = p.regex.exec(rest);
        if (m && (earliestIdx === -1 || m.index < earliestIdx)) {
          earliestIdx = m.index;
          earliestKind = p.kind;
          earliestMatch = m;
        }
      }
      if (!earliestMatch || earliestKind === null) {
        out += escapeHtmlText(scrubStrayTokens(rest)).replace(/\n/g, "<br>");
        break;
      }
      if (earliestIdx > 0) out += escapeHtmlText(scrubStrayTokens(rest.slice(0, earliestIdx))).replace(/\n/g, "<br>");
      const inner = walk(earliestMatch[2] ?? earliestMatch[1]);
      if (earliestKind === "color") {
        const c = earliestMatch[1].trim();
        out += SAFE_COLOR_RE.test(c) ? `<span style="color:${c}">${inner}</span>` : inner;
      } else if (earliestKind === "bg") {
        const c = earliestMatch[1].trim();
        out += SAFE_COLOR_RE.test(c) ? `<span style="background-color:${c}">${inner}</span>` : inner;
      } else if (earliestKind === "size") {
        const parsed = Number(earliestMatch[1]);
        const clamped = Number.isFinite(parsed) ? Math.max(0.6, Math.min(2.2, parsed)) : 1;
        out += `<span style="font-size:${clamped}em">${inner}</span>`;
      } else if (earliestKind === "bold") {
        out += `<strong>${inner}</strong>`;
      } else {
        out += `<u>${inner}</u>`;
      }
      cursor += earliestIdx + earliestMatch[0].length;
      if (cursor >= text.length) break;
    }
    return out;
  };

  return walk(input);
}

function rgbToHex(color: string): string {
  const m = /^rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)/.exec(color.trim());
  if (!m) return color.trim();
  const to255 = (v: string) => Math.max(0, Math.min(255, Math.round(parseFloat(v))));
  const hex = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();
  return `#${hex(to255(m[1]))}${hex(to255(m[2]))}${hex(to255(m[3]))}`;
}

/**
 * Serializes the WYSIWYG editor's live DOM back into stored rich markup. Understands the
 * tags markupToHtml emits plus what Chromium's execCommand produces (b, u, font, styled spans).
 */
export function htmlToMarkup(root: HTMLElement, baseFontSizePx = 14): string {
  const state = { firstBlock: true };

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as HTMLElement;
    switch (el.tagName) {
      case "BR":
        return "\n";
      case "SCRIPT":
      case "STYLE":
        return "";
      case "B":
      case "STRONG":
        return `**${walkChildren(el)}**`;
      case "U":
        return `__${walkChildren(el)}__`;
      case "DIV":
      case "P": {
        const inner = walkChildren(el);
        if (state.firstBlock) {
          state.firstBlock = false;
          return inner;
        }
        return `\n${inner}`;
      }
      default: {
        const style = el.getAttribute("style") ?? "";
        let open = "";
        let close = "";
        const fontAttr = el.getAttribute("color");
        if (fontAttr) {
          open += `[color=${fontAttr}]`;
          close = "[/color]" + close;
        }
        const color = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style)?.[1];
        if (color) {
          open += `[color=${rgbToHex(color)}]`;
          close = "[/color]" + close;
        }
        const bg = /background-color\s*:\s*([^;]+)/i.exec(style)?.[1];
        if (bg && !/^rgba?\([^)]*,\s*0\)$/.test(bg.trim())) {
          open += `[bg=${rgbToHex(bg)}]`;
          close = "[/bg]" + close;
        }
        const fs = /font-size\s*:\s*([0-9.]+)(px|em)/i.exec(style)?.[1];
        const fsUnit = /font-size\s*:\s*[0-9.]+(px|em)/i.exec(style)?.[1];
        if (fs) {
          const mult =
            fsUnit?.toLowerCase() === "em"
              ? parseFloat(fs)
              : parseFloat(fs) / baseFontSizePx;
          const clamped = Math.max(0.6, Math.min(2.2, Math.round(mult * 100) / 100));
          open += `[size=${clamped}]`;
          close = "[/size]" + close;
        }
        return open + walkChildren(el) + close;
      }
    }
  };

  function walkChildren(el: HTMLElement): string {
    let out = "";
    el.childNodes.forEach((child) => {
      out += walk(child);
    });
    return out;
  }

  const raw = walk(root);
  state.firstBlock = false;
  return raw.replace(/^\n+/, "").replace(/\n+$/, "");
}
