import { ScheduleItem } from "../../types/domain";
import { formatReferenceLabel, parseScriptureReference } from "../bibleParser";
import { postGeminiGenerateContent } from "../pipeline/geminiModels";

export interface GeneratedSermonSlide {
  id: string;
  kind: "slide" | "scripture";
  heading: string;
  body: string;
  footer?: string;
  scriptureRef?: {
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: string;
  };
}

export interface SermonToSlidesOptions {
  outlineText: string;
  sermonTitle?: string;
  preacher?: string;
  translation: string;
  geminiApiKey?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Deterministic offline parser: splits a pasted sermon outline into clean slides AND
 * detects Bible references via Pass A so scriptures become real themed scripture items.
 */
export function parseSermonOutlineOffline(
  outlineText: string,
  sermonTitle: string,
  preacher: string,
  translation: string
): GeneratedSermonSlide[] {
  const slides: GeneratedSermonSlide[] = [];

  if (sermonTitle.trim()) {
    slides.push({
      id: `sermon-title-${crypto.randomUUID()}`,
      kind: "slide",
      heading: "SERMON MESSAGE",
      body: sermonTitle.trim(),
      footer: preacher.trim() ? `${preacher.trim()} • Jewel City Church Gombe` : "Jewel City Church Gombe",
    });
  }

  const blocks = outlineText
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  let pointIndex = 1;
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const fullBlock = lines.join(" ");

    // Only convert a block into a pure Scripture slide if the matched reference spans
    // most of the block (prevents sermon points like "This is one truth..." from being wiped).
    const parsedRef = parseScriptureReference(fullBlock, { mode: "spoken" });
    const isStandaloneScripture =
      parsedRef !== null &&
      fullBlock.length <= 80 &&
      parsedRef.matchedText.length / Math.max(1, fullBlock.length) >= 0.55;
    if (parsedRef && isStandaloneScripture) {
      const label = formatReferenceLabel(
        parsedRef.book,
        parsedRef.chapter,
        parsedRef.verseStart,
        parsedRef.verseEnd
      );
      slides.push({
        id: `sermon-scr-${crypto.randomUUID()}`,
        kind: "scripture",
        heading: label,
        body: `${label} (${translation})`,
        footer: sermonTitle.trim() || "Sermon Scripture",
        scriptureRef: {
          book: parsedRef.book,
          chapter: parsedRef.chapter,
          verseStart: parsedRef.verseStart,
          verseEnd: parsedRef.verseEnd,
          translation,
        },
      });
      continue;
    }

    // Otherwise format as a clean sermon point slide
    const first = lines[0];
    const rest = lines.slice(1).join("\n");
    if (lines.length > 1) {
      slides.push({
        id: `sermon-pt-${crypto.randomUUID()}`,
        kind: "slide",
        heading: first.replace(/^#+\s*/, "").replace(/^[-*]\s*/, ""),
        body: rest,
        footer: sermonTitle.trim() || "Jewel City Church Gombe",
      });
    } else {
      slides.push({
        id: `sermon-pt-${crypto.randomUUID()}`,
        kind: "slide",
        heading: `POINT ${pointIndex++}`,
        body: first.replace(/^#+\s*/, "").replace(/^\d+[.)]\s*/, "").replace(/^[-*]\s*/, ""),
        footer: sermonTitle.trim() || "Jewel City Church Gombe",
      });
    }

    // Also pull out any scripture mentioned inside a longer paragraph as a follow-up slide
    if (parsedRef && !isStandaloneScripture) {
      const label = formatReferenceLabel(
        parsedRef.book,
        parsedRef.chapter,
        parsedRef.verseStart,
        parsedRef.verseEnd
      );
      slides.push({
        id: `sermon-scr-${crypto.randomUUID()}`,
        kind: "scripture",
        heading: label,
        body: `${label} (${translation})`,
        footer: sermonTitle.trim() || "Sermon Scripture",
        scriptureRef: {
          book: parsedRef.book,
          chapter: parsedRef.chapter,
          verseStart: parsedRef.verseStart,
          verseEnd: parsedRef.verseEnd,
          translation,
        },
      });
    }
  }

  return slides;
}

/**
 * Generates clean themed presentation slides from raw sermon notes.
 * Uses Gemini API when online + API key is configured; degrades seamlessly to the
 * offline outline parser when offline or without an API key.
 */
export async function generateSermonSlides(
  options: SermonToSlidesOptions
): Promise<{ slides: GeneratedSermonSlide[]; engine: "gemini" | "offline_parser" }> {
  const title = options.sermonTitle?.trim() || "";
  const preacher = options.preacher?.trim() || "";
  const outline = options.outlineText.trim();
  if (!outline) return { slides: [], engine: "offline_parser" };

  const key = options.geminiApiKey?.trim() || "";
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;

  if (key && isOnline) {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 20_000);
    try {
      const fetcher = options.fetchImpl ?? fetch;

      const prompt = `Convert these church sermon notes for Jewel City Church Gombe into crisp, projection-ready slides (readable from the back of the hall — max 30 words per slide).
Extract explicit Bible references as "scripture" slides with canonical book, chapter, verseStart, verseEnd.
Return ONLY valid JSON:
{"slides":[{"kind":"slide"|"scripture","heading":string,"body":string,"footer":string,"reference"?:string}]}

Sermon Title: ${title || "(infer from notes)"}
Preacher: ${preacher || "(optional)"}
Notes:
"""${outline}"""`;

      const { response: resp } = await postGeminiGenerateContent({
        apiKey: key,
        fetchImpl: fetcher,
        signal: controller.signal,
        body: {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
            maxOutputTokens: 2400,
            thinkingConfig: { thinkingBudget: 0 },
          },
        },
      });

      if (resp.ok) {
        const payload = (await resp.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const raw = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (raw) {
          const cleaned = raw.replace(/^```json\s*/i, "").replace(/\s*```$/, "").trim();
          const parsed = JSON.parse(cleaned) as {
            slides?: {
              kind?: unknown;
              heading?: unknown;
              body?: unknown;
              footer?: unknown;
              reference?: unknown;
            }[];
          };
          if (Array.isArray(parsed.slides) && parsed.slides.length > 0) {
            const asStr = (val: unknown, fallback = ""): string => {
              if (typeof val === "string") return val;
              if (Array.isArray(val)) return val.map((x) => String(x ?? "")).join("\n");
              return fallback;
            };
            const out: GeneratedSermonSlide[] = parsed.slides.map((s) => {
              const headingStr = asStr(s.heading);
              const bodyStr = asStr(s.body);
              const footerStr = asStr(s.footer) || title || "Jewel City Church Gombe";
              const refInput = asStr(s.reference) || headingStr || bodyStr;
              const maybeRef = parseScriptureReference(refInput, { mode: "spoken" });
              if (s.kind === "scripture" && maybeRef) {
                const refLabel = formatReferenceLabel(
                  maybeRef.book,
                  maybeRef.chapter,
                  maybeRef.verseStart,
                  maybeRef.verseEnd
                );
                return {
                  id: `sermon-gem-scr-${crypto.randomUUID()}`,
                  kind: "scripture",
                  heading: refLabel,
                  body: `${refLabel} (${options.translation})`,
                  footer: footerStr,
                  scriptureRef: {
                    book: maybeRef.book,
                    chapter: maybeRef.chapter,
                    verseStart: maybeRef.verseStart,
                    verseEnd: maybeRef.verseEnd,
                    translation: options.translation,
                  },
                };
              }
              return {
                id: `sermon-gem-${crypto.randomUUID()}`,
                kind: "slide",
                heading: headingStr || "SERMON POINT",
                body: bodyStr,
                footer: footerStr,
              };
            });
            return { slides: out, engine: "gemini" };
          }
        }
      }
    } catch {
      // Fall through gracefully to offline parser
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  return {
    slides: parseSermonOutlineOffline(outline, title, preacher, options.translation),
    engine: "offline_parser",
  };
}

/**
 * Converts reviewed GeneratedSermonSlides into ScheduleItems ready to append to the service queue.
 */
export function sermonSlidesToScheduleItems(
  slides: GeneratedSermonSlide[],
  sermonTitle: string
): ScheduleItem[] {
  const items: ScheduleItem[] = [];
  let slideGroup: { id: string; heading?: string; body: string; footer?: string }[] = [];

  const flushSlideGroup = () => {
    if (slideGroup.length === 0) return;
    items.push({
      id: `item-sermon-${crypto.randomUUID()}`,
      kind: "slide",
      title: sermonTitle.trim() || slideGroup[0].heading || "Sermon Slides",
      subtitle: `${slideGroup.length} slide${slideGroup.length > 1 ? "s" : ""}`,
      customSlides: slideGroup,
    });
    slideGroup = [];
  };

  for (const s of slides) {
    if (s.kind === "scripture" && s.scriptureRef) {
      flushSlideGroup();
      items.push({
        id: `item-sermon-scr-${crypto.randomUUID()}`,
        kind: "scripture",
        title: `${s.heading} (${s.scriptureRef.translation})`,
        subtitle: sermonTitle.trim() || "Sermon Scripture",
        scriptureRef: s.scriptureRef,
      });
    } else {
      slideGroup.push({
        id: s.id,
        heading: s.heading,
        body: s.body,
        footer: s.footer,
      });
    }
  }
  flushSlideGroup();
  return items;
}

/** B31: a deck saved to the Presentation archive (created via Sermon-to-Slides). */
export interface SavedDeck {
  id: string;
  name: string;
  slides: GeneratedSermonSlide[];
  createdAt: string;
  updatedAt: string;
}
