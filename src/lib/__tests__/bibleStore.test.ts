import { describe, expect, it } from "vitest";
import { JEWEL_CITY_TRANSLATION_CATALOG } from "../bibleCatalog";
import { bibleStore } from "../bibleStore";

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
});
