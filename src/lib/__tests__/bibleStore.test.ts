import { describe, expect, it } from "vitest";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "../bibleCatalog";
import { bibleStore } from "../bibleStore";
import { matchApiBiblesToCatalog, parseApiBibleChapterText } from "../apiBibleClient";

describe("Jewel City v1.1 Translation Registry & Store", () => {
  it("contains all 18 confirmed & recommended translations including Nigerian languages", () => {
    const codes = JEWEL_CITY_TRANSLATION_CATALOG.map((t) => t.code);
    // Confirmed English (9)
    for (const c of ["KJV", "TPT", "AMP", "MSG", "NIV", "NLT", "ERV", "ASV", "BBE"]) {
      expect(codes).toContain(c);
    }
    // Confirmed Nigerian Languages (4)
    for (const c of ["HAU", "YOR", "IGB", "PCM"]) {
      expect(codes).toContain(c);
    }
    // Recommended Additions (5)
    for (const c of ["WEB", "NKJV", "ESV", "NASB", "NET"]) {
      expect(codes).toContain(c);
    }
    expect(codes.length).toBe(18);
  });

  it("registers multiple translations, cycles with one keystroke, and searches across all", () => {
    bibleStore.registerTranslation(
      JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === "KJV")!,
      [
        {
          abbrev: "jhn",
          name: "John",
          chapters: [[], [], Array.from({ length: 16 }, (_, i) => (i === 15 ? "For God so loved the world, that he gave his only begotten Son." : `KJV v${i + 1}`))],
        },
      ]
    );
    bibleStore.registerTranslation(
      JEWEL_CITY_TRANSLATION_CATALOG.find((t) => t.code === "HAU")!,
      [
        {
          abbrev: "jhn",
          name: "John",
          chapters: [[], [], Array.from({ length: 16 }, (_, i) => (i === 15 ? "Gama Allah ya ƙaunaci duniya har ya ba da Ɗansa makaɗaici." : `HAU v${i + 1}`))],
        },
      ]
    );

    expect(bibleStore.isInstalled("KJV")).toBe(true);
    expect(bibleStore.isInstalled("HAU")).toBe(true);
    expect(bibleStore.cycleInstalledTranslation("KJV", 1)).toBe("HAU");
    expect(bibleStore.cycleInstalledTranslation("HAU", 1)).toBe("KJV");

    const allHits = bibleStore.searchKeyword("duniya", "ALL");
    expect(allHits.length).toBe(1);
    expect(allHits[0].translation).toBe("HAU");
    expect(allHits[0].book).toBe("John");
    expect(allHits[0].chapter).toBe(3);
    expect(allHits[0].verse).toBe(16);
  });

  it("bundles 4 public-domain translations offline including WEB from getbible.net", () => {
    const bundled = JEWEL_CITY_TRANSLATION_CATALOG.filter((t) => t.bundled);
    expect(bundled.map((t) => t.code)).toEqual(expect.arrayContaining(["KJV", "ASV", "BBE", "WEB"]));
    expect(bundled.length).toBe(4);
    const webMeta = bundled.find((t) => t.code === "WEB");
    expect(webMeta?.bundlePath).toBe("/bibles/web.json");
    expect(webMeta?.availabilityStatus).toBe("bundled");
  });

  it("matches API.Bible entries, parses chapter text, and feeds every available translation to Pass B", () => {
    const matches = matchApiBiblesToCatalog([
      { id: "id-niv", abbreviation: "NIV", name: "New International Version", language: { id: "eng", name: "English" } },
      { id: "id-nlt", abbreviation: "NLT", name: "New Living Translation", language: { id: "eng", name: "English" } },
      { id: "id-hau", abbreviation: "HAU", name: "Littafi Mai Tsarki", language: { id: "hau", name: "Hausa" } },
      { id: "id-yor", abbreviation: "YOR", name: "Bibeli Mimo", language: { id: "yor", name: "Yoruba" } },
      { id: "id-ibo", abbreviation: "IGB", name: "Baịbụl Nsọ", language: { id: "ibo", name: "Igbo" } },
      { id: "id-pcm", abbreviation: "PCM", name: "Nigerian Pidgin Bible", language: { id: "pcm", name: "Nigerian Pidgin" } },
    ]);
    expect(matches.NIV?.id).toBe("id-niv");
    expect(matches.NLT?.id).toBe("id-nlt");
    expect(matches.HAU?.id).toBe("id-hau");
    expect(matches.YOR?.id).toBe("id-yor");
    expect(matches.IGB?.id).toBe("id-ibo");
    expect(matches.PCM?.id).toBe("id-pcm");

    bibleStore.applyApiBibleCatalog(matches, true);
    expect(bibleStore.getStatus("NIV", true)).toBe("ready_to_download");
    expect(bibleStore.getStatus("ESV", true)).toBe("unavailable");

    const passBList = bibleStore.listAvailableForPassB().map((t) => t.code);
    expect(passBList).toContain("NIV");
    expect(passBList).toContain("HAU");
    expect(passBList).toContain("WEB");

    const parsedBracket = parseApiBibleChapterText("[1] In the beginning God created. [2] And the earth was void.");
    expect(parsedBracket).toEqual(["In the beginning God created.", "And the earth was void."]);
  });
});
