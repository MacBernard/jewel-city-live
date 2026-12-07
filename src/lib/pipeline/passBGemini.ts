import { VerseDetectionEvent } from "../../types/domain";
import { CANONICAL_BOOKS, formatReferenceLabel } from "../bibleParser";
import { bibleStore } from "../bibleStore";

export interface PassBOptions {
  apiKey: string;
  transcriptWindow: string;
  configuredTranslations: string[];
  confidenceThreshold: number;
  fetchImpl?: typeof fetch;
}

interface GeminiVerseResponse {
  found?: boolean;
  book?: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
  matchedTranslation?: string;
  confidence?: number;
}

const CANONICAL_MAP = new Map<string, string>();
for (const entry of CANONICAL_BOOKS) {
  CANONICAL_MAP.set(entry.canonical.toLowerCase(), entry.canonical);
  for (const a of entry.aliases) {
    CANONICAL_MAP.set(a.toLowerCase(), entry.canonical);
  }
}

export function normalizeCanonicalBook(rawBook: string): string | null {
  const cleaned = rawBook.trim().toLowerCase().replace(/\s+/g, " ");
  return CANONICAL_MAP.get(cleaned) ?? null;
}

/**
 * Pass B — Online Gemini Translation-Aware Uncited Scripture Detector (PRD v1.1).
 *
 * Matches spoken sermon wording against every configured translation in Jewel City's set
 * (KJV, TPT, AMP, MSG, NIV, NLT, ERV, ASV, BBE, Hausa, Yoruba, Igbo, Pidgin, etc.).
 * Enforces strict silence discipline: stays silent below `confidenceThreshold` (default 0.78)
 * and verifies that the verse exists in the local Bible store before emitting.
 */
export async function detectScripturePassBGemini(
  options: PassBOptions
): Promise<VerseDetectionEvent | null> {
  const key = options.apiKey.trim();
  const windowText = options.transcriptWindow.trim();
  if (!key || windowText.length < 18) return null;

  const translationList =
    options.configuredTranslations.length > 0
      ? options.configuredTranslations.join(", ")
      : "KJV, ASV, BBE, TPT, AMP, MSG, NIV, NLT, ERV, Hausa, Yoruba, Igbo, Nigerian Pidgin";

  const prompt = `You are a church presentation scripture detector for Jewel City Church Gombe.
Analyze the live sermon transcript excerpt below. Determine if the preacher is quoting or closely paraphrasing a specific Bible verse WITHOUT citing its chapter and verse.
The preacher may be quoting from ANY of these translations: ${translationList}.

STRICT RULES:
1. Only set "found": true if you are genuinely confident it matches a specific Bible verse.
2. If it is ordinary preaching, prayer, worship commentary, or vague biblical language without a clear verse, return {"found": false, "confidence": 0}.
3. Use standard Protestant 66-book English names (e.g., "Psalms", "Romans", "1 Corinthians", "John").
4. Return ONLY valid JSON matching this schema:
{"found": boolean, "book": string, "chapter": number, "verseStart": number, "verseEnd": number, "matchedTranslation": string, "confidence": number}

Transcript:
"""${windowText}"""`;

  const fetcher = options.fetchImpl ?? fetch;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 7_500);

  try {
    const resp = await fetcher(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.0,
          responseMimeType: "application/json",
          maxOutputTokens: 256,
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    });

    if (!resp.ok) return null;
    const payload = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const rawJson = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!rawJson) return null;

    const cleanedJson = rawJson
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    const parsed = JSON.parse(cleanedJson) as GeminiVerseResponse;
    if (!parsed.found) return null;

    const rawConf = typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
      ? parsed.confidence
      : 0;
    const confidence = Math.max(0, Math.min(1, rawConf));
    // Silence discipline: never guess loudly below threshold
    if (confidence < options.confidenceThreshold) return null;

    const canonicalBook = parsed.book ? normalizeCanonicalBook(parsed.book) : null;
    const chapter = Math.floor(Number(parsed.chapter));
    const verseStart = Math.floor(Number(parsed.verseStart));
    const parsedEnd = parsed.verseEnd !== undefined ? Math.floor(Number(parsed.verseEnd)) : verseStart;
    let verseEnd = Number.isFinite(parsedEnd) ? Math.max(verseStart, parsedEnd) : verseStart;

    if (!canonicalBook || !Number.isFinite(chapter) || chapter <= 0 || !Number.isFinite(verseStart) || verseStart <= 0) {
      return null;
    }

    // Anti-hallucination verification against any installed local Bible translation
    const installed = bibleStore.listInstalledTranslations();
    const verifyCode = bibleStore.isInstalled("KJV") ? "KJV" : installed[0]?.code;
    if (verifyCode) {
      const chCount = bibleStore.getChapterCount(canonicalBook, verifyCode);
      if (chCount <= 0 || chapter > chCount) return null;
      const vCount = bibleStore.getVerseCount(canonicalBook, chapter, verifyCode);
      if (vCount <= 0 || verseStart > vCount) return null;
      if (verseEnd > vCount) verseEnd = vCount;
    }

    return {
      id: crypto.randomUUID(),
      book: canonicalBook,
      chapter,
      verseStart,
      verseEnd,
      referenceLabel: formatReferenceLabel(canonicalBook, chapter, verseStart, verseEnd),
      pass: "pass_b_gemini",
      confidence,
      matchedTranslation:
        typeof parsed.matchedTranslation === "string" && parsed.matchedTranslation.trim()
          ? parsed.matchedTranslation.trim().toUpperCase()
          : undefined,
      transcriptSnippet: windowText.slice(-180),
      detectedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
