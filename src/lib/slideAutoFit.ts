import { SlideKind, ThemeConfig, ThemeStyleRule } from "../types/domain";
import { stripRichMarkup } from "./richText";

export interface OutputResolution {
  width: number;
  height: number;
}

export const DEFAULT_OUTPUT_RESOLUTION: OutputResolution = {
  width: 1920,
  height: 1080,
};

export interface AutoFitBounds {
  minFontSizePx: number;
  maxFontSizePx: number;
}

export interface AutoFitMeasurement {
  fits: boolean;
  /** Fitted font size in target resolution pixels */
  fontSizePx: number;
  /** Equivalent 1080p reference font size so SlideCanvas scaleFactor renders identically across monitors */
  referenceFontSizePx: number;
  arrangedText: string;
  lines: string[];
  lineCount: number;
  totalHeightPx: number;
  maxLineWidthPx: number;
  usableWidthPx: number;
  usableHeightPx: number;
}

export interface AutoFitSlideChunk {
  body: string;
  arrangedBody: string;
  fittedFontSizePx: number;
  referenceFontSizePx: number;
  measurement: AutoFitMeasurement;
}

const LINE_HEIGHT_RATIO = 1.35;
const MARGIN_X_PCT = 0.08;
const MARGIN_Y_PCT = 0.065;
const FIT_CACHE_LIMIT = 2000;

const fitCache = new Map<string, AutoFitSlideChunk[]>();

export function clearSlideFitCache(): void {
  fitCache.clear();
}
let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx !== undefined) return sharedMeasureCtx;
  if (typeof document === "undefined") {
    sharedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    sharedMeasureCtx = canvas.getContext("2d");
  } catch {
    sharedMeasureCtx = null;
  }
  return sharedMeasureCtx;
}

/**
 * Measures the rendered pixel width of a single line of text.
 * Uses Canvas 2D `measureText` in WebView2/browser (with a 4% kerning safety buffer)
 * and a conservatively calibrated proportional metrics model in headless Node/Vitest.
 */
export function measureTextWidthPx(
  text: string,
  fontSizePx: number,
  fontFamily: string,
  fontWeight = 500
): number {
  const plain = stripRichMarkup(text);
  if (!plain) return 0;

  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`;
    return ctx.measureText(plain).width * 1.04;
  }

  // Headless conservative width estimator calibrated against Georgia / Segoe UI / Inter
  const weightBoost = fontWeight >= 700 ? 1.06 : fontWeight >= 600 ? 1.03 : 1.0;
  let units = 0;
  for (let i = 0; i < plain.length; i++) {
    const ch = plain[i];
    if (ch === " " || ch === "\u00A0") units += 0.30;
    else if ("iIl1|!.,;:'`".includes(ch)) units += 0.34;
    else if ("fjrt()[]{}-".includes(ch)) units += 0.40;
    else if ("mwMW@%".includes(ch)) units += 0.85;
    else if (ch >= "A" && ch <= "Z") units += 0.67;
    else if (ch >= "0" && ch <= "9") units += 0.58;
    else units += 0.55;
  }
  return units * fontSizePx * weightBoost * 1.05;
}

export function getThemeRuleForKind(theme: ThemeConfig, kind: SlideKind): ThemeStyleRule {
  switch (kind) {
    case "song":
      return theme.song;
    case "scripture":
      return theme.scripture;
    case "announcement":
      return theme.announcement;
    default:
      return theme.slide;
  }
}

export interface SlideTransition {
  kind: "none" | "fade";
  ms: number;
}

/**
 * Roadmap: resolve the slide transition for a theme rule.
 * Default is a 220ms fade (matches the pre-roadmap behaviour); "none" cuts instantly.
 */
export function resolveSlideTransition(rule?: ThemeStyleRule | null): SlideTransition {
  if (rule?.transition === "none") return { kind: "none", ms: 0 };
  const parsed = typeof rule?.transitionMs === "number" ? rule.transitionMs : 220;
  return { kind: "fade", ms: Math.max(80, Math.min(2000, Math.round(parsed))) };
}

export function getAutoFitBounds(rule: ThemeStyleRule, kind: SlideKind): AutoFitBounds {
  const defaultMin = kind === "song" ? 36 : kind === "scripture" ? 32 : 30;
  const maxFontSizePx = Math.max(24, rule.maxFontSizePx ?? rule.fontSizePx);
  const minFontSizePx = Math.min(maxFontSizePx, Math.max(20, rule.minFontSizePx ?? defaultMin));
  return { minFontSizePx, maxFontSizePx };
}

export function computeUsableSlideArea(
  rule: ThemeStyleRule,
  resolution: OutputResolution,
  hasHeading: boolean,
  hasFooter: boolean
): { usableWidthPx: number; usableHeightPx: number; resScale: number } {
  const resScale = resolution.height / 1080;
  // B33: measure against the theme's own margins (SlideCanvas pads with the same
  // percentages; CSS resolves padding % against the box width, so mirror that here).
  // B53: per-side margin overrides fall back to the theme's shared side margin
  const marginLeft = (rule.marginLeftPct ?? rule.marginXPct ?? MARGIN_X_PCT * 100) / 100;
  const marginRight = (rule.marginRightPct ?? rule.marginXPct ?? MARGIN_X_PCT * 100) / 100;
  const marginTop = (rule.marginTopPct ?? MARGIN_Y_PCT * 100) / 100;
  const marginBottom = (rule.marginBottomPct ?? MARGIN_Y_PCT * 100) / 100;
  const usableWidthPx = Math.max(160, resolution.width * (1 - marginLeft - marginRight));
  const headingPx = hasHeading
    ? Math.round(rule.fontSizePx * 0.62 * resScale * 1.45 + resolution.height * 0.025)
    : 0;
  const footerPx = hasFooter
    ? Math.round(rule.fontSizePx * 0.44 * resScale * 1.45 + resolution.height * 0.036)
    : 0;
  const padTopPx = resolution.width * marginTop;
  const padBottomPx = resolution.width * marginBottom;
  const usableHeightPx = Math.max(80, resolution.height - padTopPx - padBottomPx - headingPx - footerPx);
  return { usableWidthPx, usableHeightPx, resScale };
}

/**
 * Keeps inline/leading verse numbers permanently attached to their verse text via non-breaking
 * space (`\u00A0`) so a verse number is never stranded at the end of a wrapped line.
 */
export function attachVerseNumbers(text: string): string {
  return text.replace(/(^|\s)(\d{1,3})\s+(?=[A-Za-z“"‘'(\[])/g, "$1$2\u00A0");
}

function hasRichMarkup(text: string): boolean {
  return /\*\*|__|\[(?:color|size|bg)=/i.test(text);
}

/**
 * Balanced Knuth-Plass-style DP line wrapper that minimizes raggedness (sum of squared slack)
 * and strongly avoids single-word orphan last lines.
 */
export function wrapParagraphBalanced(
  paragraph: string,
  maxWidthPx: number,
  fontSizePx: number,
  fontFamily: string,
  fontWeight: number
): string[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [""];

  // If paragraph already fits on 1 line, return as-is immediately
  if (measureTextWidthPx(trimmed, fontSizePx, fontFamily, fontWeight) <= maxWidthPx) {
    return [trimmed];
  }

  // Split by normal ASCII spaces only (preserving \u00A0 attached verse numbers!)
  const words = trimmed.split(/ +/).filter(Boolean);
  const n = words.length;
  if (n <= 1) return [trimmed];

  // Very long paragraphs (e.g. > 120 words): fast greedy wrap + orphan pull-down
  if (n > 120) {
    const lines: string[] = [];
    let current = words[0];
    for (let i = 1; i < n; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measureTextWidthPx(candidate, fontSizePx, fontFamily, fontWeight) <= maxWidthPx) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
    return preventOrphanLastLine(lines, maxWidthPx, fontSizePx, fontFamily, fontWeight);
  }

  const wordWidths = words.map((w) => measureTextWidthPx(w, fontSizePx, fontFamily, fontWeight));
  const spaceW = measureTextWidthPx(" ", fontSizePx, fontFamily, fontWeight);

  // Prefix widths for O(1) line width lookup
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + wordWidths[i];
  }
  const lineWidth = (i: number, j: number): number =>
    prefix[j] - prefix[i] + Math.max(0, j - i - 1) * spaceW;

  const dp = new Float64Array(n + 1);
  const nextBreak = new Int32Array(n + 1);
  dp.fill(Number.POSITIVE_INFINITY);
  dp[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j <= n; j++) {
      const w = lineWidth(i, j);
      if (w > maxWidthPx && j > i + 1) break;

      const isLastLine = j === n;
      const wordCountOnLine = j - i;
      const slack = Math.max(0, maxWidthPx - w);
      const ratio = slack / Math.max(1, maxWidthPx);

      let cost: number;
      if (w > maxWidthPx) {
        // Single oversized word forced onto its own line
        cost = 1e9;
      } else if (isLastLine) {
        // Penalize single-word orphan last line heavily when there are preceding lines
        const orphanPenalty = wordCountOnLine === 1 && i > 0 ? 5000 : 0;
        // Mildly prefer balanced last line over ultra-short trailing stub
        cost = ratio * ratio * 180 + orphanPenalty;
      } else {
        cost = ratio * ratio * 1000;
      }

      const total = cost + dp[j];
      if (total < dp[i]) {
        dp[i] = total;
        nextBreak[i] = j;
      }
    }
  }

  const lines: string[] = [];
  let idx = 0;
  while (idx < n) {
    const end = nextBreak[idx] > idx ? nextBreak[idx] : idx + 1;
    lines.push(words.slice(idx, end).join(" "));
    idx = end;
  }

  return preventOrphanLastLine(lines, maxWidthPx, fontSizePx, fontFamily, fontWeight);
}

function preventOrphanLastLine(
  lines: string[],
  maxWidthPx: number,
  fontSizePx: number,
  fontFamily: string,
  fontWeight: number
): string[] {
  if (lines.length < 2) return lines;
  const lastWords = lines[lines.length - 1].split(/ +/).filter(Boolean);
  if (lastWords.length !== 1) return lines;

  const prevWords = lines[lines.length - 2].split(/ +/).filter(Boolean);
  if (prevWords.length < 3) return lines;

  const movedWord = prevWords[prevWords.length - 1];
  const candidateLast = `${movedWord} ${lastWords[0]}`;
  if (measureTextWidthPx(candidateLast, fontSizePx, fontFamily, fontWeight) <= maxWidthPx) {
    const out = [...lines];
    out[out.length - 2] = prevWords.slice(0, -1).join(" ");
    out[out.length - 1] = candidateLast;
    return out;
  }
  return lines;
}

/**
 * Evaluates whether `text` fits inside `(usableWidthPx, usableHeightPx)` at `fontSizePx`.
 */
function measureFitAtFontSize(
  text: string,
  kind: SlideKind,
  rule: ThemeStyleRule,
  fontSizePx: number,
  usableWidthPx: number,
  usableHeightPx: number,
  resScale: number
): AutoFitMeasurement {
  const prepared = kind === "scripture" ? attachVerseNumbers(text) : text;
  const rawParagraphs = prepared.split("\n");
  const rich = hasRichMarkup(prepared);
  const allLines: string[] = [];

  for (const para of rawParagraphs) {
    if (!para.trim()) {
      allLines.push("");
      continue;
    }
    const wrapped = wrapParagraphBalanced(
      rich ? stripRichMarkup(para) : para,
      usableWidthPx,
      fontSizePx,
      rule.fontFamily,
      rule.fontWeight
    );
    allLines.push(...wrapped);
  }

  let maxLineWidthPx = 0;
  for (const ln of allLines) {
    const w = measureTextWidthPx(ln, fontSizePx, rule.fontFamily, rule.fontWeight);
    if (w > maxLineWidthPx) maxLineWidthPx = w;
  }

  const lineCount = Math.max(1, allLines.length);
  const totalHeightPx = lineCount * fontSizePx * LINE_HEIGHT_RATIO;
  const fits = totalHeightPx <= usableHeightPx && maxLineWidthPx <= usableWidthPx + 1;

  return {
    fits,
    fontSizePx,
    referenceFontSizePx: Math.max(12, Math.round(fontSizePx / Math.max(0.25, resScale))),
    // Preserve rich-text tags verbatim when markup is present; otherwise emit balanced lines
    arrangedText: rich ? prepared : allLines.join("\n"),
    lines: allLines,
    lineCount,
    totalHeightPx,
    maxLineWidthPx,
    usableWidthPx,
    usableHeightPx,
  };
}

/**
 * Binary-searches the largest font size between `[minFontSizePx, maxFontSizePx]` (fit down only,
 * never upscaling past theme max) that fits strictly inside the slide's usable area.
 */
export function fitTextToSlideBox(params: {
  text: string;
  kind: SlideKind;
  theme: ThemeConfig;
  hasHeading: boolean;
  hasFooter: boolean;
  resolution?: OutputResolution;
  /** B33: explicit fit bounds in 1080p reference px (used by the staged theme-anchored fit). */
  bounds?: { minRefPx: number; maxRefPx: number };
}): AutoFitMeasurement {
  const resolution = params.resolution ?? DEFAULT_OUTPUT_RESOLUTION;
  const rule = getThemeRuleForKind(params.theme, params.kind);
  const defaultBounds = getAutoFitBounds(rule, params.kind);
  const minRef = params.bounds ? params.bounds.minRefPx : defaultBounds.minFontSizePx;
  const maxRef = params.bounds ? params.bounds.maxRefPx : defaultBounds.maxFontSizePx;
  const { usableWidthPx, usableHeightPx, resScale } = computeUsableSlideArea(
    rule,
    resolution,
    params.hasHeading,
    params.hasFooter
  );
  const minPx = Math.max(14, Math.round(minRef * resScale));
  const maxPx = Math.max(minPx, Math.round(maxRef * resScale));

  // Fast path: check max size first (most short verses/stanzas fit at full theme size)
  const atMax = measureFitAtFontSize(
    params.text,
    params.kind,
    rule,
    maxPx,
    usableWidthPx,
    usableHeightPx,
    resScale
  );
  if (atMax.fits) return atMax;

  // Check min size: if even minimum doesn't fit, caller must split across slides
  const atMin = measureFitAtFontSize(
    params.text,
    params.kind,
    rule,
    minPx,
    usableWidthPx,
    usableHeightPx,
    resScale
  );
  if (!atMin.fits) return atMin;

  // Binary search largest fitting integer font size in [minPx, maxPx - 1]
  let lo = minPx;
  let hi = maxPx - 1;
  let best = atMin;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const probe = measureFitAtFontSize(
      params.text,
      params.kind,
      rule,
      mid,
      usableWidthPx,
      usableHeightPx,
      resScale
    );
    if (probe.fits) {
      best = probe;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return best;
}

/**
 * Splits an overflowing song lyric block at a stanza (`\n\n`) or line (`\n`) boundary
 * into two balanced halves (never mid-line unless a single giant line has no line breaks).
 */
function splitSongBlockInTwo(text: string): [string, string] | null {
  const stanzas = text
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (stanzas.length >= 2) {
    const mid = Math.ceil(stanzas.length / 2);
    return [stanzas.slice(0, mid).join("\n\n"), stanzas.slice(mid).join("\n\n")];
  }

  const lines = text
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length >= 2) {
    const mid = Math.ceil(lines.length / 2);
    return [lines.slice(0, mid).join("\n"), lines.slice(mid).join("\n")];
  }

  return splitProseInTwo(text);
}

/**
 * Splits an overflowing scripture or prose slide cleanly near the midpoint at a sentence,
 * semicolon, colon, or comma boundary (falling back to word boundary without detaching verse numbers).
 */
function splitProseInTwo(text: string): [string, string] | null {
  const prepared = attachVerseNumbers(text.trim());
  if (prepared.length < 24) return null;

  const target = Math.floor(prepared.length / 2);
  const searchRadius = Math.floor(prepared.length * 0.34);
  const minIdx = Math.max(10, target - searchRadius);
  const maxIdx = Math.min(prepared.length - 10, target + searchRadius);

  // Prefer natural punctuation boundaries: ; . ? ! : ,
  const priorityChars = [";", ".", "?", "!", ":", ","];
  for (const punct of priorityChars) {
    let bestPos = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = minIdx; i <= maxIdx; i++) {
      if (prepared[i] === punct && (i + 1 >= prepared.length || prepared[i + 1] === " ")) {
        const dist = Math.abs(i - target);
        if (dist < bestDist) {
          bestDist = dist;
          bestPos = i + 1;
        }
      }
    }
    if (bestPos !== -1) {
      const left = prepared.slice(0, bestPos).trim();
      const right = prepared.slice(bestPos).trim();
      if (left.length > 0 && right.length > 0) return [left, right];
    }
  }

  // Fallback: normal space closest to midpoint (never splitting on \u00A0!)
  let bestSpace = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = minIdx; i <= maxIdx; i++) {
    if (prepared[i] === " ") {
      const dist = Math.abs(i - target);
      if (dist < bestDist) {
        bestDist = dist;
        bestSpace = i;
      }
    }
  }
  if (bestSpace !== -1) {
    const left = prepared.slice(0, bestSpace).trim();
    const right = prepared.slice(bestSpace + 1).trim();
    if (left.length > 0 && right.length > 0) return [left, right];
  }

  return null;
}

function buildCacheKey(params: {
  text: string;
  kind: SlideKind;
  theme: ThemeConfig;
  hasHeading: boolean;
  hasFooter: boolean;
  resolution: OutputResolution;
}): string {
  const rule = getThemeRuleForKind(params.theme, params.kind);
  return [
    "v2",
    params.kind,
    params.resolution.width,
    params.resolution.height,
    params.hasHeading ? "H" : "h",
    params.hasFooter ? "F" : "f",
    rule.fontFamily,
    rule.fontWeight,
    rule.fontSizePx,
    rule.maxFontSizePx ?? "-",
    rule.minFontSizePx ?? "-",
    rule.marginTopPct ?? "-",
    rule.marginBottomPct ?? "-",
    rule.marginXPct ?? "-",
    params.text,
  ].join("|");
}

export function clearAutoFitCache(): void {
  fitCache.clear();
}

/**
 * Shared Auto-Fit & Auto-Split Entry Point (Item 17):
 * - Caches results per `(content, resolution, theme)` key at preview time so going live never flashes.
 * - B33 staged fit anchored on the theme font size: content fitting at the theme size renders
 *   at it exactly, shrink is capped at 20% below it, and anything deeper splits across slides
 *   rather than shrink; unsplittable leftovers fall back to the readable minimum.
 * - Splits at stanza/line (songs) or clause/sentence (scriptures/prose) boundaries.
 */
export function autoFitAndSplitSlideText(params: {
  text: string;
  kind: SlideKind;
  theme: ThemeConfig;
  hasHeading: boolean;
  hasFooter: boolean;
  resolution?: OutputResolution;
}): AutoFitSlideChunk[] {
  const resolution = params.resolution ?? DEFAULT_OUTPUT_RESOLUTION;
  const cacheKey = buildCacheKey({ ...params, resolution });
  const cached = fitCache.get(cacheKey);
  if (cached) return cached;

  const chunks: AutoFitSlideChunk[] = [];

  // B33: theme-anchored staged fit. The theme's font size is the anchor the engine
  // fits FROM, so moving the size slider always visibly changes the output:
  //   A. content that fits at the theme size renders exactly at the theme size
  //   B. gentle shrink, at most 20% below the theme size, keeps a single slide
  //   C. otherwise split into two readable slides rather than shrink deeply
  //   D. unsplittable leftovers drop to the readable minimum as a last resort
  const rule = getThemeRuleForKind(params.theme, params.kind);
  const defaultMin =
    params.kind === "song" ? 36 : params.kind === "scripture" ? 32 : 30;
  const readableMin = Math.max(20, rule.minFontSizePx ?? defaultMin);
  const growCeiling = Math.max(readableMin, rule.maxFontSizePx ?? rule.fontSizePx);
  const basePx = Math.min(rule.fontSizePx, growCeiling);
  const shrinkFloor = Math.min(basePx, Math.max(readableMin, Math.round(basePx * 0.8)));

  const measureIn = (segText: string, minRefPx: number, maxRefPx: number) =>
    fitTextToSlideBox({
      text: segText,
      kind: params.kind,
      theme: params.theme,
      hasHeading: params.hasHeading,
      hasFooter: params.hasFooter,
      resolution,
      bounds: { minRefPx, maxRefPx },
    });

  const pushChunk = (segText: string, measurement: AutoFitMeasurement) => {
    chunks.push({
      body: segText,
      arrangedBody: measurement.arrangedText,
      fittedFontSizePx: measurement.fontSizePx,
      referenceFontSizePx: measurement.referenceFontSizePx,
      measurement,
    });
  };

  const processSegment = (segText: string, depth: number) => {
    // Stage A: content that fits at the theme size renders exactly at the theme size
    let measurement = measureIn(segText, basePx, basePx);
    if (measurement.fits) {
      pushChunk(segText, measurement);
      return;
    }

    // Stage B: gentle shrink, still one slide
    if (shrinkFloor < basePx) {
      measurement = measureIn(segText, shrinkFloor, basePx - 1);
      if (measurement.fits) {
        pushChunk(segText, measurement);
        return;
      }
    }

    // Stage C: split rather than shrink deeply
    if (depth < 5) {
      const split =
        params.kind === "song" ? splitSongBlockInTwo(segText) : splitProseInTwo(segText);
      if (split) {
        processSegment(split[0], depth + 1);
        processSegment(split[1], depth + 1);
        return;
      }
    }

    // Stage D: last resort — readable floor
    measurement = measureIn(segText, readableMin, Math.max(readableMin, shrinkFloor - 1));
    pushChunk(segText, measurement);
  };

  processSegment(params.text, 0);

  if (fitCache.size >= FIT_CACHE_LIMIT) {
    const firstKey = fitCache.keys().next().value;
    if (firstKey !== undefined) fitCache.delete(firstKey);
  }
  fitCache.set(cacheKey, chunks);
  return chunks;
}
