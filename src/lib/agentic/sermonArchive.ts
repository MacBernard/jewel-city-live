import { SermonArchive } from "../../types/domain";

export type SermonArtifactKind = "notes" | "quiz" | "devotional";

export interface GenerateArtifactOptions {
  archive: SermonArchive;
  kind: SermonArtifactKind;
  devotionalDays?: 3 | 5 | 7;
  geminiApiKey?: string;
  fetchImpl?: typeof fetch;
}

function buildOfflineFallbackMarkdown(
  archive: SermonArchive,
  kind: SermonArtifactKind,
  days: 3 | 5 | 7
): string {
  const refsList =
    archive.projectedRefs.length > 0
      ? archive.projectedRefs.map((r) => `- ${r}`).join("\n")
      : "- (Add scriptures referenced during the message)";

  const snippet = archive.transcriptText.trim()
    ? archive.transcriptText.trim().slice(0, 900)
    : "(No transcript recorded yet — paste or record the sermon transcript to enrich these notes.)";

  if (kind === "notes") {
    return `# ${archive.title} — Sermon Study Notes
**Church:** Jewel City Church, Gombe
**Service:** ${archive.serviceType} • **Date:** ${archive.serviceDate}
**Preacher:** ${archive.preacher || "Pastor"} ${archive.series ? `• **Series:** ${archive.series}` : ""}

## Key Scriptures Projected
${refsList}

## Message Excerpt / Summary
${snippet}

## Cell Group & Personal Reflection
1. What single truth from today's Word challenged or encouraged you most?
2. Which scripture above will you meditate on throughout this week?
3. What practical step of obedience will you take before next Sunday?
`;
  }

  if (kind === "quiz") {
    return `# ${archive.title} — Comprehension & Cell Group Quiz
**Series:** ${archive.series || "Sunday Word"} • **Date:** ${archive.serviceDate}

1. **Which primary scriptures anchored today's message?**
   - Scriptures covered: ${archive.projectedRefs.join(", ") || "Review the sermon notes"}
2. **In your own words, summarize the central call to action from "${archive.title}".**
3. **Application Check:** Name one habit or prayer focus this message calls Jewel City believers to practice this week.

*(Connect your Gemini API key in AI Pipeline → API Keys to auto-generate 5–8 custom multiple-choice questions with an answer key from the full sermon transcript.)*
`;
  }

  const dayBlocks = Array.from({ length: days }, (_, idx) => {
    const ref =
      archive.projectedRefs[idx % Math.max(1, archive.projectedRefs.length)] ||
      "(Add anchor scripture)";
    return `## Day ${idx + 1}: Walking in the Word
- **Anchor Scripture:** ${ref}
- **Reflection:** Meditate on how "${archive.title}" speaks into your spiritual walk today.
- **Prayer:** Lord, let Your Word take deep root in my heart and bear fruit in my life today. Amen.
- **Action Step:** Share one encouragement from ${ref} with someone today.`;
  }).join("\n\n");

  return `# ${archive.title} — ${days}-Day Devotional
**Jewel City Church, Gombe** • ${archive.serviceDate}${archive.preacher ? ` • ${archive.preacher}` : ""}

${dayBlocks}
`;
}

/**
 * Generates Sermon Study Notes, a Cell Group / Youth Quiz, or a 3/5/7-Day Devotional
 * from a saved SermonArchive. Uses Gemini when online + key configured; falls back cleanly offline.
 */
export async function generateSermonArtifact(
  options: GenerateArtifactOptions
): Promise<{ markdown: string; engine: "gemini" | "offline_template" }> {
  const { archive, kind } = options;
  const days = options.devotionalDays ?? 5;
  const key = options.geminiApiKey?.trim() || "";
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;

  if (key && isOnline && archive.transcriptText.trim().length >= 30) {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 25_000);
    try {
      const fetcher = options.fetchImpl ?? fetch;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`;

      const instruction =
        kind === "notes"
          ? "Write clear, inspiring Sermon Study Notes in Markdown with: Executive Summary, 3-5 Key Points with Scripture References, Memorable Quotes, and 4 Cell Group Discussion Questions."
          : kind === "quiz"
          ? "Write a 6-question multiple-choice Comprehension Quiz (A-D options) suitable for youth and cell groups based strictly on this sermon, followed by a concise Answer Key."
          : `Write a warm, biblically grounded ${days}-Day Devotional in Markdown for Jewel City Church Gombe based on this sermon. Each day must include: Day Title, Anchor Scripture, Short Devotional Reading (100-140 words), Declaration/Prayer, and Practical Action Step.`;

      const prompt = `${instruction}

Church: Jewel City Church, Gombe
Service: ${archive.serviceType} (${archive.serviceDate})
Sermon Title: ${archive.title}
Preacher: ${archive.preacher || "Pastor"}
Series: ${archive.series || "Standalone"}
Projected Scriptures: ${archive.projectedRefs.join(", ") || "None logged"}

Sermon Transcript:
"""${archive.transcriptText.slice(0, 24000)}"""`;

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
            temperature: 0.4,
            maxOutputTokens: 4096,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      });

      if (resp.ok) {
        const payload = (await resp.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) {
          return { markdown: text, engine: "gemini" };
        }
      }
    } catch {
      // Fall back cleanly to offline template
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  return {
    markdown: buildOfflineFallbackMarkdown(archive, kind, days),
    engine: "offline_template",
  };
}
