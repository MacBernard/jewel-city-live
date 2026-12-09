import { GeneratedSermonSlide } from "./sermonToSlides";
import { postGeminiGenerateContent } from "../pipeline/geminiModels";

export interface ContentSlidesOptions {
  /** Short brief of what the slides should announce or present. */
  topic: string;
  /** How many slides to ask for (2-6). */
  slideCount?: number;
  geminiApiKey?: string;
  fetchImpl?: typeof fetch;
}

const MAX_SLIDES = 8;

function asStr(val: unknown, fallback = ""): string {
  if (typeof val === "string") return val;
  if (Array.isArray(val)) return val.map((x) => String(x ?? "")).join("\n");
  return fallback;
}

/**
 * Sanitizes a raw model response into clean, projection-ready content slides.
 * Only "slide" kind is produced: content slides never pretend to be scriptures.
 */
export function parseContentSlidesJson(raw: string, topic: string): GeneratedSermonSlide[] {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/, "")
    .replace(/\s*```$/, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return [];
  }

  const arr = Array.isArray(parsed) ? parsed : (parsed as { slides?: unknown }).slides;
  if (!Array.isArray(arr)) return [];

  const fallbackFooter = "Jewel City Church Gombe";
  const slides: GeneratedSermonSlide[] = [];
  for (const s of arr.slice(0, MAX_SLIDES)) {
    if (typeof s !== "object" || s === null) continue;
    const rec = s as Record<string, unknown>;
    const heading = asStr(rec.heading).slice(0, 80).trim();
    const body = asStr(rec.body).slice(0, 600).trim();
    if (!heading && !body) continue;
    slides.push({
      id: `content-${crypto.randomUUID()}`,
      kind: "slide",
      heading: heading || topic.slice(0, 60),
      body,
      footer: asStr(rec.footer).slice(0, 120).trim() || fallbackFooter,
    });
  }
  return slides;
}

/** Deterministic offline fallback: each non-empty line of the brief becomes one slide. */
export function splitTopicOffline(topic: string): GeneratedSermonSlide[] {
  return topic
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, MAX_SLIDES)
    .map((line) => {
      const words = line.split(/\s+/);
      const heading = (words.length <= 6 ? line : words.slice(0, 5).join(" ")).slice(0, 80);
      return {
        id: `content-off-${crypto.randomUUID()}`,
        kind: "slide" as const,
        heading,
        body: line,
        footer: "Jewel City Church Gombe",
      };
    });
}

/**
 * AI-generated content slides (EasyWorship gap: content slides): turns a short brief
 * (announcements, welcome, program of events) into clean themed presentation slides.
 * Uses Gemini when a key is configured and the PC is online; otherwise splits the
 * brief's lines into plain slides so the operator is never blocked.
 */
export async function generateContentSlides(
  options: ContentSlidesOptions
): Promise<{ slides: GeneratedSermonSlide[]; engine: "gemini" | "offline_split" }> {
  const topic = options.topic.trim();
  if (!topic) return { slides: [], engine: "offline_split" };
  const count = Math.max(1, Math.min(6, Math.round(options.slideCount ?? 3)));
  const key = options.geminiApiKey?.trim() || "";
  // navigator.onLine is undefined in some Node versions; only skip when we truly know we are offline.
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine !== false;

  if (key && isOnline) {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 20_000);
    try {
      const fetcher = options.fetchImpl ?? fetch;
      const prompt = `Write ${count} church content slides for Jewel City Church Gombe from this brief. Announcements and information slides only (welcome, programs, notices) - keep each slide readable from the back of the hall: heading max 6 words, body max 30 words. Footer is always "Jewel City Church Gombe".
Return ONLY valid JSON:
{"slides":[{"heading":string,"body":string,"footer":string}]}

Brief: """${topic}"""`;

      const { response: resp } = await postGeminiGenerateContent({
        apiKey: key,
        fetchImpl: fetcher,
        signal: controller.signal,
        body: {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: "application/json",
            maxOutputTokens: 1600,
            thinkingConfig: { thinkingBudget: 0 },
          },
        },
      });

      if (resp.ok) {
        const payload = (await resp.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const raw = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        const parsed = parseContentSlidesJson(raw, topic);
        if (parsed.length > 0) return { slides: parsed, engine: "gemini" };
      }
    } catch {
      // fall through to the offline split
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  return { slides: splitTopicOffline(topic), engine: "offline_split" };
}
