import {
  MediaAsset,
  RenderedSlide,
  ScheduleItem,
  ScriptureRef,
  SlideKind,
  SlideStyleOverride,
  Song,
  ThemeAssignments,
  ThemeConfig,
  ThemeStyleRule,
} from "../types/domain";
import { bibleStore } from "./bibleStore";
import { formatReferenceLabel } from "./bibleParser";
import { JEWEL_CITY_ROYAL_THEME } from "./storage";
import { joinLibraryPath, resolveMediaAssetUrl, resolveMediaThumbUrl } from "./mediaLibrary";
import { toAssetUrl } from "./tauriBridge";
import {
  autoFitAndSplitSlideText,
  DEFAULT_OUTPUT_RESOLUTION,
  OutputResolution,
} from "./slideAutoFit";

function mergeStyleRule(
  base: ThemeStyleRule,
  override?: SlideStyleOverride
): ThemeStyleRule {
  if (!override) return base;
  return {
    ...base,
    fontFamily: override.fontFamily ?? base.fontFamily,
    fontSizePx: override.fontSizePx ?? base.fontSizePx,
    textColor: override.textColor ?? base.textColor,
    accentColor: override.accentColor ?? base.accentColor,
    align: override.align ?? base.align,
    verticalAlign: override.verticalAlign ?? base.verticalAlign,
    // B53: per-item slide margins (undefined falls back to the base rule's margins)
    marginTopPct: override.marginTopPct ?? base.marginTopPct,
    marginBottomPct: override.marginBottomPct ?? base.marginBottomPct,
    marginLeftPct: override.marginLeftPct ?? base.marginLeftPct,
    marginRightPct: override.marginRightPct ?? base.marginRightPct,
  };
}

/**
 * Merges EasyWorship per-item and per-section visual overrides (font, size, colour, alignment,
 * background) cleanly onto a cloned ThemeConfig without mutating the shared theme preset.
 */
export function applyStyleOverridesToTheme(
  baseTheme: ThemeConfig,
  kind: SlideKind,
  itemOverride?: SlideStyleOverride,
  sectionOverride?: SlideStyleOverride
): ThemeConfig {
  if (!itemOverride && !sectionOverride) return baseTheme;

  const combined: SlideStyleOverride = {
    ...(itemOverride ?? {}),
    ...(sectionOverride ?? {}),
  };

  let nextBg = baseTheme.background;
  if (combined.backgroundKind && combined.backgroundKind !== "inherit") {
    nextBg = {
      ...baseTheme.background,
      kind: combined.backgroundKind,
      colorStart: combined.backgroundColorStart ?? baseTheme.background.colorStart,
      colorEnd: combined.backgroundColorEnd ?? baseTheme.background.colorEnd,
      angleDeg: combined.backgroundAngleDeg ?? baseTheme.background.angleDeg,
      mediaSrc: combined.backgroundMediaSrc ?? baseTheme.background.mediaSrc,
    };
  }

  const ruleKey: "song" | "scripture" | "announcement" | "slide" =
    kind === "song"
      ? "song"
      : kind === "scripture"
      ? "scripture"
      : kind === "announcement"
      ? "announcement"
      : "slide";

  return {
    ...baseTheme,
    background: nextBg,
    [ruleKey]: mergeStyleRule(baseTheme[ruleKey], combined),
  };
}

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
    autoFit?: boolean;
    resolution?: OutputResolution;
  }
): RenderedSlide[] {
  const useAutoFit = overrides?.autoFit !== false;
  const resolution = overrides?.resolution ?? DEFAULT_OUTPUT_RESOLUTION;

  const emitFittedScriptureSlides = (
    baseId: string,
    label: string,
    heading: string,
    body: string,
    footer: string,
    slideRef: ScriptureRef
  ): RenderedSlide[] => {
    if (!useAutoFit) {
      return [
        {
          id: baseId,
          kind: "scripture",
          label,
          heading,
          body,
          footer,
          theme,
          scriptureRef: slideRef,
          textColorOverride: overrides?.textColorOverride,
          accentColorOverride: overrides?.accentColorOverride,
          autoFitApplied: false,
        },
      ];
    }

    const chunks = autoFitAndSplitSlideText({
      text: body,
      kind: "scripture",
      theme,
      hasHeading: Boolean(heading),
      hasFooter: Boolean(footer),
      resolution,
    });

    return chunks.map((chunk, partIdx) => {
      const partSuffix = chunks.length > 1 ? ` (${partIdx + 1}/${chunks.length})` : "";
      return {
        id: chunks.length > 1 ? `${baseId}-p${partIdx + 1}` : baseId,
        kind: "scripture",
        label: `${label}${partSuffix}`,
        heading,
        body: chunk.body,
        arrangedBody: chunk.arrangedBody,
        fittedFontSizePx: chunk.referenceFontSizePx,
        autoFitApplied: true,
        footer: `${footer}${partSuffix}`,
        theme,
        scriptureRef: slideRef,
        textColorOverride: overrides?.textColorOverride,
        accentColorOverride: overrides?.accentColorOverride,
      };
    });
  };

  // Non-destructive custom wording override placed directly on a schedule item (PRD v1.3)
  if (overrides?.customScriptureText && overrides.customScriptureText.trim()) {
    const refLabel = formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd);
    const blocks = overrides.customScriptureText
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);
    return blocks.flatMap((body, idx) =>
      emitFittedScriptureSlides(
        `scr-custom-${ref.translation}-${ref.book}-${ref.chapter}-${ref.verseStart}-${idx}`,
        `${refLabel} (${ref.translation}) • Edited`,
        refLabel,
        body,
        `${refLabel} (${ref.translation})`,
        ref
      )
    );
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

    slides.push(
      ...emitFittedScriptureSlides(
        `scr-${ref.translation}-${ref.book}-${ref.chapter}-${firstV}-${lastV}`,
        `${refLabel} (${ref.translation})`,
        refLabel,
        body,
        `${refLabel} (${ref.translation})`,
        {
          ...ref,
          verseStart: firstV,
          verseEnd: lastV,
        }
      )
    );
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
  overrides?: {
    textColorOverride?: string;
    accentColorOverride?: string;
    itemStyleOverride?: SlideStyleOverride;
    autoFit?: boolean;
    resolution?: OutputResolution;
  }
): RenderedSlide[] {
  const resolution = overrides?.resolution ?? DEFAULT_OUTPUT_RESOLUTION;
  const itemManualFont = Boolean(overrides?.itemStyleOverride?.fontSizePx);

  const songAudio =
    song.audio && song.audio.length > 0
      ? {
          srcs: song.audio.map((t) => t.src),
          balance: typeof song.audioBalance === "number" ? Math.max(-1, Math.min(1, song.audioBalance)) : 0,
        }
      : undefined;

  return song.sections.flatMap((section, idx): RenderedSlide[] => {
    const resolvedTheme = applyStyleOverridesToTheme(
      theme,
      "song",
      overrides?.itemStyleOverride,
      section.styleOverride
    );
    const footer =
      idx === 0 ? `${song.title}${song.author ? ` — ${song.author}` : ""}` : song.title;
    const label = section.label || `Slide ${idx + 1}`;
    const textColorOverride =
      section.styleOverride?.textColor ??
      overrides?.itemStyleOverride?.textColor ??
      overrides?.textColorOverride;
    const accentColorOverride =
      section.styleOverride?.accentColor ??
      overrides?.itemStyleOverride?.accentColor ??
      overrides?.accentColorOverride;

    const sectionManualFont = Boolean(section.styleOverride?.fontSizePx);
    const useAutoFit = overrides?.autoFit !== false && !itemManualFont && !sectionManualFont;

    if (!useAutoFit) {
      return [
        {
          id: `${song.id}-${section.id}-${idx}`,
          kind: "song",
          label,
          heading: undefined,
          body: section.lines,
          footer,
          songAudio,
          autoAdvanceSec: section.autoAdvanceSec,
          theme: resolvedTheme,
          textColorOverride,
          accentColorOverride,
          autoFitApplied: false,
        },
      ];
    }

    const chunks = autoFitAndSplitSlideText({
      text: section.lines,
      kind: "song",
      theme: resolvedTheme,
      hasHeading: false,
      hasFooter: Boolean(footer),
      resolution,
    });

    return chunks.map((chunk, partIdx) => {
      const partSuffix = chunks.length > 1 ? ` (${partIdx + 1}/${chunks.length})` : "";
      return {
        id:
          chunks.length > 1
            ? `${song.id}-${section.id}-${idx}-p${partIdx + 1}`
            : `${song.id}-${section.id}-${idx}`,
        kind: "song",
        label: `${label}${partSuffix}`,
        heading: undefined,
        body: chunk.body,
        arrangedBody: chunk.arrangedBody,
        fittedFontSizePx: chunk.referenceFontSizePx,
        autoFitApplied: true,
        footer,
        songAudio,
        autoAdvanceSec: section.autoAdvanceSec,
        theme: resolvedTheme,
        textColorOverride,
        accentColorOverride,
      };
    });
  });
}

export function renderScheduleItemSlides(
  item: ScheduleItem,
  songs: Song[],
  media: MediaAsset[],
  themes: ThemeConfig[],
  defaultThemeOrAssignments: ThemeConfig | ThemeAssignments = JEWEL_CITY_ROYAL_THEME,
  libraryPath: string | null = null,
  resolution: OutputResolution = DEFAULT_OUTPUT_RESOLUTION
): RenderedSlide[] {
  const isAssignments = !("background" in defaultThemeOrAssignments);
  // Item 17: Auto-fit defaults ON unless explicitly turned OFF or a manual fontSizePx override is set
  const itemAutoFitEnabled = item.autoFit !== false && !item.styleOverride?.fontSizePx;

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

  if (item.kind === "song") {
    const masterSong = item.songId ? songs.find((s) => s.id === item.songId) : undefined;
    const effectiveSections = item.customSongSections ?? masterSong?.sections ?? [];
    if (effectiveSections.length === 0) return [];
    const effectiveSong: Song = masterSong
      ? { ...masterSong, title: item.title || masterSong.title, sections: effectiveSections }
      : {
          id: item.id,
          title: item.title,
          author: item.subtitle ?? "",
          copyright: "",
          tags: [],
          sections: effectiveSections,
          updatedAt: "",
        };
    // B53b fix-list item 6: a song follows the SONGS theme assignment unless THIS
    // schedule item explicitly picked a theme in the editor. The master's stored
    // themeId no longer pins the projection, so theme-editor margin changes reach
    // every projected song.
    const theme = pickTheme("song", item.themeId);
    return buildSongSlides(effectiveSong, theme, {
      textColorOverride: item.textColorOverride,
      accentColorOverride: item.accentColorOverride,
      itemStyleOverride: item.styleOverride,
      autoFit: itemAutoFitEnabled,
      resolution,
    });
  }

  if (item.kind === "scripture" && item.scriptureRef) {
    const baseTheme = pickTheme("scripture", item.themeId);
    const theme = applyStyleOverridesToTheme(baseTheme, "scripture", item.styleOverride);
    return buildScriptureSlides(item.scriptureRef, theme, {
      customScriptureText: item.customScriptureText,
      textColorOverride: item.styleOverride?.textColor ?? item.textColorOverride,
      accentColorOverride: item.styleOverride?.accentColor ?? item.accentColorOverride,
      autoFit: itemAutoFitEnabled,
      resolution,
    });
  }

  // B23: WEB tab items — a saved YouTube/web link projected as an embedded feed slide.
  if (item.kind === "media" && item.webUrl && !item.mediaId) {
    const baseTheme = pickTheme("media", item.themeId);
    const theme = applyStyleOverridesToTheme(baseTheme, "media", item.styleOverride);
    return [
      {
        id: `web-${item.id}`,
        kind: "media",
        label: item.title,
        body: "",
        mediaSrc: item.webUrl,
        mediaKind: "feed",
        theme,
      },
    ];
  }

  if (item.kind === "media" && item.mediaId) {
    const asset = media.find((m) => m.id === item.mediaId);
    const baseTheme = pickTheme("media", item.themeId);
    const theme = applyStyleOverridesToTheme(baseTheme, "media", item.styleOverride);
    return [
      {
        id: `media-${item.id}`,
        kind: "media",
        label: asset?.name ?? item.title,
        body: "",
        mediaSrc: asset ? resolveMediaAssetUrl(asset, libraryPath) : undefined,
        mediaKind: asset?.kind ?? "image",
        mediaLayout: asset?.layout,
        mediaPosterSrc: asset ? resolveMediaThumbUrl(asset, libraryPath) ?? undefined : undefined,
        theme,
        isPresentationSlide: asset?.kind === "document",
      },
    ];
  }

  const baseTheme = pickTheme(item.kind, item.themeId);
  return (item.customSlides ?? []).flatMap((s, idx): RenderedSlide[] => {
    const slideTheme = applyStyleOverridesToTheme(
      baseTheme,
      item.kind,
      item.styleOverride,
      s.styleOverride
    );
    const resolvedSlideMedia = s.mediaRelativePath && libraryPath
      ? toAssetUrl(joinLibraryPath(libraryPath, s.mediaRelativePath))
      : s.mediaSrc;
    // B37: PowerPoint-style object media (image/video beside the text), resolved like the background
    const resolvedObjectMedia = s.objectMediaRelativePath && libraryPath
      ? toAssetUrl(joinLibraryPath(libraryPath, s.objectMediaRelativePath))
      : s.objectMediaSrc;
    const isMediaSlide = Boolean(resolvedSlideMedia);
    const textColorOverride =
      s.styleOverride?.textColor ?? item.styleOverride?.textColor ?? item.textColorOverride;
    const accentColorOverride =
      s.styleOverride?.accentColor ?? item.styleOverride?.accentColor ?? item.accentColorOverride;

    if (isMediaSlide) {
      return [
        {
          id: s.id || `${item.id}-slide-${idx}`,
          kind: "media" as const,
          label: s.heading || `${item.title} (${idx + 1})`,
          heading: s.heading,
          body: s.body,
          footer: s.footer,
          mediaSrc: resolvedSlideMedia,
          mediaKind: s.mediaKind ?? "image",
          theme: slideTheme,
          textColorOverride,
          accentColorOverride,
          isPresentationSlide: true,
          objectMediaSrc: resolvedObjectMedia,
          objectMediaKind: s.objectMediaKind,
          objectMediaSide: s.objectMediaSide,
        },
      ];
    }

    const slideAutoFit = itemAutoFitEnabled && !s.styleOverride?.fontSizePx;
    if (!slideAutoFit || !s.body.trim()) {
      return [
        {
          id: s.id || `${item.id}-slide-${idx}`,
          kind: item.kind,
          label: s.heading || `${item.title} (${idx + 1})`,
          heading: s.heading,
          body: s.body,
          footer: s.footer,
          theme: slideTheme,
          textColorOverride,
          accentColorOverride,
          autoFitApplied: false,
          objectMediaSrc: resolvedObjectMedia,
          objectMediaKind: s.objectMediaKind,
          objectMediaSide: s.objectMediaSide,
        },
      ];
    }

    const chunks = autoFitAndSplitSlideText({
      text: s.body,
      kind: item.kind,
      theme: slideTheme,
      hasHeading: Boolean(s.heading),
      hasFooter: Boolean(s.footer),
      resolution,
    });

    return chunks.map((chunk, partIdx) => {
      const partSuffix = chunks.length > 1 ? ` (${partIdx + 1}/${chunks.length})` : "";
      const baseId = s.id || `${item.id}-slide-${idx}`;
      return {
        id: chunks.length > 1 ? `${baseId}-p${partIdx + 1}` : baseId,
        kind: item.kind,
        label: `${s.heading || `${item.title} (${idx + 1})`}${partSuffix}`,
        heading: s.heading,
        body: chunk.body,
        arrangedBody: chunk.arrangedBody,
        fittedFontSizePx: chunk.referenceFontSizePx,
        autoFitApplied: true,
        objectMediaSrc: resolvedObjectMedia,
        objectMediaKind: s.objectMediaKind,
        objectMediaSide: s.objectMediaSide,
        footer: s.footer,
        theme: slideTheme,
        textColorOverride,
        accentColorOverride,
      };
    });
  });
}
