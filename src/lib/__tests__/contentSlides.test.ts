import { describe, expect, it } from "vitest";
import {
  generateContentSlides,
  parseContentSlidesJson,
  splitTopicOffline,
} from "../agentic/contentSlides";

describe("parseContentSlidesJson", () => {
  const topic = "Sunday Thanksgivings";

  it("parses a clean JSON payload into slides", () => {
    const raw = JSON.stringify({
      slides: [
        { heading: "Harvest Sunday", body: "Bring your thanksgiving offering this Sunday.", footer: "Jewel City Church Gombe" },
        { heading: "Visitors Welcome", body: "First time with us? Stop by the welcome desk after service.", footer: "" },
      ],
    });
    const slides = parseContentSlidesJson(raw, topic);
    expect(slides).toHaveLength(2);
    expect(slides[0].kind).toBe("slide");
    expect(slides[1].footer).toBe("Jewel City Church Gombe");
  });

  it("strips markdown fences around the JSON", () => {
    const raw = "```json\n" + JSON.stringify({ slides: [{ heading: "A", body: "B" }] }) + "\n```";
    expect(parseContentSlidesJson(raw, topic)).toHaveLength(1);
  });

  it("caps at 8 slides", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ heading: `S${i}`, body: "x" }));
    expect(parseContentSlidesJson(JSON.stringify({ slides: many }), topic)).toHaveLength(8);
  });

  it("drops empty slides and tolerates junk entries", () => {
    const raw = JSON.stringify({ slides: [{ heading: "", body: "" }, "junk", { heading: "Real", body: "x" }] });
    expect(parseContentSlidesJson(raw, topic)).toHaveLength(1);
  });

  it("returns nothing for invalid JSON", () => {
    expect(parseContentSlidesJson("not json at all", topic)).toEqual([]);
  });
});

describe("splitTopicOffline", () => {
  it("makes one slide per non-empty line", () => {
    const slides = splitTopicOffline("Youth Sunday is Dec 13\n\nChoir practice moves to Friday 5 PM");
    expect(slides).toHaveLength(2);
    expect(slides[0].footer).toBe("Jewel City Church Gombe");
  });

  it("shortens long lines to a five-word heading", () => {
    const slides = splitTopicOffline("The annual harvest thanksgiving holds next Sunday morning");
    expect(slides[0].heading).toBe("The annual harvest thanksgiving holds");
  });
});

describe("generateContentSlides", () => {
  it("uses Gemini when a key is present and the fetch succeeds", async () => {
    const inner = JSON.stringify({ slides: [{ heading: "AI Slide", body: "Body" }] });
    const payload = {
      candidates: [{ content: { parts: [{ text: inner }] } }],
    };
    const fetchImpl = (async () => new Response(JSON.stringify(payload), { status: 200 })) as typeof fetch;
    const res = await generateContentSlides({
      topic: "Announcements",
      geminiApiKey: "test-key",
      fetchImpl,
    });
    expect(res.engine).toBe("gemini");
    expect(res.slides[0].heading).toBe("AI Slide");
  });

  it("falls back to the offline split when the key is missing", async () => {
    const res = await generateContentSlides({ topic: "Line one\nLine two" });
    expect(res.engine).toBe("offline_split");
    expect(res.slides).toHaveLength(2);
  });

  it("falls back to the offline split when Gemini fails", async () => {
    const fetchImpl = (async () => new Response("{}", { status: 500 })) as typeof fetch;
    const res = await generateContentSlides({
      topic: "Harvest Sunday",
      geminiApiKey: "test-key",
      fetchImpl,
    });
    expect(res.engine).toBe("offline_split");
    expect(res.slides[0].body).toBe("Harvest Sunday");
  });
});
