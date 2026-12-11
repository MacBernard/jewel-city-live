import { describe, expect, it, vi } from "vitest";
import {
  classifyMediaKind,
  joinLibraryPath,
  normalizeMediaAsset,
  parseFeedEmbed,
  resolveMediaThumbUrl,
  toLibraryRelativePath,
} from "../mediaLibrary";
import {
  IDLE_KEY_VALIDATION,
  isPassBArmed,
  validateDeepgramApiKey,
  validateGeminiApiKey,
} from "../pipeline/apiKeyValidator";
import { resolveUiTheme } from "../uiTheme";

describe("Bug 8 & Media Library Upgrade", () => {
  it("categorizes Images, Videos, Audio, Documents, and Live Feeds accurately", () => {
    expect(classifyMediaKind("sermon-bg.jpg")).toBe("image");
    expect(classifyMediaKind("worship-loop.wmv")).toBe("video");
    expect(classifyMediaKind("intro-clip.mp4")).toBe("video");
    expect(classifyMediaKind("choir-track.mp3")).toBe("audio");
    expect(classifyMediaKind("sermon-outline.pdf")).toBe("document");
    expect(classifyMediaKind("announcements.pptx")).toBe("document");
    expect(classifyMediaKind("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe("feed");
    expect(classifyMediaKind("http://192.168.1.50:8080/video.mjpg")).toBe("feed");
    // Must not treat Tauri asset.localhost URLs as remote feeds
    expect(
      classifyMediaKind("http://asset.localhost/C%3A%5CUsers%5Cbened%5Cphoto.png")
    ).toBe("image");
  });

  it("normalizes legacy absolute Windows paths and baked asset.localhost URLs to library-relative paths", () => {
    const lib = "C:\\Users\\bened\\Documents\\Jewel City Presenter";
    expect(
      toLibraryRelativePath(
        "C:\\Users\\bened\\Documents\\Jewel City Presenter\\media\\ew_import\\images\\Degon.jpg",
        lib
      )
    ).toBe("media/ew_import/images/Degon.jpg");

    expect(
      toLibraryRelativePath(
        "http://asset.localhost/C%3A%5CUsers%5Cbened%5CDocuments%5CJewel%20City%20Live%5Cmedia%5Cew_import%5Cvideos%5Cintro.mp4",
        lib
      )
    ).toBe("media/ew_import/videos/intro.mp4");

    const normalized = normalizeMediaAsset(
      {
        id: "ew-media-1",
        name: "Degon",
        folder: "EasyWorship Images",
        kind: "image",
        src: "C:\\Users\\bened\\Documents\\Jewel City Presenter\\media\\ew_import\\images\\Degon.jpg",
        createdAt: "2026-12-07T00:00:00Z",
      },
      lib
    );
    expect(normalized.relativePath).toBe("media/ew_import/images/Degon.jpg");
    expect(normalized.src).toBe("");
    expect(joinLibraryPath(lib, normalized.relativePath!)).toBe(
      "C:\\Users\\bened\\Documents\\Jewel City Presenter\\media\\ew_import\\images\\Degon.jpg"
    );
  });

  it("parses YouTube Live, HLS video, and MJPEG IP camera feeds cleanly", () => {
    const yt = parseFeedEmbed("https://www.youtube.com/live/abcdefghijk", true);
    expect(yt.kind).toBe("youtube");
    expect(yt.youtubeId).toBe("abcdefghijk");
    expect(yt.url).toContain("youtube.com/embed/abcdefghijk");
    expect(yt.url).toContain("mute=1");

    const ytThumb = resolveMediaThumbUrl(
      {
        id: "f1",
        name: "Main Stream",
        folder: "Live Feeds",
        kind: "feed",
        src: "https://youtu.be/abcdefghijk",
        createdAt: "2026-12-07T00:00:00Z",
      },
      null
    );
    expect(ytThumb).toBe("https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");

    expect(parseFeedEmbed("http://192.168.1.40/stream.mjpg").kind).toBe("mjpeg");
    expect(parseFeedEmbed("https://stream.church.local/live/index.m3u8").kind).toBe("video");
  });

  it("embeds YouTube Shorts and other variable-length IDs (B34: Error 153 fix)", () => {
    // The 10-char Shorts ID 0WbBuQ-Yrs used to fail the strict 11-char regex,
    // so the RAW shorts URL went into the iframe and YouTube showed Error 153.
    const shorts = parseFeedEmbed("https://www.youtube.com/shorts/0WbBuQ-Yrs");
    expect(shorts.kind).toBe("youtube");
    expect(shorts.youtubeId).toBe("0WbBuQ-Yrs");
    expect(shorts.url).toBe(
      "https://www.youtube.com/embed/0WbBuQ-Yrs?autoplay=1&mute=0&rel=0&playsinline=1"
    );

    // watch?v= with tracking params keeps the ID only.
    const watch = parseFeedEmbed("https://www.youtube.com/watch?v=0WbBuQ-Yrs&t=42s");
    expect(watch.kind).toBe("youtube");
    expect(watch.youtubeId).toBe("0WbBuQ-Yrs");

    // youtu.be shortener with share params, and a standard 11-char Shorts ID.
    const shortlink = parseFeedEmbed("https://youtu.be/abcdefghijk?si=xyz");
    expect(shortlink.kind).toBe("youtube");
    expect(shortlink.youtubeId).toBe("abcdefghijk");

    const shorts11 = parseFeedEmbed("https://youtube.com/shorts/abcdefghijk");
    expect(shorts11.kind).toBe("youtube");
    expect(shorts11.youtubeId).toBe("abcdefghijk");
  });
});

describe("Bug 9 API Key Live Validation & Pass B Armed Gate", () => {
  it("keeps Pass B un-armed until Gemini key actually validates cleanly", async () => {
    // Merely typing a key must NOT arm Pass B
    expect(isPassBArmed(true, "AIzaFakeKey123", IDLE_KEY_VALIDATION)).toBe(false);

    // Validating against Gemini -> 200 OK arms Pass B
    const okFetch = vi.fn(async () => new Response(JSON.stringify({ models: [] }), { status: 200 })) as unknown as typeof fetch;
    const validRes = await validateGeminiApiKey("AIzaRealKey123", okFetch);
    expect(validRes.status).toBe("valid");
    expect(isPassBArmed(true, "AIzaRealKey123", validRes)).toBe(true);
    // Changing the key invalidates armed state until re-validated
    expect(isPassBArmed(true, "AIzaDifferentKey", validRes)).toBe(false);
    // Turning Pass B off disarms even with valid key
    expect(isPassBArmed(false, "AIzaRealKey123", validRes)).toBe(false);

    // Rejected key -> invalid with provider reason
    const errFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { message: "API key not valid. Please pass a valid API key." } }),
          { status: 400 }
        )
    ) as unknown as typeof fetch;
    const invalidRes = await validateGeminiApiKey("bad-key", errFetch);
    expect(invalidRes.status).toBe("invalid");
    expect(invalidRes.message).toContain("API key not valid");
    expect(isPassBArmed(true, "bad-key", invalidRes)).toBe(false);

    // Network failure -> offline (saved, unverified) and NOT armed
    const offlineFetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    const offlineRes = await validateGeminiApiKey("AIzaOfflineKey", offlineFetch);
    expect(offlineRes.status).toBe("offline");
    expect(isPassBArmed(true, "AIzaOfflineKey", offlineRes)).toBe(false);
  });

  it("validates Deepgram API key and reports valid, rejected, and offline states", async () => {
    const okFetch = vi.fn(async () => new Response(JSON.stringify({ projects: [] }), { status: 200 })) as unknown as typeof fetch;
    const valid = await validateDeepgramApiKey("dg_valid", okFetch);
    expect(valid.status).toBe("valid");

    const badFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ err_msg: "Invalid credentials." }), { status: 401 })
    ) as unknown as typeof fetch;
    const invalid = await validateDeepgramApiKey("dg_bad", badFetch);
    expect(invalid.status).toBe("invalid");
    expect(invalid.message).toContain("Invalid credentials");

    const netErrFetch = vi.fn(async () => {
      throw new TypeError("NetworkError");
    }) as unknown as typeof fetch;
    const offline = await validateDeepgramApiKey("dg_offline", netErrFetch);
    expect(offline.status).toBe("offline");
  });
});

describe("UI Theme Mode Resolution", () => {
  it("resolves explicit dark and light modes and defaults to dark when OS preference is absent", () => {
    expect(resolveUiTheme("dark")).toBe("dark");
    expect(resolveUiTheme("light")).toBe("light");
    expect(resolveUiTheme("system")).toBe("dark");
  });
});
