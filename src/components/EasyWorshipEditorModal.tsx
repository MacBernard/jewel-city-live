import React, { useEffect, useMemo, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarPlus,
  Copy,
  FileImage,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Music,
  Palette,
  Plus,
  Presentation,
  Radio,
  RotateCcw,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";
import {
  MediaAsset,
  Schedule,
  ScheduleItem,
  ServiceType,
  SlideStyleOverride,
  Song,
  SongSection,
  ThemeAssignments,
  ThemeConfig,
} from "../types/domain";
import { CANONICAL_BOOKS, formatReferenceLabel } from "../lib/bibleParser";
import { detectSongSections } from "../lib/songSections";
import { bibleStore } from "../lib/bibleStore";
import { renderScheduleItemSlides, resolveThemeForKind } from "../lib/slideRenderer";
import { stripRichMarkup } from "../lib/richText";
import { loadApiBibleKey } from "../lib/apiBibleClient";
import {
  ensureTranslationInstalled,
  getBibleSelectOptions,
  getStatusFor,
} from "../lib/bibleActivation";
import { RichTextEditor } from "./RichTextEditor";
import {
  classifyMediaKind,
  resolveMediaAssetUrl,
  resolveMediaThumbUrl,
} from "../lib/mediaLibrary";
import {
  isTauriRuntime,
  tauriMediaImportFiles,
  tauriMediaPickFiles,
} from "../lib/tauriBridge";
import { SlideCanvas } from "./SlideCanvas";

export type EasyWorshipEditorMode =
  | "song"
  | "scripture"
  | "slide"
  | "media"
  | "presentation"
  | "schedule";

export interface EasyWorshipEditorModalProps {
  open: boolean;
  mode: EasyWorshipEditorMode;
  editingItem?: ScheduleItem | null;
  songs: Song[];
  media: MediaAsset[];
  themes: ThemeConfig[];
  themeAssignments: ThemeAssignments;
  libraryPath: string | null;
  defaultTranslation: string;
  activeSchedule: Schedule | null;
  onClose: () => void;
  onSaveScheduleItem: (item: ScheduleItem, isEditingExisting: boolean, libraryOnly?: boolean, syncToLibrary?: boolean) => void;
  onSaveSongToLibrary: (song: Song) => void;
  /** B37: where this edit lands. "schedule" = this schedule copy only (library master untouched); "library" = the Presentation Library master. */
  editScope?: "schedule" | "library";
  onAddMediaAssets: (assets: MediaAsset[]) => void;
  onCreateSchedule: (schedule: Schedule) => void;
}

interface EditableCustomSlide {
  id: string;
  heading: string;
  body: string;
  footer: string;
  styleOverride?: SlideStyleOverride;
  mediaSrc?: string;
  mediaRelativePath?: string;
  mediaKind?: MediaAsset["kind"];
  /** B37 PowerPoint-style object media: image/video placed beside the text (not full-bleed). */
  objectMediaSrc?: string;
  objectMediaRelativePath?: string;
  objectMediaKind?: MediaAsset["kind"];
  objectMediaSide?: "left" | "right";
}

const FONT_OPTIONS = [
  { label: "Inherit Theme Font", value: "" },
  { label: "Georgia (Classic Serif)", value: "Georgia, 'Times New Roman', serif" },
  { label: "Inter / Clean Sans", value: "'Inter', 'Segoe UI', system-ui, sans-serif" },
  { label: "Trebuchet MS (Worship Sans)", value: "'Trebuchet MS', 'Segoe UI', sans-serif" },
  { label: "Garamond / Editorial Serif", value: "Garamond, Georgia, serif" },
  { label: "Impact / Bold Display", value: "Impact, 'Arial Black', sans-serif" },
  { label: "Consolas / Monospace", value: "Consolas, 'Courier New', monospace" },
];

const COLOR_SWATCHES = [
  { label: "Cream", value: "#FBF7F0" },
  { label: "Pure White", value: "#FFFFFF" },
  { label: "Royal Gold", value: "#D4AF37" },
  { label: "Warm Gold", value: "#F0D78C" },
  { label: "Sky Blue", value: "#7DD3FC" },
  { label: "Mint Green", value: "#86EFAC" },
  { label: "Soft Rose", value: "#FCA5A5" },
  { label: "Charcoal", value: "#171717" },
];

const SONG_SECTION_PRESETS = [
  "Verse 1",
  "Verse 2",
  "Verse 3",
  "Verse 4",
  "Pre-Chorus",
  "Chorus",
  "Bridge",
  "Tag",
  "Outro",
  "Ending",
];

const SERVICE_TYPES: ServiceType[] = [
  "Sunday 8:30 AM",
  "Monday School of the Spirit",
  "Wednesday Revelation Hour",
  "Friday Prayer Meeting",
  "Special Service",
];

function cleanStyleOverride(ov?: SlideStyleOverride): SlideStyleOverride | undefined {
  if (!ov) return undefined;
  const cleaned: SlideStyleOverride = {};
  if (ov.fontFamily) cleaned.fontFamily = ov.fontFamily;
  if (typeof ov.fontSizePx === "number" && Number.isFinite(ov.fontSizePx) && ov.fontSizePx > 0) {
    cleaned.fontSizePx = ov.fontSizePx;
  }
  if (ov.textColor) cleaned.textColor = ov.textColor;
  if (ov.accentColor) cleaned.accentColor = ov.accentColor;
  if (ov.align) cleaned.align = ov.align;
  if (ov.verticalAlign) cleaned.verticalAlign = ov.verticalAlign;
  // B53: per-item slide margins (0-40% of the slide box)
  if (typeof ov.marginTopPct === "number" && Number.isFinite(ov.marginTopPct))
    cleaned.marginTopPct = Math.max(0, Math.min(40, ov.marginTopPct));
  if (typeof ov.marginBottomPct === "number" && Number.isFinite(ov.marginBottomPct))
    cleaned.marginBottomPct = Math.max(0, Math.min(40, ov.marginBottomPct));
  if (typeof ov.marginLeftPct === "number" && Number.isFinite(ov.marginLeftPct))
    cleaned.marginLeftPct = Math.max(0, Math.min(40, ov.marginLeftPct));
  if (typeof ov.marginRightPct === "number" && Number.isFinite(ov.marginRightPct))
    cleaned.marginRightPct = Math.max(0, Math.min(40, ov.marginRightPct));
  if (ov.backgroundKind && ov.backgroundKind !== "inherit") {
    cleaned.backgroundKind = ov.backgroundKind;
    if (ov.backgroundColorStart) cleaned.backgroundColorStart = ov.backgroundColorStart;
    if (ov.backgroundColorEnd) cleaned.backgroundColorEnd = ov.backgroundColorEnd;
    if (typeof ov.backgroundAngleDeg === "number") cleaned.backgroundAngleDeg = ov.backgroundAngleDeg;
    if (ov.backgroundMediaSrc) cleaned.backgroundMediaSrc = ov.backgroundMediaSrc;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export const EasyWorshipEditorModal: React.FC<EasyWorshipEditorModalProps> = ({
  open,
  mode,
  editingItem,
  songs,
  media,
  themes,
  themeAssignments,
  libraryPath,
  defaultTranslation,
  activeSchedule,
  onClose,
  onSaveScheduleItem,
  onSaveSongToLibrary,
  editScope,
  onAddMediaAssets,
  onCreateSchedule,
}) => {
  const isEditingExisting = Boolean(editingItem);
  const effectiveMode: EasyWorshipEditorMode = useMemo(() => {
    if (!editingItem) return mode;
    if (editingItem.kind === "song") return "song";
    if (editingItem.kind === "scripture") return "scripture";
    if (editingItem.kind === "media") return "media";
    if (
      editingItem.kind === "slide" &&
      (editingItem.subtitle?.toLowerCase().includes("presentation") ||
        (editingItem.customSlides?.some((s) => Boolean(s.mediaSrc || s.mediaRelativePath)) ?? false))
    ) {
      return "presentation";
    }
    return "slide";
  }, [editingItem, mode]);

  // Common schedule item fields
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [themeId, setThemeId] = useState("");
  const [autoFit, setAutoFit] = useState(true);
  const [itemStyleOverride, setItemStyleOverride] = useState<SlideStyleOverride>({});
  const [styleScope, setStyleScope] = useState<"item" | "section">("item");
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);

  // Song editor state
  const [songAuthor, setSongAuthor] = useState("");
  const [songCopyright, setSongCopyright] = useState("");
  const [songSections, setSongSections] = useState<SongSection[]>([]);
  // B53c: paste full lyrics and let the editor auto-detect verse/chorus sections
  const [showPasteLyrics, setShowPasteLyrics] = useState(false);
  const [pasteLyricsText, setPasteLyricsText] = useState("");
  // B53c item 5: the section/slide created by Shift+Enter grabs focus on mount
  const [focusSectionId, setFocusSectionId] = useState<string | null>(null);
  const [focusSlideId, setFocusSlideId] = useState<string | null>(null);
  const [saveSongToLibraryFlag, setSaveSongToLibraryFlag] = useState(true);
  // B52: presentation library sync for schedule edits (default local, like the song checkbox)
  const [saveDeckToLibraryFlag, setSaveDeckToLibraryFlag] = useState(false);
  // Roadmap P1: song audio & split tracks
  const [songAudioIds, setSongAudioIds] = useState<string[]>([]);
  const [songAudioBalance, setSongAudioBalance] = useState(0);

  // Scripture editor state
  const [book, setBook] = useState("John");
  const [chapter, setChapter] = useState(3);
  const [verseStart, setVerseStart] = useState(16);
  const [verseEnd, setVerseEnd] = useState(16);
  const [translation, setTranslation] = useState(defaultTranslation || "KJV");
  const [customScriptureText, setCustomScriptureText] = useState("");
  const [useCustomScriptureText, setUseCustomScriptureText] = useState(false);
  const [bibleDlMsg, setBibleDlMsg] = useState<string | null>(null);
  const [, setBibleTick] = useState(0);

  // Slide & Presentation editor state
  const [customSlides, setCustomSlides] = useState<EditableCustomSlide[]>([]);
  const [bgPathOpen, setBgPathOpen] = useState(false);
  const [objPathOpen, setObjPathOpen] = useState(false);

  // Media editor state
  const [mediaTab, setMediaTab] = useState<"library" | "import" | "feed">("library");
  const [selectedMediaId, setSelectedMediaId] = useState<string>("");
  const [mediaSearch, setMediaSearch] = useState("");
  // B37: when true, clicking a library asset assigns it as the active slide's object media (beside text)
  // B38: set when the operator tries to leave the editor (backdrop/X) with unsaved content; shows Save/Discard instead of losing work
  const [confirmClose, setConfirmClose] = useState(false);
  const [feedName, setFeedName] = useState("");
  const [feedUrl, setFeedUrl] = useState("");
  const [feedFolder, setFeedFolder] = useState("Live Feeds");
  const [importingBusy, setImportingBusy] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // New Schedule editor state
  const [scheduleName, setScheduleName] = useState("");
  const [scheduleServiceType, setScheduleServiceType] = useState<ServiceType>(SERVICE_TYPES[0]);
  const [scheduleStartMode, setScheduleStartMode] = useState<"blank" | "copy">("blank");
  const [scheduleIsTemplate, setScheduleIsTemplate] = useState(false);

  // Initialize form whenever modal opens or target item changes
  useEffect(() => {
    if (!open) return;
    setActiveSlideIdx(0);
    setStyleScope("item");
    setImportNotice(null);

    if (editingItem) {
      setTitle(editingItem.title);
      setSubtitle(editingItem.subtitle ?? "");
      setThemeId(editingItem.themeId ?? "");
      // B53: a song edit opened from the library falls back to the master Song's own
      // auto-fit and style override, so a saved Auto-fit OFF (or margins) survives reopening.
      const masterSongForLoad =
        editingItem.kind === "song" && editingItem.songId
          ? songs.find((s) => s.id === editingItem.songId)
          : undefined;
      const loadAutoFit = editingItem.autoFit ?? masterSongForLoad?.autoFit ?? true;
      const loadManualFontPx =
        editingItem.styleOverride?.fontSizePx ?? masterSongForLoad?.styleOverride?.fontSizePx;
      setAutoFit(loadAutoFit !== false && loadManualFontPx === undefined);
      const baseOverride: SlideStyleOverride =
        editingItem.styleOverride ?? masterSongForLoad?.styleOverride ?? {};
      setItemStyleOverride({
        ...baseOverride,
        textColor:
          editingItem.styleOverride?.textColor ??
          editingItem.textColorOverride ??
          baseOverride.textColor,
        accentColor:
          editingItem.styleOverride?.accentColor ??
          editingItem.accentColorOverride ??
          baseOverride.accentColor,
      });

      if (editingItem.kind === "song") {
        const master = songs.find((s) => s.id === editingItem.songId);
        setSongAuthor(master?.author ?? editingItem.subtitle ?? "");
        setSongCopyright(master?.copyright ?? "");
        const initialSections =
          editingItem.customSongSections && editingItem.customSongSections.length > 0
            ? editingItem.customSongSections.map((sec) => ({
                ...sec,
                styleOverride: sec.styleOverride ? { ...sec.styleOverride } : undefined,
              }))
            : master?.sections.map((sec) => ({
                ...sec,
                styleOverride: sec.styleOverride ? { ...sec.styleOverride } : undefined,
              })) ?? [
                { id: `sec-${crypto.randomUUID()}`, label: "Verse 1", lines: "" },
              ];
        setSongSections(initialSections);
        setSongAudioIds(master?.audio?.map((t) => t.src) ?? []);
        setSongAudioBalance(typeof master?.audioBalance === "number" ? master.audioBalance : 0);
        setSaveSongToLibraryFlag(editScope === "library"); // B52: a library edit updates the master by default; a schedule edit stays non-destructive
      } else if (editingItem.kind === "scripture" && editingItem.scriptureRef) {
        const r = editingItem.scriptureRef;
        setBook(r.book);
        setChapter(r.chapter);
        setVerseStart(r.verseStart);
        setVerseEnd(r.verseEnd);
        setTranslation(r.translation);
        if (editingItem.customScriptureText) {
          setCustomScriptureText(editingItem.customScriptureText);
          setUseCustomScriptureText(true);
        } else {
          const verses = bibleStore.getVerseRange(r);
          setCustomScriptureText(
            verses.length === 1
              ? verses[0].text
              : verses.map((v) => `${v.verse} ${v.text}`).join("  ")
          );
          setUseCustomScriptureText(false);
        }
      } else if (editingItem.kind === "media") {
        setSelectedMediaId(editingItem.mediaId ?? media[0]?.id ?? "");
        setMediaTab("library");
      } else {
        const slides =
          editingItem.customSlides && editingItem.customSlides.length > 0
            ? editingItem.customSlides.map((s) => ({
                id: s.id,
                heading: s.heading ?? "",
                body: s.body ?? "",
                footer: s.footer ?? "",
                styleOverride: s.styleOverride ? { ...s.styleOverride } : undefined,
                mediaSrc: s.mediaSrc,
                mediaRelativePath: s.mediaRelativePath,
                mediaKind: s.mediaKind,
                objectMediaSrc: s.objectMediaSrc,
                objectMediaRelativePath: s.objectMediaRelativePath,
                objectMediaKind: s.objectMediaKind,
                objectMediaSide: s.objectMediaSide,
              }))
            : [
                {
                  id: `s-${crypto.randomUUID()}`,
                  heading: editingItem.title,
                  body: "",
                  footer: "",
                },
              ];
        setCustomSlides(slides);
        setSaveDeckToLibraryFlag(false); // B52: schedule edits stay local unless the operator opts into a library sync
      }
      return;
    }

    // Fresh creation defaults by mode
    setThemeId("");
    setAutoFit(true);
    setItemStyleOverride({});
    setSubtitle("");

    if (mode === "song") {
      setTitle("");
      setSongAuthor("");
      setSongCopyright("");
      setSongSections([
        {
          id: `sec-${crypto.randomUUID()}`,
          label: "Verse 1",
          lines: "Enter verse lyrics here...\nLine two of verse",
        },
        {
          id: `sec-${crypto.randomUUID()}`,
          label: "Chorus",
          lines: "Enter chorus lyrics here...",
        },
      ]);
      setSaveSongToLibraryFlag(true);
    } else if (mode === "scripture") {
      const tr = defaultTranslation || "KJV";
      setBook("John");
      setChapter(3);
      setVerseStart(16);
      setVerseEnd(16);
      setTranslation(tr);
      const verses = bibleStore.getVerseRange({
        book: "John",
        chapter: 3,
        verseStart: 16,
        verseEnd: 16,
        translation: tr,
      });
      setCustomScriptureText(
        verses.length === 1
          ? verses[0].text
          : verses.map((v) => `${v.verse} ${v.text}`).join("  ")
      );
      setUseCustomScriptureText(false);
      setTitle(`John 3:16 (${tr})`);
    } else if (mode === "slide") {
      setTitle("Custom Slide");
      setCustomSlides([
        {
          id: `s-${crypto.randomUUID()}`,
          heading: "ANNOUNCEMENT",
          body: "Type your slide message here.\nHighlight words to apply Bold, Underline, Colour, or Size.",
          footer: "",
        },
      ]);
    } else if (mode === "presentation") {
      setTitle("Sunday Presentation");
      setSubtitle("Presentation Deck");
      setCustomSlides([
        {
          id: `s-${crypto.randomUUID()}`,
          heading: "WELCOME TO JEWEL CITY CHURCH",
          body: "Slide 1 — Add slides below or import images / PowerPoint (.pptx)",
          footer: "",
        },
      ]);
    } else if (mode === "media") {
      setTitle("");
      setSelectedMediaId(media[0]?.id ?? "");
      setMediaTab(media.length > 0 ? "library" : "import");
      setFeedName("");
      setFeedUrl("");
      setFeedFolder("Live Feeds");
    } else if (mode === "schedule") {
      const today = new Date().toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      setScheduleName(`Sunday Service — ${today}`);
      setScheduleServiceType(SERVICE_TYPES[0]);
      setScheduleStartMode("blank");
      setScheduleIsTemplate(false);
    }
    // Only re-initialize form when modal opens or editing target/mode changes — never when
    // `songs` or `media` updates (otherwise importing files inside the modal wipes unsaved slides).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, editingItem?.id, defaultTranslation]);

  // Reload scripture master text helper
  const reloadMasterVerseText = (
    b: string,
    c: number,
    vs: number,
    ve: number,
    tr: string
  ) => {
    const safeStart = Math.max(1, vs);
    const safeEnd = Math.max(safeStart, ve);
    const verses = bibleStore.getVerseRange({
      book: b,
      chapter: Math.max(1, c),
      verseStart: safeStart,
      verseEnd: safeEnd,
      translation: tr,
    });
    const combined =
      verses.length === 1
        ? verses[0].text
        : verses.map((v) => `${v.verse} ${v.text}`).join("  ");
    setCustomScriptureText(combined);
    setUseCustomScriptureText(false);
    setTitle(`${formatReferenceLabel(b, Math.max(1, c), safeStart, safeEnd)} (${tr})`);
  };

  // Build a live draft ScheduleItem so SlideCanvas renders an EXACT 1:1 WYSIWYG preview
  const draftScheduleItem: ScheduleItem | null = useMemo(() => {
    if (!open || effectiveMode === "schedule") return null;
    const cleanedItemStyle = cleanStyleOverride(itemStyleOverride);

    if (effectiveMode === "song") {
      return {
        id: editingItem?.id ?? "draft-song",
        kind: "song",
        title: title.trim() || "Untitled Song",
        subtitle: songAuthor.trim() || undefined,
        songId: editingItem?.songId,
        customSongSections: songSections.map((sec) => ({
          ...sec,
          styleOverride: cleanStyleOverride(sec.styleOverride),
        })),
        themeId: themeId || undefined,
        autoFit,
        styleOverride: cleanedItemStyle,
        textColorOverride: cleanedItemStyle?.textColor,
        accentColorOverride: cleanedItemStyle?.accentColor,
      };
    }

    if (effectiveMode === "scripture") {
      const safeStart = Math.max(1, verseStart);
      const safeEnd = Math.max(safeStart, verseEnd);
      return {
        id: editingItem?.id ?? "draft-scripture",
        kind: "scripture",
        title:
          title.trim() ||
          `${formatReferenceLabel(book, Math.max(1, chapter), safeStart, safeEnd)} (${translation})`,
        subtitle: subtitle.trim() || undefined,
        scriptureRef: {
          book,
          chapter: Math.max(1, chapter),
          verseStart: safeStart,
          verseEnd: safeEnd,
          translation,
        },
        customScriptureText: useCustomScriptureText ? customScriptureText : undefined,
        themeId: themeId || undefined,
        autoFit,
        styleOverride: cleanedItemStyle,
        textColorOverride: cleanedItemStyle?.textColor,
        accentColorOverride: cleanedItemStyle?.accentColor,
      };
    }

    if (effectiveMode === "media") {
      if (mediaTab === "feed" && feedUrl.trim()) {
        return {
          id: editingItem?.id ?? "draft-feed",
          kind: "slide",
          title: feedName.trim() || "Live Feed",
          customSlides: [
            {
              id: "draft-feed-slide",
              heading: feedName.trim() || "Live Feed",
              body: "",
              mediaSrc: feedUrl.trim(),
              mediaKind: "feed",
            },
          ],
          themeId: themeId || undefined,
        };
      }
      const chosen = media.find((m) => m.id === selectedMediaId);
      return {
        id: editingItem?.id ?? "draft-media",
        kind: "media",
        title: title.trim() || chosen?.name || "Media Item",
        subtitle: subtitle.trim() || chosen?.folder,
        mediaId: selectedMediaId || undefined,
        themeId: themeId || undefined,
      };
    }

    // slide or presentation
    return {
      id: editingItem?.id ?? "draft-slide",
      kind: editingItem?.kind === "announcement" ? "announcement" : "slide",
      title: title.trim() || stripRichMarkup(customSlides[0]?.heading ?? "") || (effectiveMode === "presentation" ? "Presentation" : "Custom Slide"),
      subtitle:
        subtitle.trim() || (effectiveMode === "presentation" ? "Presentation Deck" : undefined),
      themeId: themeId || undefined,
      autoFit,
      styleOverride: cleanedItemStyle,
      textColorOverride: cleanedItemStyle?.textColor,
      accentColorOverride: cleanedItemStyle?.accentColor,
      customSlides: customSlides.map((s) => ({
        id: s.id,
        heading: s.heading.trim() || undefined,
        body: s.body,
        footer: s.footer.trim() || undefined,
        styleOverride: cleanStyleOverride(s.styleOverride),
        mediaSrc: s.mediaSrc,
        mediaRelativePath: s.mediaRelativePath,
        mediaKind: s.mediaKind,
        objectMediaSrc: s.objectMediaSrc,
        objectMediaRelativePath: s.objectMediaRelativePath,
        objectMediaKind: s.objectMediaKind,
        objectMediaSide: s.objectMediaSide,
      })),
    };
  }, [
    open,
    effectiveMode,
    editingItem,
    title,
    subtitle,
    themeId,
    autoFit,
    itemStyleOverride,
    songAuthor,
    songSections,
    book,
    chapter,
    verseStart,
    verseEnd,
    translation,
    useCustomScriptureText,
    customScriptureText,
    mediaTab,
    feedName,
    feedUrl,
    media,
    selectedMediaId,
    customSlides,
  ]);

  const previewSlides = useMemo(() => {
    if (!draftScheduleItem) return [];
    return renderScheduleItemSlides(
      draftScheduleItem,
      songs,
      media,
      themes,
      themeAssignments,
      libraryPath
    );
  }, [draftScheduleItem, songs, media, themes, themeAssignments, libraryPath]);

  const safePreviewIdx = Math.max(0, Math.min(activeSlideIdx, Math.max(0, previewSlides.length - 1)));
  const currentPreviewSlide = previewSlides[safePreviewIdx] ?? null;
  const editorSlide = customSlides[safePreviewIdx];
  const bgKindActive = editorSlide?.mediaKind === "image" || editorSlide?.mediaKind === "video";
  const bgFromLibrary = bgKindActive
    ? media.find(
        (m) =>
          ((editorSlide?.mediaKind ?? "image") === "image" ? m.kind === "image" : m.kind === "video") &&
          resolveMediaAssetUrl(m, libraryPath) === editorSlide?.mediaSrc
      )
    : undefined;
  const bgThumbAssets = media
    .filter((m) => ((editorSlide?.mediaKind ?? "image") === "image" ? m.kind === "image" : m.kind === "video"))
    .slice(0, 12);
  const objKindActive = editorSlide?.objectMediaKind === "image" || editorSlide?.objectMediaKind === "video";
  const objFromLibrary = objKindActive
    ? media.find(
        (m) =>
          ((editorSlide?.objectMediaKind ?? "image") === "image" ? m.kind === "image" : m.kind === "video") &&
          resolveMediaAssetUrl(m, libraryPath) === editorSlide?.objectMediaSrc
      )
    : undefined;
  const objThumbAssets = media
    .filter((m) => ((editorSlide?.objectMediaKind ?? "image") === "image" ? m.kind === "image" : m.kind === "video"))
    .slice(0, 12);

  if (!open) return null;

  // B38: never lose a prepared presentation to a stray click. Any attempt to leave the
  // editor (backdrop click, X) with slide content on hand asks Save / Discard first.
  // Presentation/slide modes prefill a default title AND one starter slide; neither is
  // unsaved work on its own. The guard only fires once the operator adds real content
  // (extra slides, edited text, media, or a renamed deck). Edit modes always guard.
  const bareTitle = title.trim();
  const bareSubtitle = subtitle.trim();
  const presetTitle = effectiveMode === "presentation" ? "Sunday Presentation" : "Custom Slide";
  const presetHeading =
    effectiveMode === "presentation" ? "WELCOME TO JEWEL CITY CHURCH" : "ANNOUNCEMENT";
  const presetBody =
    effectiveMode === "presentation"
      ? "Slide 1 — Add slides below or import images / PowerPoint (.pptx)"
      : "Type your slide message here.\nHighlight words to apply Bold, Underline, Colour, or Size.";
  const onlyPresetSlide =
    customSlides.length === 1 &&
    customSlides[0].heading.trim() === presetHeading &&
    customSlides[0].body.trim() === presetBody &&
    !customSlides[0].mediaSrc &&
    !customSlides[0].objectMediaSrc;
  const onlyPresetSongSections =
    songSections.length > 0 &&
    songSections.every((s) => {
      const t = s.lines.trim();
      return (
        t.length === 0 ||
        t === "Enter verse lyrics here...\nLine two of verse" ||
        t === "Enter chorus lyrics here..."
      );
    });
  const hasUnsavedEditorContent =
    effectiveMode === "song"
      ? isEditingExisting || bareTitle.length > 0 || !onlyPresetSongSections
      : (effectiveMode === "presentation" || effectiveMode === "slide") &&
        (isEditingExisting ||
          !onlyPresetSlide ||
          (bareTitle.length > 0 && bareTitle !== presetTitle) ||
          (bareSubtitle.length > 0 && bareSubtitle !== "Presentation Deck"));
  const requestClose = () => {
    if (hasUnsavedEditorContent) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  // Read/write active style override (Item-wide vs Current Section/Slide)
  const supportsSectionScope =
    effectiveMode === "song" || effectiveMode === "slide" || effectiveMode === "presentation";

  const currentStyleTarget: SlideStyleOverride = (() => {
    if (styleScope === "section") {
      if (effectiveMode === "song") {
        return songSections[safePreviewIdx]?.styleOverride ?? {};
      }
      if (effectiveMode === "slide" || effectiveMode === "presentation") {
        return customSlides[safePreviewIdx]?.styleOverride ?? {};
      }
    }
    return itemStyleOverride;
  })();

  // B53: resolved theme rule for the current kind, so the margin sliders show the theme's
  // own values as their defaults and a "Theme" click clears the per-item override.
  const editorRuleDefaults = (() => {
    const kindKey: "song" | "scripture" | "slide" =
      effectiveMode === "song" ? "song" : effectiveMode === "scripture" ? "scripture" : "slide";
    const resolved = resolveThemeForKind(kindKey, themes, themeAssignments, themeId || undefined);
    return resolved[kindKey];
  })();

  // B53c item 5: Shift+Enter cuts the lyrics at the caret and starts a new section (new slide).
  // The new section keeps the current section's tag, so a cut inside Verse 1 continues Verse 1.
  const splitSongSectionAtCaret = (before: string, after: string) => {
    const sec = songSections[safePreviewIdx];
    if (!sec) return;
    const newId = `sec-${crypto.randomUUID()}`;
    setSongSections((prev) => {
      const current = prev[safePreviewIdx];
      if (!current) return prev;
      const next = [...prev];
      next[safePreviewIdx] = { ...current, lines: before };
      next.splice(safePreviewIdx + 1, 0, {
        id: newId,
        label: current.label,
        lines: after,
      });
      return next;
    });
    setFocusSectionId(newId);
    setActiveSlideIdx(safePreviewIdx + 1);
  };

  // B53c item 5: Shift+Enter cuts the slide body at the caret and starts a new slide; the new
  // slide carries the heading, footer and style over, media stays on the first slide
  const splitSlideBodyAtCaret = (before: string, after: string) => {
    const slide = customSlides[safePreviewIdx];
    if (!slide) return;
    const newId = `s-${crypto.randomUUID()}`;
    setCustomSlides((prev) => {
      const current = prev[safePreviewIdx];
      if (!current) return prev;
      const next = [...prev];
      next[safePreviewIdx] = { ...current, body: before };
      next.splice(safePreviewIdx + 1, 0, {
        id: newId,
        heading: current.heading,
        body: after,
        footer: current.footer ?? "",
        styleOverride: current.styleOverride ? { ...current.styleOverride } : undefined,
      });
      return next;
    });
    setFocusSlideId(newId);
    setActiveSlideIdx(safePreviewIdx + 1);
  };

  const patchStyleOverride = (patch: Partial<SlideStyleOverride>) => {
    if (styleScope === "section") {
      if (effectiveMode === "song") {
        setSongSections((prev) =>
          prev.map((sec, idx) =>
            idx === safePreviewIdx
              ? { ...sec, styleOverride: { ...(sec.styleOverride ?? {}), ...patch } }
              : sec
          )
        );
        return;
      }
      if (effectiveMode === "slide" || effectiveMode === "presentation") {
        setCustomSlides((prev) =>
          prev.map((sl, idx) =>
            idx === safePreviewIdx
              ? { ...sl, styleOverride: { ...(sl.styleOverride ?? {}), ...patch } }
              : sl
          )
        );
        return;
      }
    }
    setItemStyleOverride((prev) => ({ ...prev, ...patch }));
  };

  const resetCurrentStyleOverride = () => {
    if (styleScope === "section") {
      if (effectiveMode === "song") {
        setSongSections((prev) =>
          prev.map((sec, idx) => (idx === safePreviewIdx ? { ...sec, styleOverride: undefined } : sec))
        );
        return;
      }
      if (effectiveMode === "slide" || effectiveMode === "presentation") {
        setCustomSlides((prev) =>
          prev.map((sl, idx) => (idx === safePreviewIdx ? { ...sl, styleOverride: undefined } : sl))
        );
        return;
      }
    }
    setItemStyleOverride({});
  };

  // B39: Bible picker activation. Installed translations switch instantly; ones the saved
  // API.Bible key carries download & cache offline first, then switch.
  const hasBibleApiKey = Boolean(loadApiBibleKey().trim());

  const handleScriptureBibleSelect = async (code: string) => {
    const upper = code.toUpperCase();
    if (bibleStore.isInstalled(upper)) {
      setTranslation(upper);
      reloadMasterVerseText(book, chapter, verseStart, verseEnd, upper);
      return;
    }
    const status = getStatusFor(upper, hasBibleApiKey);
    if (status !== "ready_to_download") {
      setBibleDlMsg(
        status === "needs_api_key"
          ? `${upper} needs an API.Bible key — save one in Settings first.`
          : `${upper} is not available on your key.`
      );
      return;
    }
    setBibleDlMsg(`Downloading ${upper} from API.Bible...`);
    try {
      await ensureTranslationInstalled(upper, (p) => {
        const pct = Math.round((p.completedChapters / Math.max(1, p.totalChapters)) * 100);
        setBibleDlMsg(`Downloading ${upper}... ${p.currentBook} (${pct}%)`);
      });
      setBibleTick((t) => t + 1);
      setTranslation(upper);
      reloadMasterVerseText(book, chapter, verseStart, verseEnd, upper);
      setBibleDlMsg(null);
    } catch (err) {
      setBibleDlMsg(err instanceof Error ? err.message : `Could not download ${upper}.`);
    }
  };

  // Native or browser file import for Media / Presentation
  const handleNativeImportFiles = async (forPresentation: boolean) => {
    if (!isTauriRuntime()) return;
    setImportingBusy(true);
    setImportNotice(null);
    try {
      const paths = await tauriMediaPickFiles();
      if (!paths || paths.length === 0) return;
      const imported = await tauriMediaImportFiles({
        sourcePaths: paths,
        folder: forPresentation ? "Presentations" : "Imported Media",
      });
      if (imported.length > 0) {
        onAddMediaAssets(imported);
        if (forPresentation) {
          const newSlides: EditableCustomSlide[] = imported.map((asset) => ({
            id: `pres-${crypto.randomUUID()}`,
            heading: "",
            body: "",
            footer: "",
            mediaSrc: resolveMediaAssetUrl(asset, libraryPath),
            mediaRelativePath: asset.relativePath,
            mediaKind: asset.kind,
          }));
          setCustomSlides((prev) => {
            const isDefaultPlaceholder =
              prev.length === 1 && !prev[0].mediaSrc && prev[0].heading === "WELCOME TO JEWEL CITY CHURCH";
            return isDefaultPlaceholder ? newSlides : [...prev, ...newSlides];
          });
          if (!title.trim() || title === "Sunday Presentation") {
            setTitle(imported[0].name.replace(/\.[^.]+$/, ""));
          }
          setImportNotice(`Imported ${imported.length} presentation slide(s) into Media Library.`);
        } else {
          setSelectedMediaId(imported[0].id);
          setTitle(imported[0].name);
          setMediaTab("library");
          setImportNotice(`Imported ${imported.length} media file(s) and generated thumbnails.`);
        }
      }
    } catch (err) {
      setImportNotice(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setImportingBusy(false);
    }
  };

  const handleBrowserFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    forPresentation: boolean
  ) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const createdAssets: MediaAsset[] = [];
    const createdSlides: EditableCustomSlide[] = [];

    files.forEach((file) => {
      const url = URL.createObjectURL(file);
      const kind = classifyMediaKind(file.name, file.type);
      const asset: MediaAsset = {
        id: `media-${crypto.randomUUID()}`,
        name: file.name,
        kind,
        src: url,
        folder: forPresentation ? "Presentations" : "Imported Media",
        createdAt: new Date().toISOString(),
      };
      createdAssets.push(asset);
      if (forPresentation) {
        createdSlides.push({
          id: `pres-${crypto.randomUUID()}`,
          heading: kind === "document" ? file.name : "",
          body: kind === "document" ? `Imported document: ${file.name}` : "",
          footer: "",
          mediaSrc: url,
          mediaKind: kind,
        });
      }
    });

    onAddMediaAssets(createdAssets);
    if (forPresentation) {
      setCustomSlides((prev) => {
        const isDefaultPlaceholder =
          prev.length === 1 && !prev[0].mediaSrc && prev[0].heading === "WELCOME TO JEWEL CITY CHURCH";
        return isDefaultPlaceholder ? createdSlides : [...prev, ...createdSlides];
      });
      setImportNotice(`Added ${createdSlides.length} slide(s) to presentation.`);
    } else if (createdAssets[0]) {
      setSelectedMediaId(createdAssets[0].id);
      setTitle(createdAssets[0].name);
      setMediaTab("library");
      setImportNotice(`Added ${createdAssets.length} media file(s).`);
    }
    e.target.value = "";
  };

  const handleCommit = (libraryOnly = false) => {
    if (effectiveMode === "schedule") {
      const cleanName = scheduleName.trim() || "New Service Schedule";
      const created: Schedule = {
        id: `sched-${crypto.randomUUID()}`,
        name: cleanName,
        serviceType: scheduleServiceType,
        isTemplate: scheduleIsTemplate,
        items:
          scheduleStartMode === "copy" && activeSchedule
            ? activeSchedule.items.map((it) => ({ ...it, id: `item-${crypto.randomUUID()}` }))
            : [],
        detectedVerses: [],
        activeItemIndex: 0,
        activeSlideIndex: 0,
        updatedAt: new Date().toISOString(),
      };
      onCreateSchedule(created);
      onClose();
      return;
    }

    const cleanedItemStyle = cleanStyleOverride(itemStyleOverride);

    if (effectiveMode === "song") {
      const cleanedSections: SongSection[] = songSections
        .map((s) => ({
          ...s,
          label: s.label.trim() || "Verse",
          lines: s.lines.trim(),
          styleOverride: cleanStyleOverride(s.styleOverride),
        }))
        .filter((s) => s.lines.length > 0);
      if (cleanedSections.length === 0) return;

      const songTitle = title.trim() || "Untitled Song";
      let linkedSongId = editingItem?.songId;

      if (libraryOnly && !isEditingExisting) {
        onSaveSongToLibrary({
          id: `song-${crypto.randomUUID()}`,
          title: songTitle,
          author: songAuthor.trim(),
          copyright: songCopyright.trim(),
          tags: [],
          themeId: themeId || undefined,
          sections: cleanedSections,
          audio:
            songAudioIds.length > 0
              ? songAudioIds.slice(0, 2).map((src, i) => ({
                  id: `song-audio-${i}`,
                  name: src.split("/").pop() || `Track ${i + 1}`,
                  src,
                }))
              : undefined,
          audioBalance: songAudioIds.length === 2 ? songAudioBalance : undefined,
          // B53: the master Song persists auto-fit and the item style override so library edits survive reopening
          autoFit,
          styleOverride: cleanedItemStyle,
          updatedAt: new Date().toISOString(),
        });
        onClose();
        return;
      }

      if (saveSongToLibraryFlag) {
        const existingMaster = linkedSongId ? songs.find((s) => s.id === linkedSongId) : undefined;
        const songObj: Song = {
          id: linkedSongId ?? `song-${crypto.randomUUID()}`,
          title: songTitle,
          author: songAuthor.trim(),
          copyright: songCopyright.trim(),
          tags: existingMaster?.tags ?? [],
          themeId: themeId || undefined,
          sections: cleanedSections,
          audio:
            songAudioIds.length > 0
              ? songAudioIds.slice(0, 2).map((src, i) => ({
                  id: `song-audio-${i}`,
                  name: src.split("/").pop() || `Track ${i + 1}`,
                  src,
                }))
              : undefined,
          audioBalance: songAudioIds.length === 2 ? songAudioBalance : undefined,
          // B53: the master Song persists auto-fit and the item style override so library edits survive reopening
          autoFit,
          styleOverride: cleanedItemStyle,
          updatedAt: new Date().toISOString(),
        };
        onSaveSongToLibrary(songObj);
        linkedSongId = songObj.id;
      }

      const nextItem: ScheduleItem = {
        ...(editingItem ?? { id: `item-${crypto.randomUUID()}`, kind: "song" as const }),
        kind: "song",
        title: songTitle,
        subtitle: songAuthor.trim() || subtitle.trim() || undefined,
        songId: linkedSongId,
        customSongSections: saveSongToLibraryFlag ? undefined : cleanedSections,
        themeId: themeId || undefined,
        autoFit,
        styleOverride: cleanedItemStyle,
        textColorOverride: cleanedItemStyle?.textColor,
        accentColorOverride: cleanedItemStyle?.accentColor,
      };
      onSaveScheduleItem(nextItem, isEditingExisting);
      onClose();
      return;
    }

    if (effectiveMode === "scripture") {
      const safeStart = Math.max(1, verseStart);
      const safeEnd = Math.max(safeStart, verseEnd);
      const refLabel = `${formatReferenceLabel(
        book,
        Math.max(1, chapter),
        safeStart,
        safeEnd
      )} (${translation})`;
      const nextItem: ScheduleItem = {
        ...(editingItem ?? { id: `item-${crypto.randomUUID()}`, kind: "scripture" as const }),
        kind: "scripture",
        title: useCustomScriptureText ? `${refLabel} • Edited` : refLabel,
        subtitle: subtitle.trim() || undefined,
        scriptureRef: {
          book,
          chapter: Math.max(1, chapter),
          verseStart: safeStart,
          verseEnd: safeEnd,
          translation,
        },
        customScriptureText: useCustomScriptureText ? customScriptureText.trim() : undefined,
        themeId: themeId || undefined,
        autoFit,
        styleOverride: cleanedItemStyle,
        textColorOverride: cleanedItemStyle?.textColor,
        accentColorOverride: cleanedItemStyle?.accentColor,
      };
      onSaveScheduleItem(nextItem, isEditingExisting);
      onClose();
      return;
    }

    if (effectiveMode === "media") {
      if (mediaTab === "feed") {
        const url = feedUrl.trim();
        if (!url) return;
        const asset: MediaAsset = {
          id: `feed-${crypto.randomUUID()}`,
          name: feedName.trim() || "Live Video Feed",
          kind: "feed",
          src: url,
          folder: feedFolder.trim() || "Live Feeds",
          createdAt: new Date().toISOString(),
        };
        onAddMediaAssets([asset]);
        const nextItem: ScheduleItem = {
          ...(editingItem ?? { id: `item-${crypto.randomUUID()}`, kind: "media" as const }),
          kind: "media",
          title: asset.name,
          subtitle: asset.folder,
          mediaId: asset.id,
          themeId: themeId || undefined,
        };
        onSaveScheduleItem(nextItem, isEditingExisting);
        onClose();
        return;
      }

      const chosen = media.find((m) => m.id === selectedMediaId);
      if (!chosen) return;
      const nextItem: ScheduleItem = {
        ...(editingItem ?? { id: `item-${crypto.randomUUID()}`, kind: "media" as const }),
        kind: "media",
        title: title.trim() || chosen.name,
        subtitle: subtitle.trim() || chosen.folder,
        mediaId: chosen.id,
        themeId: themeId || undefined,
      };
      onSaveScheduleItem(nextItem, isEditingExisting);
      onClose();
      return;
    }

    // Slide or Presentation
    const validSlides = customSlides.map((s) => ({
      id: s.id,
      heading: s.heading.trim() || undefined,
      body: s.body,
      footer: s.footer.trim() || undefined,
      styleOverride: cleanStyleOverride(s.styleOverride),
      mediaSrc: s.mediaSrc,
      mediaRelativePath: s.mediaRelativePath,
      mediaKind: s.mediaKind,
      objectMediaSrc: s.objectMediaSrc,
      objectMediaRelativePath: s.objectMediaRelativePath,
      objectMediaKind: s.objectMediaKind,
      objectMediaSide: s.objectMediaSide,
    }));
    if (validSlides.length === 0) return;

    const nextItem: ScheduleItem = {
      ...(editingItem ?? { id: `item-${crypto.randomUUID()}`, kind: "slide" as const }),
      kind: editingItem?.kind === "announcement" ? "announcement" : "slide",
      title:
        title.trim() ||
        stripRichMarkup(validSlides[0].heading ?? "") ||
        (effectiveMode === "presentation" ? "Presentation" : "Custom Slide"),
      subtitle:
        subtitle.trim() ||
        (effectiveMode === "presentation" ? `Presentation (${validSlides.length} slides)` : undefined),
      themeId: themeId || undefined,
      autoFit,
      styleOverride: cleanedItemStyle,
      textColorOverride: cleanedItemStyle?.textColor,
      accentColorOverride: cleanedItemStyle?.accentColor,
      customSlides: validSlides,
    };
    onSaveScheduleItem(nextItem, isEditingExisting, libraryOnly, saveDeckToLibraryFlag);
    onClose();
  };

  const modeMeta: Record<
    EasyWorshipEditorMode,
    { label: string; subtitle: string; icon: React.ReactNode }
  > = {
    song: {
      label: isEditingExisting
        ? editScope === "library"
          ? "Edit Song (Library Master)"
          : "Edit Schedule Song (Non-Destructive)"
        : "New Song Editor",
      subtitle: "Section tagging (Verse / Chorus / Bridge / Tag), per-section styling & live preview",
      icon: <Music className="h-4 w-4 text-sky-400" />,
    },
    scripture: {
      label: isEditingExisting ? "Edit Schedule Scripture (Non-Destructive)" : "New Scripture Editor",
      subtitle: "Choose Book, Chapter, Verse range, Translation & custom per-item styling",
      icon: <BookOpen className="h-4 w-4 text-blue-400" />,
    },
    slide: {
      label: isEditingExisting ? "Edit Slide Item" : "New Slide Editor",
      subtitle: "Rich text selection formatting (Bold, Underline, Colour, Size) & multi-slide deck",
      icon: <Layers className="h-4 w-4 text-emerald-400" />,
    },
    media: {
      label: isEditingExisting ? "Edit Schedule Media" : "New Media / Live Feed",
      subtitle: "Import local image/video/audio, add a live stream URL, or choose from Media Library",
      icon: <ImageIcon className="h-4 w-4 text-purple-400" />,
    },
    presentation: {
      label: isEditingExisting ? "Edit Presentation Deck" : "New Presentation Editor",
      subtitle: "Import .pptx or slide images, reorder slide thumbnails & customize backgrounds",
      icon: <Presentation className="h-4 w-4 text-amber-400" />,
    },
    schedule: {
      label: "New Service Schedule",
      subtitle: "Create a new blank or duplicated service order for your next gathering",
      icon: <CalendarPlus className="h-4 w-4 text-blue-400" />,
    },
  };

  const imageAssets = media.filter((m) => m.kind === "image");
  const filteredMedia = media.filter(
    (m) =>
      !mediaSearch.trim() ||
      m.name.toLowerCase().includes(mediaSearch.toLowerCase()) ||
      (m.folder ?? "").toLowerCase().includes(mediaSearch.toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs"
      onClick={requestClose}
    >
      <div
        className={`flex w-full flex-col overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-900 shadow-2xl ${
          effectiveMode === "schedule" ? "max-w-lg" : "max-w-6xl max-h-[92vh]"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900 px-4 py-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-neutral-700 bg-neutral-950">
              {modeMeta[effectiveMode].icon}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-neutral-100">
                {modeMeta[effectiveMode].label}
              </h3>
              {editScope && (
                <div
                  className={`mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    editScope === "library"
                      ? "bg-emerald-900/60 text-emerald-300"
                      : "bg-amber-900/60 text-amber-300"
                  }`}
                >
                  {editScope === "library"
                    ? "Editing the library master · linked schedule items update"
                    : "Temporary schedule edit · the library master stays untouched"}
                </div>
              )}
              <p className="truncate text-[11px] text-neutral-400">
                {modeMeta[effectiveMode].subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        {effectiveMode === "schedule" ? (
          <div className="p-4 space-y-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-neutral-300">Schedule Name</span>
              <input
                value={scheduleName}
                onChange={(e) => setScheduleName(e.target.value)}
                placeholder="e.g. Sunday Worship Service — 8:30 AM"
                className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-neutral-300">Service Type</span>
              <select
                value={scheduleServiceType}
                onChange={(e) => setScheduleServiceType(e.target.value as ServiceType)}
                className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
              >
                {SERVICE_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScheduleStartMode("blank")}
                className={`rounded-lg border p-2.5 text-left transition ${
                  scheduleStartMode === "blank"
                    ? "border-blue-500 bg-blue-950/40 text-white"
                    : "border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-neutral-700"
                }`}
              >
                <div className="font-semibold">Start Blank</div>
                <div className="text-[10px] text-neutral-400">Empty service order</div>
              </button>
              <button
                type="button"
                onClick={() => setScheduleStartMode("copy")}
                className={`rounded-lg border p-2.5 text-left transition ${
                  scheduleStartMode === "copy"
                    ? "border-blue-500 bg-blue-950/40 text-white"
                    : "border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-neutral-700"
                }`}
              >
                <div className="font-semibold">Copy Current Schedule</div>
                <div className="text-[10px] text-neutral-400">
                  Clone {activeSchedule?.items.length ?? 0} existing items
                </div>
              </button>
            </div>
            <label className="flex items-center gap-2 text-neutral-300 pt-1">
              <input
                type="checkbox"
                checked={scheduleIsTemplate}
                onChange={(e) => setScheduleIsTemplate(e.target.checked)}
                className="accent-blue-500"
              />
              <span>Mark as reusable service template</span>
            </label>
          </div>
        ) : (
          <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* LEFT COLUMN: Content + EasyWorship Formatting Controls */}
            <div className="lg:col-span-7 min-h-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-neutral-800 p-4 space-y-4 text-xs">
              {/* Common Title & Subtitle (except media library pick where title auto-fills) */}
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    {effectiveMode === "song" ? "Song Title" : "Schedule Title"}
                  </span>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      effectiveMode === "song" ? "e.g. Way Maker" : "Item title in Service Schedule"
                    }
                    className="rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    {effectiveMode === "song" ? "Author / Artist" : "Subtitle / Service Note"}
                  </span>
                  <input
                    value={effectiveMode === "song" ? songAuthor : subtitle}
                    onChange={(e) =>
                      effectiveMode === "song"
                        ? setSongAuthor(e.target.value)
                        : setSubtitle(e.target.value)
                    }
                    placeholder={
                      effectiveMode === "song" ? "e.g. Sinach" : "Optional booth note"
                    }
                    className="rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-white focus:border-blue-500 focus:outline-none"
                  />
                </label>
              </div>

              {/* === SONG EDITOR === */}
              {effectiveMode === "song" && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 items-center">
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                        Copyright / CCLI
                      </span>
                      <input
                        value={songCopyright}
                        onChange={(e) => setSongCopyright(e.target.value)}
                        placeholder="e.g. Public Domain / CCLI #"
                        className="rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-white"
                      />
                    </label>
                    <label className="flex items-center gap-2 pt-4 text-[11px] text-neutral-300">
                      <input
                        type="checkbox"
                        checked={saveSongToLibraryFlag}
                        onChange={(e) => setSaveSongToLibraryFlag(e.target.checked)}
                        className="accent-blue-500"
                      />
                      <span>
                        {!isEditingExisting
                          ? "Save to master Song Library"
                          : editScope === "library"
                          ? "Save changes to Song Library"
                          : "Also update master Song Library"}
                      </span>
                    </label>
                  </div>

                  <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-semibold text-blue-300">
                        Song Sections ({songSections.length})
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {["Verse", "Chorus", "Bridge", "Pre-Chorus", "Tag", "Outro"].map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              const count =
                                songSections.filter((s) =>
                                  s.label.toLowerCase().startsWith(tag.toLowerCase())
                                ).length + 1;
                              const label =
                                tag === "Verse" || count > 1 ? `${tag} ${count}` : tag;
                              setSongSections((prev) => [
                                ...prev,
                                { id: `sec-${crypto.randomUUID()}`, label, lines: "" },
                              ]);
                              setActiveSlideIdx(songSections.length);
                            }}
                            className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-blue-500"
                          >
                            + {tag}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setShowPasteLyrics((v) => !v)}
                          className={`rounded border px-1.5 py-0.5 text-[10px] ${
                            showPasteLyrics
                              ? "border-blue-500 bg-blue-600/20 text-blue-200"
                              : "border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-blue-500"
                          }`}
                        >
                          Paste lyrics
                        </button>
                      </div>
                    </div>

                    {showPasteLyrics && (
                      <div className="space-y-1.5 rounded-lg border border-blue-900/60 bg-neutral-900/60 p-2">
                        <textarea
                          value={pasteLyricsText}
                          onChange={(e) => setPasteLyricsText(e.target.value)}
                          rows={6}
                          placeholder={
                            "Paste the full song lyrics here...\n\nSeparate sections with a blank line. Marked sections (Verse 1, Chorus:, Bridge, Pre-Chorus) keep their names; repeated blocks are detected as the chorus."
                          }
                          className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-white"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-neutral-500">
                            Replaces the sections below; the + tags above still add sections manually.
                          </span>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setShowPasteLyrics(false);
                                setPasteLyricsText("");
                              }}
                              className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[10px] text-neutral-200 hover:border-neutral-500"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const detected = detectSongSections(pasteLyricsText);
                                if (detected.length === 0) return;
                                setSongSections(
                                  detected.map((s) => ({
                                    id: `sec-${crypto.randomUUID()}`,
                                    label: s.label,
                                    lines: s.lines,
                                  }))
                                );
                                setActiveSlideIdx(0);
                                setShowPasteLyrics(false);
                                setPasteLyricsText("");
                              }}
                              className="rounded border border-blue-600 bg-blue-600/20 px-2 py-1 text-[10px] font-medium text-blue-200 hover:bg-blue-600/40"
                            >
                              Detect sections
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Section Tabs */}
                    <div className="flex flex-wrap gap-1">
                      {songSections.map((sec, idx) => (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => setActiveSlideIdx(idx)}
                          className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                            idx === safePreviewIdx
                              ? "bg-blue-600 text-white"
                              : "border border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-600"
                          }`}
                        >
                          {idx + 1}. {sec.label}
                        </button>
                      ))}
                    </div>

                    {songSections[safePreviewIdx] && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-neutral-400">Section Tag:</span>
                            <select
                              value={
                                SONG_SECTION_PRESETS.includes(songSections[safePreviewIdx].label)
                                  ? songSections[safePreviewIdx].label
                                  : "__custom__"
                              }
                              onChange={(e) => {
                                if (e.target.value !== "__custom__") {
                                  setSongSections((prev) =>
                                    prev.map((s, idx) =>
                                      idx === safePreviewIdx ? { ...s, label: e.target.value } : s
                                    )
                                  );
                                }
                              }}
                              className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                            >
                              {SONG_SECTION_PRESETS.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                              <option value="__custom__">Custom...</option>
                            </select>
                            <input
                              value={songSections[safePreviewIdx].label}
                              onChange={(e) =>
                                setSongSections((prev) =>
                                  prev.map((s, idx) =>
                                    idx === safePreviewIdx ? { ...s, label: e.target.value } : s
                                  )
                                )
                              }
                              className="w-28 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                            />
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Move section up"
                              disabled={safePreviewIdx === 0}
                              onClick={() => {
                                const copy = [...songSections];
                                const [m] = copy.splice(safePreviewIdx, 1);
                                copy.splice(safePreviewIdx - 1, 0, m);
                                setSongSections(copy);
                                setActiveSlideIdx(safePreviewIdx - 1);
                              }}
                              className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-300 disabled:opacity-40"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Move section down"
                              disabled={safePreviewIdx >= songSections.length - 1}
                              onClick={() => {
                                const copy = [...songSections];
                                const [m] = copy.splice(safePreviewIdx, 1);
                                copy.splice(safePreviewIdx + 1, 0, m);
                                setSongSections(copy);
                                setActiveSlideIdx(safePreviewIdx + 1);
                              }}
                              className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-300 disabled:opacity-40"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Duplicate section"
                              onClick={() => {
                                const dup = {
                                  ...songSections[safePreviewIdx],
                                  id: `sec-${crypto.randomUUID()}`,
                                };
                                const copy = [...songSections];
                                copy.splice(safePreviewIdx + 1, 0, dup);
                                setSongSections(copy);
                                setActiveSlideIdx(safePreviewIdx + 1);
                              }}
                              className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-300 hover:text-white"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Delete section"
                              disabled={songSections.length <= 1}
                              onClick={() => {
                                setSongSections((prev) =>
                                  prev.filter((_, idx) => idx !== safePreviewIdx)
                                );
                                setActiveSlideIdx(Math.max(0, safePreviewIdx - 1));
                              }}
                              className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-400 hover:text-red-400 disabled:opacity-40"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] text-neutral-400">Auto-advance:</span>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={songSections[safePreviewIdx].autoAdvanceSec ?? ""}
                            placeholder="off"
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              const v = raw === "" ? undefined : Math.max(1, Number(raw) || 0) || undefined;
                              setSongSections((prev) =>
                                prev.map((sec, idx) =>
                                  idx === safePreviewIdx ? { ...sec, autoAdvanceSec: v } : sec
                                )
                              );
                            }}
                            title="Seconds before this section auto-advances to the next slide"
                            className="w-14 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-1 text-[11px] text-white"
                          />
                          <span className="text-[10px] text-neutral-500">
                            sec, blank = off
                          </span>
                        </div>
                        <RichTextEditor
                          key={songSections[safePreviewIdx].id}
                          value={songSections[safePreviewIdx].lines}
                          onChange={(markup) =>
                            setSongSections((prev) =>
                              prev.map((s, idx) =>
                                idx === safePreviewIdx ? { ...s, lines: markup } : s
                              )
                            )
                          }
                          showHighlight
                          rows={5}
                          ariaLabel="Lyrics for this section"
                          placeholder="Type lyrics for this section..."
                          onShiftEnterSplit={splitSongSectionAtCaret}
                          focusOnMount={songSections[safePreviewIdx].id === focusSectionId}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Roadmap P1: Song Audio & Split Tracks */}
              {effectiveMode === "song" && (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-blue-300">
                      Song Audio &amp; Split Tracks
                    </span>
                    <span className="text-[10px] text-neutral-500">
                      Track 1 = instruments (left) · Track 2 = vocals (right)
                    </span>
                  </div>
                  {(() => {
                    const audioAssets = media.filter((m) => m.kind === "audio");
                    if (audioAssets.length === 0) {
                      return (
                        <p className="text-[10px] text-neutral-500">
                          No audio files in the Media library yet — import backing tracks in the
                          Media tab to attach them here.
                        </p>
                      );
                    }
                    return (
                      <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                        {audioAssets.map((asset) => {
                          const idx = songAudioIds.indexOf(asset.src);
                          const attached = idx >= 0;
                          return (
                            <button
                              key={asset.id}
                              type="button"
                              onClick={() =>
                                setSongAudioIds((prev) => {
                                  if (prev.includes(asset.src)) {
                                    return prev.filter((src) => src !== asset.src);
                                  }
                                  if (prev.length >= 2) return prev;
                                  return [...prev, asset.src];
                                })
                              }
                              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1 text-left text-[11px] transition ${
                                attached
                                  ? "border-blue-500/60 bg-blue-600/10 text-blue-200"
                                  : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-600"
                              }`}
                            >
                              <span className="truncate">
                                {attached ? `Track ${idx + 1}: ` : ""}
                                {asset.name}
                              </span>
                              <span className="shrink-0 text-[10px] text-neutral-500">
                                {attached ? "attached" : songAudioIds.length >= 2 ? "full" : "attach"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                  {songAudioIds.length === 2 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-neutral-400">Balance:</span>
                      <span className="text-[10px] text-neutral-500">instr</span>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        step={5}
                        value={Math.round(songAudioBalance * 100)}
                        onChange={(e) => setSongAudioBalance(Number(e.target.value) / 100)}
                        title="Split-track balance: instruments vs vocals"
                        className="h-1 min-w-[120px] flex-1 cursor-pointer appearance-none rounded-full bg-neutral-700 accent-blue-500"
                      />
                      <span className="text-[10px] text-neutral-500">vocals</span>
                      <span className="w-10 text-right text-[10px] tabular-nums text-neutral-400">
                        {Math.round(songAudioBalance * 100)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* === SCRIPTURE EDITOR === */}
              {effectiveMode === "scripture" && (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-2.5">
                  <div className="grid grid-cols-6 gap-1.5">
                    <label className="col-span-2 flex flex-col gap-0.5">
                      <span className="text-[10px] text-neutral-400">Book</span>
                      <select
                        value={book}
                        onChange={(e) => {
                          setBook(e.target.value);
                          setChapter(1);
                          setVerseStart(1);
                          setVerseEnd(1);
                          reloadMasterVerseText(e.target.value, 1, 1, 1, translation);
                        }}
                        className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                      >
                        {CANONICAL_BOOKS.map((b) => (
                          <option key={b.canonical} value={b.canonical}>
                            {b.canonical}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-neutral-400">Ch</span>
                      <input
                        type="number"
                        min={1}
                        value={chapter}
                        onChange={(e) => {
                          const c = Math.max(1, Number(e.target.value));
                          setChapter(c);
                          reloadMasterVerseText(book, c, verseStart, verseEnd, translation);
                        }}
                        className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-neutral-400">From</span>
                      <input
                        type="number"
                        min={1}
                        value={verseStart}
                        onChange={(e) => {
                          const vs = Math.max(1, Number(e.target.value));
                          const ve = Math.max(vs, verseEnd);
                          setVerseStart(vs);
                          setVerseEnd(ve);
                          reloadMasterVerseText(book, chapter, vs, ve, translation);
                        }}
                        className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-neutral-400">To</span>
                      <input
                        type="number"
                        min={verseStart}
                        value={verseEnd}
                        onChange={(e) => {
                          const ve = Math.max(verseStart, Number(e.target.value));
                          setVerseEnd(ve);
                          reloadMasterVerseText(book, chapter, verseStart, ve, translation);
                        }}
                        className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-white"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-neutral-400">Bible</span>
                      <select
                        value={translation}
                        onChange={(e) => {
                          void handleScriptureBibleSelect(e.target.value);
                        }}
                        className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-1 text-white"
                      >
                        {getBibleSelectOptions(hasBibleApiKey).map((opt) => (
                          <option
                            key={opt.code}
                            value={opt.code}
                            disabled={opt.status === "needs_api_key" || opt.status === "unavailable"}
                          >
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {bibleDlMsg && (
                      <span className="text-[10px] text-amber-300">{bibleDlMsg}</span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-blue-300">
                        Wording {useCustomScriptureText ? "(Schedule Override Active)" : "(Master Bible Text)"}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          reloadMasterVerseText(book, chapter, verseStart, verseEnd, translation)
                        }
                        className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-300 hover:text-white"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset to Master
                      </button>
                    </div>
                    <RichTextEditor
                      key={`${book}-${chapter}-${verseStart}-${verseEnd}-${translation}`}
                      value={customScriptureText}
                      onChange={(markup) => {
                        setCustomScriptureText(markup);
                        setUseCustomScriptureText(true);
                      }}
                      showHighlight
                      rows={4}
                      ariaLabel="Wording for this service only"
                      placeholder="Edit wording for this service only (blank lines split into multiple slides)..."
                    />
                  </div>
                </div>
              )}

              {/* === SLIDE & PRESENTATION EDITOR === */}
              {(effectiveMode === "slide" || effectiveMode === "presentation") && (
                <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900/60 px-3 py-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-300">
                      {effectiveMode === "presentation" ? "Presentation Slides" : "Slides"} ({customSlides.length})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isEditingExisting && editingItem?.deckId && editScope !== "library" && (
                        <label className="flex items-center gap-1.5 text-[10px] font-semibold text-neutral-300">
                          <input
                            type="checkbox"
                            checked={saveDeckToLibraryFlag}
                            onChange={(e) => setSaveDeckToLibraryFlag(e.target.checked)}
                            className="accent-blue-500"
                          />
                          <span>Also update master Presentation Library</span>
                        </label>
                      )}
                      {effectiveMode === "presentation" && (
                        isTauriRuntime() ? (
                          <button
                            type="button"
                            disabled={importingBusy}
                            onClick={() => void handleNativeImportFiles(true)}
                            className="flex items-center gap-1 rounded-md border border-blue-500/50 bg-blue-950/50 px-2 py-1 text-[10px] font-semibold text-blue-200 hover:bg-blue-900/60 disabled:opacity-50"
                          >
                            <Upload className="h-3 w-3" />
                            {importingBusy ? "Importing..." : "Import Images / .pptx"}
                          </button>
                        ) : (
                          <label className="flex cursor-pointer items-center gap-1 rounded-md border border-blue-500/50 bg-blue-950/50 px-2 py-1 text-[10px] font-semibold text-blue-200 hover:bg-blue-900/60">
                            <Upload className="h-3 w-3" />
                            Import Images / .pptx
                            <input
                              type="file"
                              multiple
                              accept="image/*,.pptx,.pdf"
                              onChange={(e) => handleBrowserFileUpload(e, true)}
                              className="hidden"
                            />
                          </label>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const next: EditableCustomSlide = {
                            id: `s-${crypto.randomUUID()}`,
                            heading: `SLIDE ${customSlides.length + 1}`,
                            body: "",
                            footer: "",
                          };
                          setCustomSlides((prev) => [...prev, next]);
                          setActiveSlideIdx(customSlides.length);
                        }}
                        className="flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-500"
                      >
                        <Plus className="h-3 w-3" />
                        Add Slide
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 p-3">
                  {importNotice && (
                    <div className="rounded-lg border border-blue-500/40 bg-blue-950/30 px-2.5 py-1.5 text-[11px] text-blue-200">
                      {importNotice}
                    </div>
                  )}

                  {/* Slide Strip */}
                  <div className="flex flex-wrap gap-1">
                    {customSlides.map((sl, idx) => (
                      <button
                        key={sl.id}
                        type="button"
                        onClick={() => setActiveSlideIdx(idx)}
                        className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                          idx === safePreviewIdx
                            ? "bg-blue-600 text-white"
                            : "border border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-600"
                        }`}
                      >
                        {sl.mediaSrc && <FileImage className="h-3 w-3" />}
                        <span>
                          {idx + 1}. {stripRichMarkup(sl.heading) || (sl.mediaSrc ? "Image Slide" : "Slide")}
                        </span>
                      </button>
                    ))}
                  </div>

                  {customSlides[safePreviewIdx] && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <RichTextEditor
                            key={customSlides[safePreviewIdx].id}
                            value={customSlides[safePreviewIdx].heading}
                            onChange={(markup) =>
                              setCustomSlides((prev) =>
                                prev.map((s, idx) =>
                                  idx === safePreviewIdx ? { ...s, heading: markup } : s
                                )
                              )
                            }
                            showSize
                            singleLine
                            ariaLabel="Slide heading"
                            placeholder="Slide Heading (optional)"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            title="Move slide up"
                            disabled={safePreviewIdx === 0}
                            onClick={() => {
                              const copy = [...customSlides];
                              const [m] = copy.splice(safePreviewIdx, 1);
                              copy.splice(safePreviewIdx - 1, 0, m);
                              setCustomSlides(copy);
                              setActiveSlideIdx(safePreviewIdx - 1);
                            }}
                            className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-300 disabled:opacity-40"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Move slide down"
                            disabled={safePreviewIdx >= customSlides.length - 1}
                            onClick={() => {
                              const copy = [...customSlides];
                              const [m] = copy.splice(safePreviewIdx, 1);
                              copy.splice(safePreviewIdx + 1, 0, m);
                              setCustomSlides(copy);
                              setActiveSlideIdx(safePreviewIdx + 1);
                            }}
                            className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-300 disabled:opacity-40"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Duplicate slide"
                            onClick={() => {
                              const dup = {
                                ...customSlides[safePreviewIdx],
                                id: `s-${crypto.randomUUID()}`,
                              };
                              const copy = [...customSlides];
                              copy.splice(safePreviewIdx + 1, 0, dup);
                              setCustomSlides(copy);
                              setActiveSlideIdx(safePreviewIdx + 1);
                            }}
                            className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-300"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Delete slide"
                            disabled={customSlides.length <= 1}
                            onClick={() => {
                              setCustomSlides((prev) =>
                                prev.filter((_, idx) => idx !== safePreviewIdx)
                              );
                              setActiveSlideIdx(Math.max(0, safePreviewIdx - 1));
                            }}
                            className="rounded border border-neutral-700 bg-neutral-900 p-1 text-neutral-400 hover:text-red-400 disabled:opacity-40"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      <RichTextEditor
                        key={customSlides[safePreviewIdx].id}
                        value={customSlides[safePreviewIdx].body}
                        onChange={(markup) =>
                          setCustomSlides((prev) =>
                            prev.map((s, idx) =>
                              idx === safePreviewIdx ? { ...s, body: markup } : s
                            )
                          )
                        }
                        showHighlight
                        rows={6}
                        ariaLabel="Slide body text"
                        placeholder="Type slide body text..."
                        onShiftEnterSplit={splitSlideBodyAtCaret}
                        focusOnMount={customSlides[safePreviewIdx].id === focusSlideId}
                      />

                      <input
                        value={customSlides[safePreviewIdx].footer}
                        onChange={(e) =>
                          setCustomSlides((prev) =>
                            prev.map((s, idx) =>
                              idx === safePreviewIdx ? { ...s, footer: e.target.value } : s
                            )
                          )
                        }
                        placeholder="Slide Footer (optional)"
                        className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-white"
                      />
                      </div>
                  )}
                  </div>
                </div>
              )}

              {/* === MEDIA EDITOR === */}
              {effectiveMode === "media" && (
                <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-3 space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "library" as const, label: "Media Library", icon: <ImageIcon className="h-3 w-3" /> },
                      { id: "import" as const, label: "Import Local File", icon: <Upload className="h-3 w-3" /> },
                      { id: "feed" as const, label: "Live Feed URL", icon: <Radio className="h-3 w-3" /> },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMediaTab(tab.id)}
                        className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                          mediaTab === tab.id
                            ? "bg-blue-600 text-white"
                            : "border border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-600"
                        }`}
                      >
                        {tab.icon}
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {importNotice && (
                    <div className="rounded-lg border border-blue-500/40 bg-blue-950/30 px-2.5 py-1.5 text-[11px] text-blue-200">
                      {importNotice}
                    </div>
                  )}

                  {mediaTab === "library" && (
                    <div className="space-y-2">
                      <input
                        value={mediaSearch}
                        onChange={(e) => setMediaSearch(e.target.value)}
                        placeholder="Filter library media by name or folder..."
                        className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-white"
                      />
                      <div className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-1">
                        {filteredMedia.length === 0 ? (
                          <div className="col-span-3 py-6 text-center text-neutral-500">
                            No media items found. Switch to "Import Local File" or "Live Feed URL".
                          </div>
                        ) : (
                          filteredMedia.map((asset) => {
                            const thumb = resolveMediaThumbUrl(asset, libraryPath);
                            const active = asset.id === selectedMediaId;
                            return (
                              <button
                                key={asset.id}
                                type="button"
                                onClick={() => {
                                  setSelectedMediaId(asset.id);
                                  setTitle(asset.name);
                                }}
                                className={`overflow-hidden rounded-lg border text-left transition ${
                                  active
                                    ? "border-blue-500 ring-2 ring-blue-500/40"
                                    : "border-neutral-800 bg-neutral-900 hover:border-neutral-600"
                                }`}
                              >
                                <div className="aspect-video w-full bg-neutral-950 flex items-center justify-center overflow-hidden">
                                  {thumb ? (
                                    <img
                                      src={thumb}
                                      alt={asset.name}
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <span className="text-[10px] uppercase text-neutral-500">
                                      {asset.kind}
                                    </span>
                                  )}
                                </div>
                                <div className="truncate bg-neutral-900 px-1.5 py-1 text-[10px] text-neutral-200">
                                  {asset.name}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {mediaTab === "import" && (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-700 bg-neutral-900/60 p-6 text-center">
                      <FolderPlus className="h-6 w-6 text-blue-400" />
                      <div className="text-xs font-medium text-neutral-200">
                        Import Images, Videos, Audio, or Documents into your Media Library
                      </div>
                      <div className="text-[11px] text-neutral-400">
                        Thumbnails and video poster frames are indexed automatically.
                      </div>
                      {isTauriRuntime() ? (
                        <button
                          type="button"
                          disabled={importingBusy}
                          onClick={() => void handleNativeImportFiles(false)}
                          className="mt-1 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                          {importingBusy ? "Importing..." : "Browse Computer Files..."}
                        </button>
                      ) : (
                        <label className="mt-1 cursor-pointer rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-500">
                          Choose File(s)...
                          <input
                            type="file"
                            multiple
                            accept="image/*,video/*,audio/*,.pdf,.pptx"
                            onChange={(e) => handleBrowserFileUpload(e, false)}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {mediaTab === "feed" && (
                    <div className="space-y-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-neutral-400">Feed Title</span>
                        <input
                          value={feedName}
                          onChange={(e) => setFeedName(e.target.value)}
                          placeholder="e.g. Sanctuary Camera 1 or YouTube Live"
                          className="rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-white"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-neutral-400">
                          Stream URL (YouTube Live, HLS .m3u8, IP Camera MJPEG)
                        </span>
                        <input
                          value={feedUrl}
                          onChange={(e) => setFeedUrl(e.target.value)}
                          placeholder="https://youtube.com/watch?v=... or http://192.168.1.50/stream.mjpg"
                          className="rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-white"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-neutral-400">Folder</span>
                        <input
                          value={feedFolder}
                          onChange={(e) => setFeedFolder(e.target.value)}
                          className="rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-white"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* === EASYWORSHIP PER-ITEM / PER-SECTION APPEARANCE & TYPOGRAPHY INSPECTOR === */}
              {effectiveMode !== "media" && (
                <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900/60 px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-300">
                      <Palette className="h-3.5 w-3.5" />
                      Style &amp; Background
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !autoFit;
                          setAutoFit(next);
                          if (next) {
                            // Clear manual font-size override when re-enabling Auto-fit
                            setItemStyleOverride((prev) => ({ ...prev, fontSizePx: undefined }));
                            if (styleScope === "section") {
                              patchStyleOverride({ fontSizePx: undefined });
                            }
                          }
                        }}
                        title="Automatically fit text within theme margins, balance line wraps, and split long blocks across slides"
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                          autoFit && !currentStyleTarget.fontSizePx
                            ? "border-emerald-500/60 bg-emerald-950/60 text-emerald-300"
                            : "border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white"
                        }`}
                      >
                        Auto-fit: {autoFit && !currentStyleTarget.fontSizePx ? "ON" : "OFF"}
                      </button>
                      {supportsSectionScope && (
                        <div className="flex rounded-md border border-neutral-700 bg-neutral-900 p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setStyleScope("item")}
                            className={`rounded px-2 py-0.5 font-medium ${
                              styleScope === "item"
                                ? "bg-blue-600 text-white"
                                : "text-neutral-400 hover:text-white"
                            }`}
                          >
                            All Slides
                          </button>
                          <button
                            type="button"
                            onClick={() => setStyleScope("section")}
                            className={`rounded px-2 py-0.5 font-medium ${
                              styleScope === "section"
                                ? "bg-blue-600 text-white"
                                : "text-neutral-400 hover:text-white"
                            }`}
                          >
                            Slide {safePreviewIdx + 1} Only
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={resetCurrentStyleOverride}
                        className="rounded bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-300 hover:text-white"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 p-3">

                  {/* Theme + Font + Size */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-neutral-400">Theme Preset</span>
                      <select
                        value={themeId}
                        onChange={(e) => setThemeId(e.target.value)}
                        className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="">Default Theme for Kind</option>
                        {themes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="flex items-center gap-1 text-[10px] text-neutral-400">
                        <Type className="h-3 w-3" /> Font Family
                      </span>
                      <select
                        value={currentStyleTarget.fontFamily ?? ""}
                        onChange={(e) =>
                          patchStyleOverride({ fontFamily: e.target.value || undefined })
                        }
                        className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                      >
                        {FONT_OPTIONS.map((f) => (
                          <option key={f.label} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-neutral-400">
                        Font Size (
                        {currentStyleTarget.fontSizePx
                          ? `${currentStyleTarget.fontSizePx}px manual`
                          : autoFit
                          ? "Auto-fit"
                          : "Theme default"}
                        )
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="range"
                          min={24}
                          max={96}
                          step={2}
                          value={
                            currentStyleTarget.fontSizePx ??
                            currentPreviewSlide?.fittedFontSizePx ??
                            56
                          }
                          onChange={(e) => {
                            // Manual font-size override disables auto-fit for this item only
                            setAutoFit(false);
                            patchStyleOverride({ fontSizePx: Number(e.target.value) });
                          }}
                          className="flex-1 accent-blue-500"
                        />
                        {currentStyleTarget.fontSizePx && (
                          <button
                            type="button"
                            onClick={() => {
                              patchStyleOverride({ fontSizePx: undefined });
                              setAutoFit(true);
                            }}
                            className="text-[10px] text-blue-300 hover:text-white"
                          >
                            Auto
                          </button>
                        )}
                      </div>
                    </label>
                  </div>

                  {/* B53: per-item slide margins (EasyWorship-style padding around the slide content) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          ["Top", "marginTopPct", 6.5],
                          ["Bottom", "marginBottomPct", 6.5],
                          ["Left", "marginLeftPct", 8],
                          ["Right", "marginRightPct", 8],
                        ] as const
                      ).map(([sideLabel, marginKey, fallback]) => {
                        const themeDefault =
                          (editorRuleDefaults as unknown as Record<string, number | undefined>)[marginKey] ?? fallback;
                        const active = (currentStyleTarget as unknown as Record<string, number | undefined>)[marginKey];
                        return (
                          <label key={marginKey} className="flex flex-col gap-1">
                            <span className="flex items-center justify-between text-[10px] text-neutral-400">
                              <span>
                                Margin {sideLabel} (
                                {typeof active === "number" ? active : Number(themeDefault.toFixed(1))}%)
                              </span>
                              {typeof active === "number" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    patchStyleOverride({ [marginKey]: undefined } as Partial<SlideStyleOverride>)
                                  }
                                  className="text-neutral-400 hover:text-white"
                                >
                                  Theme
                                </button>
                              )}
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={30}
                              step={0.5}
                              value={typeof active === "number" ? active : themeDefault}
                              onChange={(e) =>
                                patchStyleOverride({
                                  [marginKey]: Number(e.target.value),
                                } as Partial<SlideStyleOverride>)
                              }
                              className="accent-blue-500"
                            />
                          </label>
                        );
                      })}
                    </div>

                  {/* Text & Accent Colours */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-neutral-400">
                        <span>Text Colour</span>
                        {currentStyleTarget.textColor && (
                          <button
                            type="button"
                            onClick={() => patchStyleOverride({ textColor: undefined })}
                            className="text-neutral-400 hover:text-white"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {COLOR_SWATCHES.map((sw) => (
                          <button
                            key={`tc-${sw.value}`}
                            type="button"
                            title={sw.label}
                            onClick={() => patchStyleOverride({ textColor: sw.value })}
                            className={`h-5 w-5 rounded-full border-2 ${
                              currentStyleTarget.textColor === sw.value
                                ? "border-blue-400 scale-110"
                                : "border-neutral-700"
                            }`}
                            style={{ backgroundColor: sw.value }}
                          />
                        ))}
                        <input
                          type="color"
                          value={currentStyleTarget.textColor || "#FBF7F0"}
                          onChange={(e) => patchStyleOverride({ textColor: e.target.value })}
                          className="h-5 w-6 cursor-pointer rounded border border-neutral-700 bg-neutral-900"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-neutral-400">
                        <span>Heading / Accent Colour</span>
                        {currentStyleTarget.accentColor && (
                          <button
                            type="button"
                            onClick={() => patchStyleOverride({ accentColor: undefined })}
                            className="text-neutral-400 hover:text-white"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {COLOR_SWATCHES.map((sw) => (
                          <button
                            key={`ac-${sw.value}`}
                            type="button"
                            title={sw.label}
                            onClick={() => patchStyleOverride({ accentColor: sw.value })}
                            className={`h-5 w-5 rounded-full border-2 ${
                              currentStyleTarget.accentColor === sw.value
                                ? "border-blue-400 scale-110"
                                : "border-neutral-700"
                            }`}
                            style={{ backgroundColor: sw.value }}
                          />
                        ))}
                        <input
                          type="color"
                          value={currentStyleTarget.accentColor || "#D4AF37"}
                          onChange={(e) => patchStyleOverride({ accentColor: e.target.value })}
                          className="h-5 w-6 cursor-pointer rounded border border-neutral-700 bg-neutral-900"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Horizontal & Vertical Alignment */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className="text-[10px] text-neutral-400">Horizontal Alignment</span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: "left" as const, icon: <AlignLeft className="h-3.5 w-3.5" /> },
                            { id: "center" as const, icon: <AlignCenter className="h-3.5 w-3.5" /> },
                            { id: "right" as const, icon: <AlignRight className="h-3.5 w-3.5" /> },
                          ] as const
                        ).map((al) => (
                          <button
                            key={al.id}
                            type="button"
                            onClick={() =>
                              patchStyleOverride({
                                align: currentStyleTarget.align === al.id ? undefined : al.id,
                              })
                            }
                            className={`rounded border px-2 py-1 ${
                              currentStyleTarget.align === al.id
                                ? "border-blue-500 bg-blue-600 text-white"
                                : "border-neutral-700 bg-neutral-900 text-neutral-300"
                            }`}
                          >
                            {al.icon}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-neutral-400">Vertical Alignment</span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: "top" as const, icon: <AlignVerticalJustifyStart className="h-3.5 w-3.5" /> },
                            { id: "center" as const, icon: <AlignVerticalJustifyCenter className="h-3.5 w-3.5" /> },
                            { id: "bottom" as const, icon: <AlignVerticalJustifyEnd className="h-3.5 w-3.5" /> },
                          ] as const
                        ).map((val) => (
                          <button
                            key={val.id}
                            type="button"
                            onClick={() =>
                              patchStyleOverride({
                                verticalAlign:
                                  currentStyleTarget.verticalAlign === val.id ? undefined : val.id,
                              })
                            }
                            className={`rounded border px-2 py-1 ${
                              currentStyleTarget.verticalAlign === val.id
                                ? "border-blue-500 bg-blue-600 text-white"
                                : "border-neutral-700 bg-neutral-900 text-neutral-300"
                            }`}
                          >
                            {val.icon}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Background Override */}
                  <div className="space-y-2 border-t border-neutral-800 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Background Style</span>
                      <div className="flex gap-1">
                        {((effectiveMode === "slide" || effectiveMode === "presentation")
                            ? (["inherit", "solid", "gradient"] as const)
                            : (["inherit", "solid", "gradient", "image"] as const)
                          ).map((bgk) => {
                          const active = (currentStyleTarget.backgroundKind ?? "inherit") === bgk;
                          return (
                            <button
                              key={bgk}
                              type="button"
                              onClick={() =>
                                patchStyleOverride({
                                  backgroundKind: bgk,
                                  backgroundColorStart:
                                    currentStyleTarget.backgroundColorStart ?? "#24060F",
                                  backgroundColorEnd:
                                    currentStyleTarget.backgroundColorEnd ?? "#0A0A0F",
                                })
                              }
                              className={`rounded px-2 py-0.5 text-[10px] capitalize ${
                                active
                                  ? "bg-blue-600 font-semibold text-white"
                                  : "border border-neutral-700 bg-neutral-900 text-neutral-300"
                              }`}
                            >
                              {bgk}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <p className="text-[10px] leading-relaxed text-neutral-500">
                      {effectiveMode === "slide" || effectiveMode === "presentation"
                        ? "Solid or gradient for every slide of this item. For a per-slide image or video, use Media & Background under the live preview."
                        : "Overrides the theme background for this item."}
                    </p>

                    {currentStyleTarget.backgroundKind === "solid" && (
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-neutral-400">Solid Colour:</span>
                        <input
                          type="color"
                          value={currentStyleTarget.backgroundColorStart ?? "#24060F"}
                          onChange={(e) =>
                            patchStyleOverride({ backgroundColorStart: e.target.value })
                          }
                          className="h-6 w-10 cursor-pointer rounded border border-neutral-700 bg-neutral-900"
                        />
                        <span className="font-mono text-[10px] text-neutral-300">
                          {currentStyleTarget.backgroundColorStart ?? "#24060F"}
                        </span>
                      </div>
                    )}

                    {currentStyleTarget.backgroundKind === "gradient" && (
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                          <span>Start</span>
                          <input
                            type="color"
                            value={currentStyleTarget.backgroundColorStart ?? "#4A0E1E"}
                            onChange={(e) =>
                              patchStyleOverride({ backgroundColorStart: e.target.value })
                            }
                            className="h-6 w-8 cursor-pointer rounded border border-neutral-700 bg-neutral-900"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                          <span>End</span>
                          <input
                            type="color"
                            value={currentStyleTarget.backgroundColorEnd ?? "#0F0A14"}
                            onChange={(e) =>
                              patchStyleOverride({ backgroundColorEnd: e.target.value })
                            }
                            className="h-6 w-8 cursor-pointer rounded border border-neutral-700 bg-neutral-900"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                          <span>Angle {currentStyleTarget.backgroundAngleDeg ?? 145}°</span>
                          <input
                            type="range"
                            min={0}
                            max={360}
                            value={currentStyleTarget.backgroundAngleDeg ?? 145}
                            onChange={(e) =>
                              patchStyleOverride({ backgroundAngleDeg: Number(e.target.value) })
                            }
                            className="w-24 accent-blue-500"
                          />
                        </label>
                      </div>
                    )}

                    {currentStyleTarget.backgroundKind === "image" && (
                      <div className="space-y-1.5">
                        <input
                          value={currentStyleTarget.backgroundMediaSrc ?? ""}
                          onChange={(e) =>
                            patchStyleOverride({ backgroundMediaSrc: e.target.value })
                          }
                          placeholder="Paste image URL or pick from Media Library below..."
                          className="w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-white"
                        />
                        {imageAssets.length > 0 && (
                          <div className="flex gap-1.5 overflow-x-auto pb-1">
                            {imageAssets.slice(0, 12).map((img) => {
                              const url = resolveMediaAssetUrl(img, libraryPath);
                              const thumb = resolveMediaThumbUrl(img, libraryPath) ?? url;
                              return (
                                <button
                                  key={img.id}
                                  type="button"
                                  onClick={() => patchStyleOverride({ backgroundMediaSrc: url })}
                                  className={`h-10 w-16 shrink-0 overflow-hidden rounded border ${
                                    currentStyleTarget.backgroundMediaSrc === url
                                      ? "border-blue-500 ring-1 ring-blue-500"
                                      : "border-neutral-700"
                                  }`}
                                  title={img.name}
                                >
                                  <img
                                    src={thumb}
                                    alt={img.name}
                                    className="h-full w-full object-cover"
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: LIVE WYSIWYG SLIDE PREVIEW */}
            <div className="lg:col-span-5 flex flex-col bg-neutral-950 p-4 gap-3 min-h-0 overflow-y-auto">
              <div className="flex shrink-0 items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-300">
                  Live WYSIWYG Preview
                </span>
                <span className="font-mono text-[10px] text-neutral-400">
                  {previewSlides.length > 0
                    ? `Slide ${safePreviewIdx + 1} / ${previewSlides.length}`
                    : "No slides"}
                </span>
              </div>

              <div className="shrink-0 overflow-hidden rounded-xl border-2 border-blue-500/50 shadow-2xl">
                <SlideCanvas slide={currentPreviewSlide} mode="live" scale="monitor" />
              </div>

              <div className="shrink-0 text-[11px] text-neutral-400">
                Exact projection preview — reflects theme, font, colour, alignment, rich text, and
                background overrides in real time.
              </div>

              {/* B46: per-slide media & background panel, redesigned under the live preview */}
              {(effectiveMode === "slide" || effectiveMode === "presentation") &&
                editorSlide && (
                <div className="shrink-0 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/40">
                  <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900/60 px-3 py-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-300">
                      Media &amp; Background
                    </span>
                    <span className="font-mono text-[10px] text-neutral-500">Slide {safePreviewIdx + 1}</span>
                  </div>

                  <div className="space-y-4 p-3">
                    {/* Slide background */}
                    <section className="space-y-2">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                        Slide background
                      </div>
                      <div className="flex gap-0.5 rounded-lg border border-neutral-700/70 bg-neutral-950 p-0.5">
                        {([
                          ["none", "None"],
                          ["image", "Image"],
                          ["video", "Video"],
                        ] as const).map(([bk, lab]) => {
                          const active =
                            bk === "none"
                              ? !editorSlide.mediaKind && !editorSlide.mediaSrc
                              : editorSlide.mediaKind === bk;
                          return (
                            <button
                              key={bk}
                              type="button"
                              onClick={() => {
                                setCustomSlides((prev) =>
                                  prev.map((sl, idx) =>
                                    idx === safePreviewIdx
                                      ? bk === "none"
                                        ? { ...sl, mediaSrc: undefined, mediaKind: undefined, mediaRelativePath: undefined }
                                        : {
                                            ...sl,
                                            mediaKind: bk,
                                            mediaSrc: bk === (sl.mediaKind ?? "") ? sl.mediaSrc : undefined,
                                            mediaRelativePath: bk === (sl.mediaKind ?? "") ? sl.mediaRelativePath : undefined,
                                          }
                                      : sl
                                  )
                                );
                              }}
                              className={`flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                                active
                                  ? "bg-blue-600 text-white shadow-sm"
                                  : "text-neutral-400 hover:bg-neutral-800 hover:text-white"
                              }`}
                            >
                              {lab}
                            </button>
                          );
                        })}
                      </div>

                      {bgKindActive && editorSlide ? (
                        <div className="space-y-2">
                          <select
                            value={bgFromLibrary?.id ?? ""}
                            onChange={(e) => {
                              const asset = media.find((m) => m.id === e.target.value);
                              if (!asset) return;
                              setCustomSlides((prev) =>
                                prev.map((sl, idx) =>
                                  idx === safePreviewIdx
                                    ? {
                                        ...sl,
                                        mediaSrc: resolveMediaAssetUrl(asset, libraryPath),
                                        mediaRelativePath: asset.relativePath,
                                        mediaKind: asset.kind === "video" ? "video" : "image",
                                      }
                                    : sl
                                )
                              );
                            }}
                            className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-xs text-white outline-none transition focus:border-blue-500"
                          >
                            <option value="">Choose from media library…</option>
                            {media
                              .filter((m) =>
                                (editorSlide.mediaKind ?? "image") === "image" ? m.kind === "image" : m.kind === "video"
                              )
                              .map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                          </select>

                          {bgThumbAssets.length > 0 && (
                            <div className="flex gap-1.5 overflow-x-auto pb-1">
                              {bgThumbAssets.map((img) => {
                                const url = resolveMediaAssetUrl(img, libraryPath);
                                const thumb = resolveMediaThumbUrl(img, libraryPath) ?? url;
                                return (
                                  <button
                                    key={img.id}
                                    type="button"
                                    onClick={() =>
                                      setCustomSlides((prev) =>
                                        prev.map((sl, idx) =>
                                          idx === safePreviewIdx
                                            ? {
                                                ...sl,
                                                mediaSrc: url,
                                                mediaRelativePath: img.relativePath,
                                                mediaKind: img.kind === "video" ? "video" : "image",
                                              }
                                            : sl
                                        )
                                      )
                                    }
                                    className={`h-10 w-16 shrink-0 overflow-hidden rounded-md border transition ${
                                      editorSlide.mediaSrc === url
                                        ? "border-blue-500 ring-1 ring-blue-500"
                                        : "border-neutral-700 hover:border-neutral-500"
                                    }`}
                                    title={img.name}
                                  >
                                    <img src={thumb} alt={img.name} className="h-full w-full object-cover" />
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => setBgPathOpen((v) => !v)}
                            className="text-[10px] font-semibold text-blue-400 transition hover:text-blue-300"
                          >
                            {bgPathOpen ? "Hide custom path" : "Use a custom path or URL instead"}
                          </button>
                          {bgPathOpen && (
                            <input
                              value={bgFromLibrary ? "" : (editorSlide.mediaSrc ?? "")}
                              onChange={(e) =>
                                setCustomSlides((prev) =>
                                  prev.map((sl, idx) =>
                                    idx === safePreviewIdx
                                      ? { ...sl, mediaSrc: e.target.value, mediaRelativePath: undefined }
                                      : sl
                                  )
                                )
                              }
                              placeholder="Paste an image / video path or URL"
                              className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-xs text-white outline-none transition focus:border-blue-500"
                            />
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] leading-relaxed text-neutral-500">
                          No override yet. This slide follows the theme background.
                        </p>
                      )}
                    </section>

                    {/* Media beside text */}
                    <section className="space-y-2 border-t border-neutral-800 pt-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                        Media beside text
                      </div>
                      <div className="flex gap-0.5 rounded-lg border border-neutral-700/70 bg-neutral-950 p-0.5">
                        {([
                          ["none", "None"],
                          ["image", "Image"],
                          ["video", "Video"],
                        ] as const).map(([bk, lab]) => {
                          const active =
                            bk === "none"
                              ? !editorSlide.objectMediaKind && !editorSlide.objectMediaSrc
                              : editorSlide.objectMediaKind === bk;
                          return (
                            <button
                              key={bk}
                              type="button"
                              onClick={() => {
                                setCustomSlides((prev) =>
                                  prev.map((sl, idx) =>
                                    idx === safePreviewIdx
                                      ? bk === "none"
                                        ? {
                                            ...sl,
                                            objectMediaSrc: undefined,
                                            objectMediaKind: undefined,
                                            objectMediaRelativePath: undefined,
                                            objectMediaSide: undefined,
                                          }
                                        : {
                                            ...sl,
                                            objectMediaKind: bk,
                                            objectMediaSrc:
                                              (sl.objectMediaKind ?? "image") === bk ? sl.objectMediaSrc : undefined,
                                            objectMediaRelativePath:
                                              (sl.objectMediaKind ?? "image") === bk
                                                ? sl.objectMediaRelativePath
                                                : undefined,
                                            objectMediaSide: sl.objectMediaSide ?? "right",
                                          }
                                      : sl
                                  )
                                );
                              }}
                              className={`flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                                active
                                  ? "bg-blue-600 text-white shadow-sm"
                                  : "text-neutral-400 hover:bg-neutral-800 hover:text-white"
                              }`}
                            >
                              {lab}
                            </button>
                          );
                        })}
                      </div>

                      {objKindActive && editorSlide ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="w-14 shrink-0 text-[10px] font-semibold text-neutral-500">Position</span>
                            <div className="flex flex-1 gap-0.5 rounded-lg border border-neutral-700/70 bg-neutral-950 p-0.5">
                              {([
                                ["left", "Media left"],
                                ["right", "Media right"],
                              ] as const).map(([side, lab]) => (
                                <button
                                  key={side}
                                  type="button"
                                  onClick={() =>
                                    setCustomSlides((prev) =>
                                      prev.map((sl, idx) =>
                                        idx === safePreviewIdx ? { ...sl, objectMediaSide: side } : sl
                                      )
                                    )
                                  }
                                  className={`flex-1 rounded-md px-2 py-1 text-[10px] font-semibold transition ${
                                    (editorSlide.objectMediaSide ?? "right") === side
                                      ? "bg-blue-600 text-white shadow-sm"
                                      : "text-neutral-400 hover:bg-neutral-800 hover:text-white"
                                  }`}
                                >
                                  {lab}
                                </button>
                              ))}
                            </div>
                          </div>

                          <select
                            value={objFromLibrary?.id ?? ""}
                            onChange={(e) => {
                              const asset = media.find((m) => m.id === e.target.value);
                              if (!asset) return;
                              setCustomSlides((prev) =>
                                prev.map((sl, idx) =>
                                  idx === safePreviewIdx
                                    ? {
                                        ...sl,
                                        objectMediaSrc: resolveMediaAssetUrl(asset, libraryPath),
                                        objectMediaRelativePath: asset.relativePath,
                                        objectMediaKind: asset.kind === "video" ? "video" : "image",
                                      }
                                    : sl
                                )
                              );
                            }}
                            className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-xs text-white outline-none transition focus:border-blue-500"
                          >
                            <option value="">Choose from media library…</option>
                            {media
                              .filter((m) =>
                                (editorSlide.objectMediaKind ?? "image") === "image" ? m.kind === "image" : m.kind === "video"
                              )
                              .map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                          </select>

                          {objThumbAssets.length > 0 && (
                            <div className="flex gap-1.5 overflow-x-auto pb-1">
                              {objThumbAssets.map((img) => {
                                const url = resolveMediaAssetUrl(img, libraryPath);
                                const thumb = resolveMediaThumbUrl(img, libraryPath) ?? url;
                                return (
                                  <button
                                    key={img.id}
                                    type="button"
                                    onClick={() =>
                                      setCustomSlides((prev) =>
                                        prev.map((sl, idx) =>
                                          idx === safePreviewIdx
                                            ? {
                                                ...sl,
                                                objectMediaSrc: url,
                                                objectMediaRelativePath: img.relativePath,
                                                objectMediaKind: img.kind === "video" ? "video" : "image",
                                              }
                                            : sl
                                        )
                                      )
                                    }
                                    className={`h-10 w-16 shrink-0 overflow-hidden rounded-md border transition ${
                                      editorSlide.objectMediaSrc === url
                                        ? "border-blue-500 ring-1 ring-blue-500"
                                        : "border-neutral-700 hover:border-neutral-500"
                                    }`}
                                    title={img.name}
                                  >
                                    <img src={thumb} alt={img.name} className="h-full w-full object-cover" />
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => setObjPathOpen((v) => !v)}
                            className="text-[10px] font-semibold text-blue-400 transition hover:text-blue-300"
                          >
                            {objPathOpen ? "Hide custom path" : "Use a custom path or URL instead"}
                          </button>
                          {objPathOpen && (
                            <input
                              value={objFromLibrary ? "" : (editorSlide.objectMediaSrc ?? "")}
                              onChange={(e) =>
                                setCustomSlides((prev) =>
                                  prev.map((sl, idx) =>
                                    idx === safePreviewIdx
                                      ? { ...sl, objectMediaSrc: e.target.value, objectMediaRelativePath: undefined }
                                      : sl
                                  )
                                )
                              }
                              placeholder="Paste an image / video path or URL"
                              className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-xs text-white outline-none transition focus:border-blue-500"
                            />
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] leading-relaxed text-neutral-500">
                          Optional. The media sits beside the text and the text wraps around it.
                        </p>
                      )}
                    </section>
                  </div>
                </div>
              )}

              {/* Thumbnail Strip when multiple slides exist */}
              {previewSlides.length > 1 && (
                <div className="shrink-0 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                    Slides in this Item ({previewSlides.length})
                  </div>
                  <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {previewSlides.map((sl, idx) => (
                      <button
                        key={sl.id}
                        type="button"
                        onClick={() => setActiveSlideIdx(idx)}
                        className={`overflow-hidden rounded-lg border text-left transition ${
                          idx === safePreviewIdx
                            ? "border-blue-500 ring-2 ring-blue-500/40"
                            : "border-neutral-800 hover:border-neutral-600"
                        }`}
                      >
                        <SlideCanvas slide={sl} mode="live" scale="thumbnail" />
                        <div className="truncate bg-neutral-900 px-1.5 py-0.5 text-[10px] text-neutral-200">
                          {idx + 1}. {sl.label}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-neutral-800 bg-neutral-900 px-4 py-3 shrink-0">
          <div className="text-[11px] text-neutral-500">
            {isEditingExisting
              ? "Non-destructive edit: changes save only to this schedule item unless library sync is checked."
              : effectiveMode === "schedule"
              ? "Creates and activates the new service schedule immediately."
              : effectiveMode === "presentation" && !isEditingExisting
              ? "Save keeps the deck in the Presentation Library only. Save to Schedule also adds it to the active schedule."
              : effectiveMode === "song" && !isEditingExisting
              ? "Save keeps the song in the Song Library only. Save to Schedule also adds it to the active schedule."
              : "Adds this item straight to the active Service Schedule and loads it in Preview."}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-neutral-800 px-3.5 py-1.5 text-xs text-neutral-300 hover:bg-neutral-700"
            >
              Cancel
            </button>
            {effectiveMode === "presentation" && !isEditingExisting && (
              <button
                type="button"
                onClick={() => handleCommit(true)}
                title="Save to the Presentation Library only (nothing added to the schedule)"
                className="rounded-lg border border-blue-500/60 bg-blue-950/40 px-4 py-1.5 text-xs font-bold text-blue-200 hover:bg-blue-600 hover:text-white"
              >
                Save
              </button>
            )}
            {effectiveMode === "song" && !isEditingExisting && (
              <button
                type="button"
                onClick={() => handleCommit(true)}
                title="Save to the Song Library only (nothing added to the schedule)"
                className="rounded-lg border border-blue-500/60 bg-blue-950/40 px-4 py-1.5 text-xs font-bold text-blue-200 hover:bg-blue-600 hover:text-white"
              >
                Save
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCommit()}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
            >
              {effectiveMode === "schedule"
                ? "Create Schedule"
                : editScope === "library"
                ? "Save to Library"
                : isEditingExisting
                ? "Save Schedule Item"
                : effectiveMode === "presentation" || effectiveMode === "song"
                ? "Save to Schedule"
                : "Add to Schedule"}
            </button>
          </div>
        </div>
      </div>

      {/* B38: Save / Discard guard when leaving with unsaved editor content */}
      {confirmClose && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className="w-[340px] rounded-xl border border-neutral-700 bg-neutral-900 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-sm font-bold text-neutral-100">Unsaved work in this editor</h4>
            <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
              You clicked outside the editor. Save before leaving, or discard your changes.
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="rounded-lg bg-neutral-800 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-700"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClose(false);
                  onClose();
                }}
                className="rounded-lg bg-red-900/70 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-800"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClose(false);
                  if (
                    (effectiveMode === "presentation" || effectiveMode === "song") &&
                    !isEditingExisting
                  ) {
                    handleCommit(true);
                  } else {
                    handleCommit();
                  }
                }}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
