import { describe, expect, it, vi } from "vitest";
import { detectScripturePassA, parseScriptureReference } from "../bibleParser";
import { parseVoiceCommand } from "../agentic/voiceCommands";
import { matchSungLyricSlide } from "../agentic/lyricFollower";
import { parseSermonOutlineOffline } from "../agentic/sermonToSlides";
import { detectScripturePassBGemini } from "../pipeline/passBGemini";
import { clearCachedGeminiModel, postGeminiGenerateContent } from "../pipeline/geminiModels";
import { isSafeHttpUrl, parseFeedEmbed } from "../mediaLibrary";
import { JEWEL_CITY_ROYAL_THEME } from "../storage";
import { RenderedSlide } from "../../types/domain";

describe("Wave 1 Audit Hardening — Pass A Spoken Parser & Bounds", () => {
  it("never false-triggers on everyday English stopwords (is, am, he, song, act)", () => {
    expect(detectScripturePassA("The service is 9:30 every Sunday")).toBeNull();
    expect(detectScripturePassA("Hear O Israel the Lord our God is one")).toBeNull();
    expect(detectScripturePassA("We love him because he first loved us")).toBeNull();
    expect(detectScripturePassA("I am one of the elders here")).toBeNull();
    expect(detectScripturePassA("Let us sing song 1 together")).toBeNull();
  });

  it("skips invalid earlier words and finds the real citation later in the sentence", () => {
    const ev = detectScripturePassA("This is one truth we see in Romans 8:28 today");
    expect(ev).not.toBeNull();
    expect(ev?.book).toBe("Romans");
    expect(ev?.chapter).toBe(8);
    expect(ev?.verseStart).toBe(28);
  });

  it("handles Whisper/Deepgram trailing periods, commas before verse, and single-chapter ranges", () => {
    const period = detectScripturePassA("Open to John chapter three verse sixteen.");
    expect(period?.referenceLabel).toBe("John 3:16");

    const comma = detectScripturePassA("Turn to Romans chapter 8, verse 28.");
    expect(comma?.referenceLabel).toBe("Romans 8:28");

    const judeVerse = detectScripturePassA("Read Jude verse 24");
    expect(judeVerse?.referenceLabel).toBe("Jude 1:24");

    const judeRange = detectScripturePassA("Read Jude 24-25");
    expect(judeRange?.referenceLabel).toBe("Jude 1:24-25");
  });

  it("rejects out-of-bounds chapters like John 99:1", () => {
    expect(detectScripturePassA("John 99:1")).toBeNull();
    expect(parseScriptureReference("Isaiah 99:5")).toBeNull();
  });
});

describe("Wave 1 Audit Hardening — Voice Commands & Lyric Follower", () => {
  it("blocks mid-sermon false-trigger sentences even when mentioning Jewel City or media", () => {
    expect(parseVoiceCommand("At Jewel City we will never go back", true)).toBeNull();
    expect(parseVoiceCommand("Tell media not to put a black screen", true)).toBeNull();
    expect(parseVoiceCommand("Please switch to websites", false)).toBeNull();
    expect(parseVoiceCommand("We must change to passionate worship", false)).toBeNull();
    expect(parseVoiceCommand("They will change to network television", false)).toBeNull();
  });

  it("still accepts tight wake-word booth commands", () => {
    expect(parseVoiceCommand("Jewel City clear screen", true)?.action).toEqual({ type: "clear" });
    expect(parseVoiceCommand("booth next verse", true)?.action).toEqual({ type: "next" });
    expect(parseVoiceCommand("operator switch to Hausa", true)?.action).toEqual({
      type: "switch_translation",
      code: "HAU",
    });
  });

  it("does not flip-flop on identical/tied chorus slides and prefers forward chorus after a bridge", () => {
    const makeSlide = (id: string, label: string, body: string): RenderedSlide => ({
      id,
      kind: "song",
      label,
      body,
      theme: JEWEL_CITY_ROYAL_THEME,
    });

    const slides: RenderedSlide[] = [
      makeSlide("s0", "Verse 1", "Blessed assurance Jesus is mine oh what a foretaste of glory divine"),
      makeSlide("s1", "Chorus 1", "This is my story this is my song praising my savior all the day long"),
      makeSlide("s2", "Bridge", "Perfect submission all is at rest I in my savior am happy and blest"),
      makeSlide("s3", "Chorus 2", "This is my story this is my song praising my savior all the day long"),
    ];

    // Singing Chorus 1 while already on Chorus 1 must NOT jump to Chorus 2 on a score tie
    expect(
      matchSungLyricSlide("this is my story this is my song praising my savior", slides, 1)
    ).toBeNull();

    // Singing Chorus after Bridge (index 2) must jump FORWARD to Chorus 2 (index 3), not backward to Chorus 1
    const afterBridge = matchSungLyricSlide(
      "this is my story this is my song praising my savior",
      slides,
      2
    );
    expect(afterBridge).not.toBeNull();
    expect(afterBridge?.targetSlideIndex).toBe(3);
  });
});

describe("Wave 1 Audit Hardening — Gemini Pass B, Sermon-to-Slides & Feed XSS", () => {
  it("sends Gemini key in x-goog-api-key header with thinkingBudget: 0 and clamps malformed numbers", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = "";

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      found: true,
                      book: "John",
                      chapter: 3,
                      verseStart: 16,
                      verseEnd: "not-a-number",
                      matchedTranslation: "KJV",
                      confidence: 95,
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const res = await detectScripturePassBGemini({
      transcriptWindow: "For God so loved the world that he gave his son",
      apiKey: "AIza-test-secret",
      configuredTranslations: ["KJV"],
      confidenceThreshold: 0.78,
      fetchImpl: mockFetch,
    });

    expect(capturedUrl).not.toContain("AIza-test-secret");
    expect(capturedHeaders["x-goog-api-key"]).toBe("AIza-test-secret");
    expect(capturedBody).toContain('"thinkingBudget":0');
    expect(res).not.toBeNull();
    expect(res?.confidence).toBe(1);
    expect(res?.verseEnd).toBe(16);
    expect(res?.matchedTranslation).toBe("KJV");
  });

  it("keeps short sermon points with 'is one' as sermon slides instead of bogus scripture slides", () => {
    const slides = parseSermonOutlineOffline(
      "This is one truth we must hold onto in Gombe.",
      "Faith Walk",
      "Pastor",
      "KJV"
    );
    expect(slides.some((s) => s.kind === "scripture")).toBe(false);
    expect(slides.some((s) => s.body.includes("This is one truth"))).toBe(true);
  });

  it("blocks javascript: and data: URLs in parseFeedEmbed while allowing https:// streams", () => {
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(parseFeedEmbed("javascript:alert(1)").url).toBe("");
    expect(parseFeedEmbed("data:text/html,<h1>x</h1>").url).toBe("");

    const yt = parseFeedEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(yt.kind).toBe("youtube");
    expect(yt.url).toContain("https://www.youtube.com/embed/dQw4w9WgXcQ");
  });

  it("auto-discovers an active Gemini Flash model via /v1beta/models when the default model returns HTTP 404", async () => {
    clearCachedGeminiModel();
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("gemini-2.5-flash:generateContent")) {
        return new Response(JSON.stringify({ error: { message: "Model not found" } }), { status: 404 });
      }
      if (url.includes("/v1beta/models?pageSize=")) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: "models/gemini-2.0-flash",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "John 3:16" }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const { response, model } = await postGeminiGenerateContent({
      apiKey: "test-404-key",
      fetchImpl: mockFetch,
      body: { contents: [{ parts: [{ text: "hi" }] }] },
    });

    expect(response.ok).toBe(true);
    expect(model).toBe("gemini-2.0-flash");
    expect(calls.some((u) => u.includes("/v1beta/models?pageSize="))).toBe(true);
    expect(calls.some((u) => u.includes("gemini-2.0-flash:generateContent"))).toBe(true);
  });
});
