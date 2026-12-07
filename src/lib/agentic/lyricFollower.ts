import { LyricFollowSuggestion, RenderedSlide } from "../../types/domain";

/**
 * Module 3 — Lyric Following Engine.
 * Fuzzy-matches live sung transcript chunks against the current song's stored slides.
 * Uses normalized token overlap + bigram matching with a gentle forward bias so
 * worship slide turns stay accurate and predictable.
 */

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "you",
  "your",
  "are",
  "that",
  "with",
  "this",
  "all",
  "oh",
  "o",
  "yeah",
]);

export function tokenizeLyrics(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .replace(/'/g, "")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function buildBigrams(tokens: string[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) {
    out.add(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return out;
}

export function scoreSlideAgainstTranscript(
  transcriptTokens: string[],
  slideBody: string
): number {
  const slideTokens = tokenizeLyrics(slideBody);
  if (transcriptTokens.length < 2 || slideTokens.length === 0) return 0;

  const slideSet = new Set(slideTokens);
  const significantTranscript = transcriptTokens.filter((t) => !STOP_WORDS.has(t));
  const checkTokens = significantTranscript.length >= 2 ? significantTranscript : transcriptTokens;

  let unigramHits = 0;
  for (const t of checkTokens) {
    if (slideSet.has(t)) unigramHits++;
  }
  const unigramScore = unigramHits / Math.max(1, checkTokens.length);

  const tBigrams = buildBigrams(transcriptTokens);
  const sBigrams = buildBigrams(slideTokens);
  let bigramHits = 0;
  for (const bg of tBigrams) {
    if (sBigrams.has(bg)) bigramHits++;
  }
  const bigramScore = tBigrams.size > 0 ? bigramHits / tBigrams.size : 0;

  return Math.min(1, unigramScore * 0.55 + bigramScore * 0.45);
}

/**
 * Evaluates a live sung transcript window against the active song slides and returns
 * a suggestion if a different slide (especially the next slide or repeated chorus)
 * strongly matches what the worship team is singing.
 */
export function matchSungLyricSlide(
  transcriptSnippet: string,
  slides: RenderedSlide[],
  currentSlideIndex: number,
  minConfidence = 0.56
): LyricFollowSuggestion | null {
  if (slides.length <= 1) return null;
  const tokens = tokenizeLyrics(transcriptSnippet);
  if (tokens.length < 3) return null;

  // Use the tail of the sung window (most recent ~10 words)
  const recentTokens = tokens.slice(-10);

  // Require at least 3 distinct content tokens to prevent short worship ad-libs ("jesus is lord")
  // from firing spurious slide jumps
  const distinctRecent = new Set(recentTokens);
  if (distinctRecent.size < 3) return null;

  const currentRawScore =
    slides[currentSlideIndex]?.kind === "song"
      ? scoreSlideAgainstTranscript(recentTokens, slides[currentSlideIndex].body)
      : 0;

  let bestIndex = -1;
  let bestRawScore = 0;
  let bestRankScore = 0;

  for (let i = 0; i < slides.length; i++) {
    if (slides[i].kind !== "song" || i === currentSlideIndex) continue;
    const rawScore = scoreSlideAgainstTranscript(recentTokens, slides[i].body);
    if (rawScore <= 0) continue;

    // Tie-breaking preference ONLY (never inflates rawScore past the anti-flip-flop margin):
    // 1. Immediate next slide gets a slight tie-break bonus
    // 2. Any forward slide (i > currentSlideIndex) beats an earlier duplicate chorus on ties
    const forwardTieBreak =
      i === currentSlideIndex + 1 ? 0.04 : i > currentSlideIndex ? 0.015 : 0;
    const rankScore = rawScore + forwardTieBreak;

    if (
      rankScore > bestRankScore ||
      (Math.abs(rankScore - bestRankScore) < 1e-6 &&
        i > currentSlideIndex &&
        (bestIndex < currentSlideIndex || i < bestIndex))
    ) {
      bestRankScore = rankScore;
      bestRawScore = rawScore;
      bestIndex = i;
    }
  }

  // Only suggest moving if a different slide clearly beats threshold AND beats the current
  // slide's RAW score by a genuine margin (prevents split/repeated chorus flip-flopping).
  if (bestIndex === -1 || bestRawScore < minConfidence) {
    return null;
  }
  if (bestRawScore < currentRawScore + 0.12) {
    return null;
  }

  return {
    targetSlideIndex: bestIndex,
    targetSlideLabel: slides[bestIndex].label,
    confidence: Number(bestRawScore.toFixed(2)),
    matchedSnippet: transcriptSnippet.trim().slice(-100),
    detectedAt: new Date().toISOString(),
  };
}
