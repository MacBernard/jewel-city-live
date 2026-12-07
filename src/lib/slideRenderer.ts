import {
  MediaAsset,
  RenderedSlide,
  ScheduleItem,
  ScriptureRef,
  Song,
  ThemeConfig,
} from "../types/domain";
import { bibleStore } from "./bibleStore";
import { formatReferenceLabel } from "./bibleParser";
import { JEWEL_CITY_ROYAL_THEME } from "./storage";

/**
 * Splits a multi-verse scripture range into clean readable slides,
 * ensuring every slide stays legible from the back row of the sanctuary.
 */
export function buildScriptureSlides(
  ref: ScriptureRef,
  theme: ThemeConfig
): RenderedSlide[] {
  const verses = bibleStore.getVerseRange(ref);
  if (verses.length === 0) {
    return [
      {
        id: `scr-empty-${ref.book}-${ref.chapter}-${ref.verseStart}`,
        kind: "scripture",
        label: `${formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd)} (${ref.translation})`,
        heading: formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd),
        body: "Verse text not available in current translation.",
        footer: `${formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd)} • ${ref.translation}`,
        theme,
        scriptureRef: ref,
      },
    ];
  }

  // Group short consecutive verses up to ~260 chars per slide, or 1 verse per slide when long
  const slides: RenderedSlide[] = [];
  let bucket: { verse: number; text: string }[] = [];
  let bucketChars = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    const firstV = bucket[0].verse;
    const lastV = bucket[bucket.length - 1].verse;
    const refLabel = formatReferenceLabel(ref.book, ref.chapter, firstV, lastV);
    const body =
      bucket.length === 1
        ? bucket[0].text
        : bucket.map((v) => `${v.verse} ${v.text}`).join("  ");

    slides.push({
      id: `scr-${ref.translation}-${ref.book}-${ref.chapter}-${firstV}-${lastV}`,
      kind: "scripture",
      label: `${refLabel} (${ref.translation})`,
      heading: refLabel,
      body,
      footer: `${refLabel} (${ref.translation})`,
      theme,
      scriptureRef: {
        ...ref,
        verseStart: firstV,
        verseEnd: lastV,
      },
    });
    bucket = [];
    bucketChars = 0;
  };

  for (const v of verses) {
    if (bucket.length > 0 && bucketChars + v.text.length > 260) {
      flush();
    }
    bucket.push(v);
    bucketChars += v.text.length;
    if (v.text.length > 210) {
      flush();
    }
  }
  flush();

  return slides;
}

export function buildSongSlides(song: Song, theme: ThemeConfig): RenderedSlide[] {
  return song.sections.map((section, idx) => ({
    id: `${song.id}-${section.id}-${idx}`,
    kind: "song",
    label: section.label || `Slide ${idx + 1}`,
    heading: undefined,
    body: section.lines,
    footer: idx === 0 ? `${song.title}${song.author ? ` — ${song.author}` : ""}` : song.title,
    theme,
  }));
}

export function renderScheduleItemSlides(
  item: ScheduleItem,
  songs: Song[],
  media: MediaAsset[],
  themes: ThemeConfig[],
  defaultTheme: ThemeConfig = JEWEL_CITY_ROYAL_THEME
): RenderedSlide[] {
  const resolveTheme = (themeId?: string) =>
    themes.find((t) => t.id === themeId) ?? defaultTheme;

  if (item.kind === "song" && item.songId) {
    const song = songs.find((s) => s.id === item.songId);
    if (!song) return [];
    const theme = resolveTheme(item.themeId ?? song.themeId);
    return buildSongSlides(song, theme);
  }

  if (item.kind === "scripture" && item.scriptureRef) {
    const theme = resolveTheme(item.themeId);
    return buildScriptureSlides(item.scriptureRef, theme);
  }

  if (item.kind === "media" && item.mediaId) {
    const asset = media.find((m) => m.id === item.mediaId);
    const theme = resolveTheme(item.themeId);
    return [
      {
        id: `media-${item.id}`,
        kind: "media",
        label: asset?.name ?? item.title,
        body: "",
        mediaSrc: asset?.src,
        mediaKind: asset?.kind ?? "image",
        theme,
      },
    ];
  }

  const theme = resolveTheme(item.themeId);
  return (item.customSlides ?? []).map((s, idx) => ({
    id: s.id || `${item.id}-slide-${idx}`,
    kind: item.kind,
    label: s.heading || `${item.title} (${idx + 1})`,
    heading: s.heading,
    body: s.body,
    footer: s.footer,
    theme,
  }));
}
