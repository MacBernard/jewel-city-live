import {
  MediaAsset,
  RenderedSlide,
  ScheduleItem,
  ScriptureRef,
  SlideKind,
  Song,
  ThemeAssignments,
  ThemeConfig,
} from "../types/domain";
import { bibleStore } from "./bibleStore";
import { formatReferenceLabel } from "./bibleParser";
import { JEWEL_CITY_ROYAL_THEME } from "./storage";
import { resolveMediaAssetUrl, resolveMediaThumbUrl } from "./mediaLibrary";

export const DEFAULT_THEME_ASSIGNMENTS: ThemeAssignments = {
  song: JEWEL_CITY_ROYAL_THEME.id,
  scripture: JEWEL_CITY_ROYAL_THEME.id,
  slide: JEWEL_CITY_ROYAL_THEME.id,
  announcement: JEWEL_CITY_ROYAL_THEME.id,
};

const THEME_ASSIGNMENTS_KEY = "jcl_v1_theme_assignments";

export function loadThemeAssignments(): ThemeAssignments {
  try {
    const raw = localStorage.getItem(THEME_ASSIGNMENTS_KEY);
    if (!raw) return { ...DEFAULT_THEME_ASSIGNMENTS };
    return { ...DEFAULT_THEME_ASSIGNMENTS, ...(JSON.parse(raw) as Partial<ThemeAssignments>) };
  } catch {
    return { ...DEFAULT_THEME_ASSIGNMENTS };
  }
}

export function saveThemeAssignments(assignments: ThemeAssignments): void {
  try {
    localStorage.setItem(THEME_ASSIGNMENTS_KEY, JSON.stringify(assignments));
  } catch {
    // ignore
  }
}

export function resolveThemeForKind(
  kind: SlideKind,
  themes: ThemeConfig[],
  assignments: ThemeAssignments,
  itemThemeId?: string,
  fallback: ThemeConfig = JEWEL_CITY_ROYAL_THEME
): ThemeConfig {
  if (itemThemeId) {
    const direct = themes.find((t) => t.id === itemThemeId);
    if (direct) return direct;
  }
  const assignedId =
    kind === "song"
      ? assignments.song
      : kind === "scripture"
      ? assignments.scripture
      : kind === "announcement"
      ? assignments.announcement
      : assignments.slide;
  return themes.find((t) => t.id === assignedId) ?? themes[0] ?? fallback;
}

/**
 * Splits a multi-verse scripture range (or a non-destructive schedule-item custom wording override)
 * into clean readable slides, preserving per-item text colour overrides without touching master Bible text.
 */
export function buildScriptureSlides(
  ref: ScriptureRef,
  theme: ThemeConfig,
  overrides?: {
    customScriptureText?: string;
    textColorOverride?: string;
    accentColorOverride?: string;
  }
): RenderedSlide[] {
  // Non-destructive custom wording override placed directly on a schedule item (PRD v1.3)
  if (overrides?.customScriptureText && overrides.customScriptureText.trim()) {
    const refLabel = formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd);
    const blocks = overrides.customScriptureText
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);
    return blocks.map((body, idx) => ({
      id: `scr-custom-${ref.translation}-${ref.book}-${ref.chapter}-${ref.verseStart}-${idx}`,
      kind: "scripture",
      label: `${refLabel} (${ref.translation}) • Edited`,
      heading: refLabel,
      body,
      footer: `${refLabel} (${ref.translation})`,
      theme,
      scriptureRef: ref,
      textColorOverride: overrides.textColorOverride,
      accentColorOverride: overrides.accentColorOverride,
    }));
  }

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
        textColorOverride: overrides?.textColorOverride,
        accentColorOverride: overrides?.accentColorOverride,
      },
    ];
  }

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
      textColorOverride: overrides?.textColorOverride,
      accentColorOverride: overrides?.accentColorOverride,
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

export function buildSongSlides(
  song: Song,
  theme: ThemeConfig,
  overrides?: { textColorOverride?: string; accentColorOverride?: string }
): RenderedSlide[] {
  return song.sections.map((section, idx) => ({
    id: `${song.id}-${section.id}-${idx}`,
    kind: "song",
    label: section.label || `Slide ${idx + 1}`,
    heading: undefined,
    body: section.lines,
    footer: idx === 0 ? `${song.title}${song.author ? ` — ${song.author}` : ""}` : song.title,
    theme,
    textColorOverride: overrides?.textColorOverride,
    accentColorOverride: overrides?.accentColorOverride,
  }));
}

export function renderScheduleItemSlides(
  item: ScheduleItem,
  songs: Song[],
  media: MediaAsset[],
  themes: ThemeConfig[],
  defaultThemeOrAssignments: ThemeConfig | ThemeAssignments = JEWEL_CITY_ROYAL_THEME,
  libraryPath: string | null = null
): RenderedSlide[] {
  const isAssignments =
    "song" in defaultThemeOrAssignments &&
    typeof defaultThemeOrAssignments.song === "string";

  const pickTheme = (kind: SlideKind, itemThemeId?: string) => {
    if (isAssignments) {
      return resolveThemeForKind(
        kind,
        themes,
        defaultThemeOrAssignments as ThemeAssignments,
        itemThemeId
      );
    }
    return themes.find((t) => t.id === itemThemeId) ?? (defaultThemeOrAssignments as ThemeConfig);
  };

  if (item.kind === "song" && item.songId) {
    const song = songs.find((s) => s.id === item.songId);
    if (!song) return [];
    const theme = pickTheme("song", item.themeId ?? song.themeId);
    return buildSongSlides(song, theme, {
      textColorOverride: item.textColorOverride,
      accentColorOverride: item.accentColorOverride,
    });
  }

  if (item.kind === "scripture" && item.scriptureRef) {
    const theme = pickTheme("scripture", item.themeId);
    return buildScriptureSlides(item.scriptureRef, theme, {
      customScriptureText: item.customScriptureText,
      textColorOverride: item.textColorOverride,
      accentColorOverride: item.accentColorOverride,
    });
  }

  if (item.kind === "media" && item.mediaId) {
    const asset = media.find((m) => m.id === item.mediaId);
    const theme = pickTheme("media", item.themeId);
    return [
      {
        id: `media-${item.id}`,
        kind: "media",
        label: asset?.name ?? item.title,
        body: "",
        mediaSrc: asset ? resolveMediaAssetUrl(asset, libraryPath) : undefined,
        mediaKind: asset?.kind ?? "image",
        mediaPosterSrc: asset ? resolveMediaThumbUrl(asset, libraryPath) ?? undefined : undefined,
        theme,
      },
    ];
  }

  const theme = pickTheme(item.kind, item.themeId);
  return (item.customSlides ?? []).map((s, idx) => ({
    id: s.id || `${item.id}-slide-${idx}`,
    kind: item.kind,
    label: s.heading || `${item.title} (${idx + 1})`,
    heading: s.heading,
    body: s.body,
    footer: s.footer,
    theme,
    textColorOverride: item.textColorOverride,
    accentColorOverride: item.accentColorOverride,
  }));
}
