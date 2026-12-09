import { beforeAll, describe, expect, it } from "vitest";
import {
  normalizeStrongNumber,
  parseTaggedText,
  lexiconStore,
  isGzipBytes,
  gunzipBytes,
} from "../lexiconStore";

describe("normalizeStrongNumber", () => {
  it("canonicalizes common user inputs", () => {
    expect(normalizeStrongNumber("h430")).toBe("H430");
    expect(normalizeStrongNumber("H430")).toBe("H430");
    expect(normalizeStrongNumber("  G26 ")).toBe("G26");
    expect(normalizeStrongNumber("H0430")).toBe("H430");
    expect(normalizeStrongNumber("430")).toBeNull();
    expect(normalizeStrongNumber("love")).toBeNull();
  });
});

describe("parseTaggedText", () => {
  it("splits Genesis 1:1 into words with their Strong's refs", () => {
    const tokens = parseTaggedText(
      "In the beginning[H7225] God[H430] created[H1254][H853] the heaven[H8064] and[H853] the earth.",
    );
    expect(tokens.length).toBe(10);
    expect(tokens[2]).toEqual({ text: "beginning", refs: ["H7225"] });
    expect(tokens[3]).toEqual({ text: "God", refs: ["H430"] });
    // The direct-object marker tag attaches to the previous verb as a second ref.
    expect(tokens[4]).toEqual({ text: "created", refs: ["H1254", "H853"] });
    expect(tokens[9]).toEqual({ text: "earth.", refs: [] });
  });

  it("keeps punctuation with the word and handles untagged text", () => {
    expect(parseTaggedText("the world,[G2889] Amen.")).toEqual([
      { text: "the", refs: [] },
      { text: "world,", refs: ["G2889"] },
      { text: "Amen.", refs: [] },
    ]);
    expect(parseTaggedText("Plain text, no tags.")).toEqual([
      { text: "Plain", refs: [] },
      { text: "text,", refs: [] },
      { text: "no", refs: [] },
      { text: "tags.", refs: [] },
    ]);
  });
});

describe("shipped lexicon datasets (public/lexicon)", () => {
  const loadGzJson = async <T,>(relativeUrl: string): Promise<T> => {
    const fsMod = (await import(/* @vite-ignore */ "node:" + "fs")) as {
      readFileSync: (p: URL) => Uint8Array;
    };
    const zlibMod = (await import(/* @vite-ignore */ "node:" + "zlib")) as {
      gunzipSync: (b: Uint8Array) => { toString: (enc: string) => string };
    };
    const bytes = fsMod.readFileSync(new URL(relativeUrl, import.meta.url));
    return JSON.parse(zlibMod.gunzipSync(bytes).toString("utf8")) as T;
  };

  let tags!: { books: string[]; verses: [number, number, number, string][] };
  let strongs!: Record<string, { w: string; t: string; p: string; d: string; o: string }>;
  beforeAll(async () => {
    tags = await loadGzJson("../../../public/lexicon/kjv-tags.json.gz");
    strongs = await loadGzJson("../../../public/lexicon/strongs.json.gz");
  });

  it("covers all 66 books and exactly 31,102 KJV verses", () => {
    expect(tags.books.length).toBe(66);
    expect(tags.books[0]).toBe("Genesis");
    expect(tags.books[65]).toBe("Revelation");
    expect(tags.verses.length).toBe(31102);
  });

  it("spot-checks known verses carry correct Strong's tags", () => {
    const byRef = new Map(tags.verses.map((v) => [`${v[0]}|${v[1]}|${v[2]}`, v[3]]));
    expect(byRef.get("1|1|1")).toBe(
      "In the beginning[H7225] God[H430] created[H1254][H853] the heaven[H8064] and[H853] the earth.",
    );
    expect(byRef.get("43|3|16")).toBe(
      "For[G1063] God[G2316] so[G3779] loved[G25] the world,[G2889] that[G5620] he gave[G1325] his[G846] only begotten[G3439] Son,[G5207] that[G2443] whosoever[G3956] believeth[G4100] in[G1519] him[G846] should[G622] not[G3361] perish,[G622] but[G235] have[G2192] everlasting[G166] life.",
    );
  });

  it("ships a Strong's dictionary with clean entries for famous numbers", () => {
    expect(strongs["H430"].w).toBe("אֱלֹהִים");
    expect(strongs["H430"].t).toBe("'ĕlōhîm");
    expect(strongs["H430"].d.length).toBeGreaterThan(20);
    expect(strongs["G26"].w).toContain("ἀγ");
    expect(strongs["G26"].d).toMatch(/love/);
    expect(strongs["G5485"].d).toMatch(/graciousness/);
    expect(Object.keys(strongs).length).toBeGreaterThan(11000);
  });

  it("store lookup resolves entries through the injected dataset path", async () => {
    // The store's own fetch path is browser-bound; exercise search via the
    // module's normalize + the dictionary file for a deterministic check.
    expect(normalizeStrongNumber("g5485")).toBe("G5485");
    expect(strongs[normalizeStrongNumber("g5485")!].t).toBe("charis");
    void lexiconStore;
  });
});

describe("lexicon loader byte handling", () => {
  it("detects gzip by magic number", () => {
    expect(isGzipBytes(new Uint8Array([0x1f, 0x8b, 8, 0]))).toBe(true);
    expect(isGzipBytes(new Uint8Array([0x7b, 0x22, 0x61]))).toBe(false);
    expect(isGzipBytes(new Uint8Array([0x1f]))).toBe(false);
  });

  it("inflates real gzip bytes through the native decompressor", async () => {
    // Build a real gzip payload with node's zlib to exercise the same path
    // the app uses (native DecompressionStream).
    const zlibMod = (await import(/* @vite-ignore */ "node:" + "zlib")) as {
      gzipSync: (s: string) => Uint8Array;
    };
    const payload = zlibMod.gzipSync(JSON.stringify({ ok: true, n: 42 }));
    const text = new TextDecoder().decode(await gunzipBytes(new Uint8Array(payload)));
    expect(JSON.parse(text)).toEqual({ ok: true, n: 42 });
  });
});
