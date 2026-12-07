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
    .replace(/\[size=[^\]]+\]/gi, "")
    .replace(/\[\/size\]/gi, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1");
}

/**
 * XSS-safe recursive rich-text parser for projected slide bodies.
 * Renders **bold**, __underline__, [color=#HEX]...[/color], and [size=1.35]...[/size]
 * on selected words without ever using innerHTML.
 */
export function renderRichSlideText(input: string, keyPrefix = "rt"): React.ReactNode[] {
  if (!input) return [];

  // Fast path: plain text with no markup tokens
  if (
    !input.includes("**") &&
    !input.includes("__") &&
    !input.includes("[color=") &&
    !input.includes("[size=")
  ) {
    return [input];
  }

  const out: React.ReactNode[] = [];
  let cursor = 0;
  let tokenIdx = 0;

  const patterns: Array<{
    kind: "color" | "size" | "bold" | "underline";
    regex: RegExp;
  }> = [
    { kind: "color", regex: /\[color=([^\]]+)\]([\s\S]*?)\[\/color\]/i },
    { kind: "size", regex: /\[size=([0-9.]+)\]([\s\S]*?)\[\/size\]/i },
    { kind: "bold", regex: /\*\*([^\n*][\s\S]*?)\*\*/ },
    { kind: "underline", regex: /__([^\n_][\s\S]*?)__/ },
  ];

  while (cursor < input.length) {
    const rest = input.slice(cursor);
    let earliestIdx = -1;
    let earliestKind: "color" | "size" | "bold" | "underline" | null = null;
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
      out.push(rest);
      break;
    }

    if (earliestIdx > 0) {
      out.push(rest.slice(0, earliestIdx));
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
