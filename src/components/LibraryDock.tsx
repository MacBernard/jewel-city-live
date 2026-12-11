import React, { useEffect, useMemo, useState, useRef } from "react";
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Languages,
  Mic,
  Music,
  Palette,
  Plus,
  Presentation,
  Search,
  Send,
  Timer,
  Trash2,
  Upload,
} from "lucide-react";
import {
  AlertBanner,
  AuditLogEntry,
  DetectedVerseHistoryItem,
  DragItemPayload,
  MediaAsset,
  RawBibleBook,
  ScheduleItem,
  ScriptureRef,
  SermonArchive,
  ServiceType,
  Song,
  StageNote,
  CountdownDisplay,
  StageTimer,
  ThemeAssignments,
  ThemeConfig,
  PresentationDeck,
} from "../types/domain";
import { countdownReadout } from "../lib/countdown";
import { bibleStore } from "../lib/bibleStore";
import {
  ApiBibleDownloadProgress,
  downloadFullApiBible,
  listAvailableApiBibles,
  loadApiBibleKey,
  matchApiBiblesToCatalog,
  saveApiBibleKey,
} from "../lib/apiBibleClient";
import { CANONICAL_BOOKS, formatReferenceLabel, parseScriptureReference } from "../lib/bibleParser";
import { computeArrowVerseSelection } from "../lib/verseNav";
import { passB2SemanticIndex } from "../lib/pipeline/passB2Semantic";
import { AudioSignalTelemetry } from "../lib/pipeline/audioCapture";
import { PipelineSettings, WhisperModelId } from "../lib/pipeline/pipelineSettings";
import { WebTabView } from "./WebTabView";
import { LexiconView } from "./LexiconView";
import { SlideCanvas } from "./SlideCanvas";
import { WebLink } from "../lib/webLinks";
import { ApiKeyValidationResult } from "../lib/pipeline/apiKeyValidator";
import { ModelDownloadProgress, WhisperModelStatus } from "../lib/tauriBridge";
import { PipelinePanel } from "./PipelinePanel";
import { MediaLibraryView } from "./MediaLibraryView";
import { LyricFollowMode } from "./AgenticPanel";
import { ThemeEditorModal } from "./ThemeEditorModal";
import type { SavedDeck } from "../lib/agentic/sermonToSlides";
import { useCopyMenu } from "./CopyMenu";
import { PresentationPanel } from "./PresentationPanel";
import { TranscriptHistoryPanel } from "./TranscriptHistoryPanel";
import {
  autocompleteBibleBook,
  INITIAL_QUICK_FIND_STATE,
  QuickFindState,
} from "../lib/quickFind";
import { QuickFindBar } from "./QuickFindBar";

/** B34: live theme preview — sample slides rendered with the theme's own rules per item type. */
const THEME_PREVIEW_SAMPLES: { kind: "scripture" | "song" | "slide" | "announcement"; typeLabel: string; label?: string; heading?: string; body: string; footer?: string }[] = [
  {
    kind: "scripture",
    typeLabel: "Scripture",
    label: "John 3:16 (KJV)",
    heading: "For God So Loved the World",
    body: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.",
    footer: "John 3:16 (KJV)",
  },
  {
    kind: "song",
    typeLabel: "Song",
    label: "Chorus",
    body: "Blessed be Your name\nIn the land that is plentiful\nYour name will be praised",
    footer: "Blessed Be Your Name",
  },
  {
    kind: "slide",
    typeLabel: "Slide",
    heading: "Welcome to Jewel City",
    body: "We are glad you came. God bless you.",
    footer: "Jewel City Church",
  },
  {
    kind: "announcement",
    typeLabel: "Announcement",
    heading: "Midweek Service",
    body: "Wednesday 5:30 PM · Main Auditorium",
    footer: "Jewel City Church",
  },
];

export type DockTab =
  | "scripture"
  | "songs"
  | "media"
  | "web"
  | "lexicon"
  | "themes"
  | "alerts"
  | "pipeline"
  | "transcripts"
  | "presentation";

interface LibraryDockProps {
  // B23 WEB tab
  webLinks: WebLink[];
  onSaveWebLink: (link: WebLink) => void;
  onDeleteWebLink: (id: string) => void;
  onAddWebToSchedule: (link: { name: string; url: string }) => void;
  onOpenWebInBrowser: (url: string) => void;
  activeTab: DockTab;
  onTabChange: (tab: DockTab) => void;
  kjvReady: boolean;
  translation: string;
  onTranslationChange: (code: string) => void;
  songs: Song[];
  media: MediaAsset[];
  libraryPath: string | null;
  themes: ThemeConfig[];
  activeThemeId: string;
  themeAssignments: ThemeAssignments;
  onUpdateThemeAssignments: (next: ThemeAssignments) => void;
  quickFindFocusTrigger: number;
  congregationAlert: AlertBanner | null;
  stageNote: StageNote | null;
  stageTimer: StageTimer | null;
  countdownDisplay: CountdownDisplay;
  auditLog: AuditLogEntry[];
  pipelineSettings: PipelineSettings;
  onUpdatePipelineSettings: (next: PipelineSettings) => void;
  geminiValidation: ApiKeyValidationResult;
  deepgramValidation: ApiKeyValidationResult;
  onSaveAndValidateGeminiKey: (key: string) => Promise<ApiKeyValidationResult>;
  onSaveAndValidateDeepgramKey: (key: string) => Promise<ApiKeyValidationResult>;
  pipelineStatusMsg: string;
  activeEngineLabel: string;
  telemetry: AudioSignalTelemetry;
  onSimulateTranscript: (text: string) => void;
  evaluationWindowText: string;
  onClearEvaluationWindow: () => void;
  whisperModels: WhisperModelStatus[];
  downloadingModelId: WhisperModelId | null;
  whisperDownloadProgress: ModelDownloadProgress | null;
  onDownloadWhisperModel: (modelId: WhisperModelId) => Promise<void>;
  isListening: boolean;
  previewSongId?: string;
  /** B35: when the operator clicks a scripture item on the schedule, OperatorDeck bumps this so the
   *  Scripture tab traces to the exact book/chapter/verse range that item holds. */
  scriptureFocusRequest?: { ref: ScriptureRef; nonce: number } | null;
  /** B36: when the operator clicks a song item on the schedule, OperatorDeck bumps this so the
   *  Songs tab selects + scrolls to that song in the library list. */
  songFocusRequest?: { songId: string; nonce: number } | null;
  onPreviewScripture: (ref: ScriptureRef) => void;
  onGoLiveScripture: (ref: ScriptureRef) => void;
  onAddScriptureToSchedule: (ref: ScriptureRef) => void;
  onPreviewSong: (song: Song) => void;
  onGoLiveSong: (song: Song) => void;
  onAddSongToSchedule: (song: Song) => void;
  onSaveSong: (song: Song) => void;
  onDeleteSong: (id: string) => void;
  onAddMedia: (asset: MediaAsset) => void;
  onUpdateMediaAsset: (asset: MediaAsset) => void;
  onReplaceAllMedia: (assets: MediaAsset[]) => void;
  onDeleteMedia: (id: string) => void;
  onPreviewMedia: (asset: MediaAsset) => void;
  onGoLiveMedia: (asset: MediaAsset) => void;
  onAddMediaToSchedule: (asset: MediaAsset) => void;
  onSelectDefaultTheme: (id: string) => void;
  onUpdateTheme: (theme: ThemeConfig) => void;
  onSetCongregationAlert: (alert: AlertBanner | null) => void;
  onSetStageNote: (note: StageNote | null) => void;
  onSetStageTimer: (timer: StageTimer | null) => void;
  onSetCountdownDisplay: (display: CountdownDisplay) => void;
  // Phase 3 Agentic Studio props
  activeServiceType: ServiceType;
  lyricFollowMode: LyricFollowMode;
  onLyricFollowModeChange: (m: LyricFollowMode) => void;
  voiceCommandsEnabled: boolean;
  onVoiceCommandsEnabledChange: (v: boolean) => void;
  voiceRequireWake: boolean;
  onVoiceRequireWakeChange: (v: boolean) => void;
  voiceCommandLog: { id: string; time: string; label: string; phrase: string }[];
  sessionTranscriptText: string;
  sessionProjectedRefs: string[];
  sessionDetectedVerses: DetectedVerseHistoryItem[];
  sermonArchives: SermonArchive[];
  onSaveArchive: (archive: SermonArchive) => void;
  onDeleteArchive: (id: string) => void;
  onAddItemsToSchedule: (items: ScheduleItem[]) => void;
  presentations: SavedDeck[];
  onSavePresentation: (deck: SavedDeck) => void;
  onDeletePresentation: (id: string) => void;
  /** B37: custom-built presentation decks saved in the Presentation Library. */
  customPresentations: PresentationDeck[];
  onAddDeckToSchedule: (deck: PresentationDeck) => void;
  onEditDeckMaster: (deck: PresentationDeck) => void;
  onDeleteCustomDeck: (id: string) => void;
  transcriptHistoryVersion?: number;
}

export const LibraryDock: React.FC<LibraryDockProps> = ({
  activeTab,
  webLinks,
  onSaveWebLink,
  onDeleteWebLink,
  onAddWebToSchedule,
  onOpenWebInBrowser,
  onTabChange,
  kjvReady,
  translation,
  onTranslationChange,
  songs,
  media,
  libraryPath,
  themes,
  activeThemeId,
  themeAssignments,
  onUpdateThemeAssignments,
  quickFindFocusTrigger,
  congregationAlert,
  stageNote,
  stageTimer,
  countdownDisplay,
  auditLog,
  pipelineSettings,
  onUpdatePipelineSettings,
  geminiValidation,
  deepgramValidation,
  onSaveAndValidateGeminiKey,
  onSaveAndValidateDeepgramKey,
  pipelineStatusMsg,
  activeEngineLabel,
  telemetry,
  onSimulateTranscript,
  evaluationWindowText,
  onClearEvaluationWindow,
  whisperModels,
  downloadingModelId,
  whisperDownloadProgress,
  onDownloadWhisperModel,
  isListening,
  previewSongId,
  scriptureFocusRequest,
  songFocusRequest,
  onPreviewScripture,
  onGoLiveScripture,
  onAddScriptureToSchedule,
  onPreviewSong,
  onGoLiveSong,
  onAddSongToSchedule,
  onSaveSong,
  onDeleteSong,
  onAddMedia,
  onUpdateMediaAsset,
  onReplaceAllMedia,
  onDeleteMedia,
  onPreviewMedia,
  onGoLiveMedia,
  onAddMediaToSchedule,
  onSelectDefaultTheme,
  onUpdateTheme,
  onSetCongregationAlert,
  onSetStageNote,
  onSetStageTimer,
  onSetCountdownDisplay,
  sermonArchives,
  onAddItemsToSchedule,
  presentations,
  onSavePresentation,
  onDeletePresentation,
  customPresentations,
  onAddDeckToSchedule,
  onEditDeckMaster,
  onDeleteCustomDeck,
  transcriptHistoryVersion,
}) => {
  // Scripture browser state (Mouse picker + EasyWorship Quick-Find synced to one engine)
  const [selectedBook, setSelectedBook] = useState("John");
  const [selectedChapter, setSelectedChapter] = useState(3);
  const [verseStart, setVerseStart] = useState(16);
  const [verseEnd, setVerseEnd] = useState(16);
  // B35: trace to a schedule scripture item (click on schedule -> Scripture tab follows it)
  useEffect(() => {
    if (!scriptureFocusRequest) return;
    const ref = scriptureFocusRequest.ref;
    setSelectionDeselected(false);
    setSelectedBook(ref.book);
    setSelectedChapter(ref.chapter);
    setVerseStart(ref.verseStart);
    setVerseEnd(ref.verseEnd);
    setVerseCursor(ref.verseStart);
    verseAnchorRef.current = ref.verseStart;
  }, [scriptureFocusRequest]);

  // B35: keep the open book visible + highlighted like the chapter
  useEffect(() => {
    bookButtonRefs.current[selectedBook]?.scrollIntoView({ block: "nearest" });
  }, [selectedBook]);

  // B36: whenever the selection jumps (schedule trace, typed reference, search hit), bring the
  // start verse into view so it is never hidden below the fold.
  useEffect(() => {
    verseButtonRefs.current[verseStart]?.scrollIntoView({ block: "nearest" });
  }, [selectedBook, selectedChapter, verseStart]);

  // B36: trace to a schedule song item (click on schedule -> Songs tab selects + scrolls to it)
  useEffect(() => {
    if (!songFocusRequest) return;
    setSongQuery("");
    const t = window.setTimeout(() => {
      songRowRefs.current[songFocusRequest.songId]?.scrollIntoView({ block: "nearest" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [songFocusRequest]);

  // B35: reset the verse cursor when the operator lands on a different chapter
  useEffect(() => {
    setVerseCursor(verseStart);
    verseAnchorRef.current = verseStart;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBook, selectedChapter]);

  // B35: keyboard verse navigation (EasyWorship-style arrows + Shift+arrows)
  const [verseCursor, setVerseCursor] = useState(16);
  // B37 follow-up (Benedict): clearing Quick-Find removes the blue selection highlights
  // ONLY. The browsed book, its chapters and verses stay populated on screen; the next
  // search spans the whole Bible with no boost until a new selection is made.
  const [selectionDeselected, setSelectionDeselected] = useState(false);
  const boostBook = selectionDeselected ? "" : selectedBook;
  const verseAnchorRef = useRef<number | null>(null);
  const verseButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const bookButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const songRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // B36: two-step inline delete confirmation (first click arms, second click deletes, 4s auto-reset)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmDeleteTimerRef = useRef<number | null>(null);
  const armOrConfirmDelete = (id: string, doDelete: () => void) => {
    if (confirmDeleteId === id) {
      setConfirmDeleteId(null);
      doDelete();
      return;
    }
    setConfirmDeleteId(id);
    if (confirmDeleteTimerRef.current) window.clearTimeout(confirmDeleteTimerRef.current);
    confirmDeleteTimerRef.current = window.setTimeout(() => setConfirmDeleteId(null), 4000);
  };
  const [quickFind, setQuickFind] = useState<QuickFindState>({ ...INITIAL_QUICK_FIND_STATE });
  const [searchAllTranslations, setSearchAllTranslations] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [themeDraft, setThemeDraft] = useState<ThemeConfig | null>(null);
  const [themeDraftKind, setThemeDraftKind] = useState<"scripture" | "song" | "slide" | "announcement">("scripture");

  const openThemeEditor = () => {
    if (!activeTheme) return;
    setThemeDraft(JSON.parse(JSON.stringify(activeTheme)) as ThemeConfig);
    setThemeDraftKind("scripture");
    setThemeModalOpen(true);
  };

  const copyMenu = useCopyMenu();

  const startLibraryDrag = (e: React.DragEvent, payload: DragItemPayload) => {
    const serialized = JSON.stringify(payload);
    e.dataTransfer.setData("application/x-jcl-drag", serialized);
    e.dataTransfer.setData("text/plain", serialized);
    e.dataTransfer.effectAllowed = "copy";
  };
  const [showTranslationManager, setShowTranslationManager] = useState(false);
  const [translationsBarCollapsed, setTranslationsBarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("jcl_v1_scripture_tr_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggleTranslationsBar = () => {
    setTranslationsBarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("jcl_v1_scripture_tr_collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      if (next) setShowTranslationManager(false);
      return next;
    });
  };
  const [apiBibleKey, setApiBibleKey] = useState(() => loadApiBibleKey());
  const [apiStatusMsg, setApiStatusMsg] = useState<string | null>(null);
  const [translationMsg, setTranslationMsg] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<ApiBibleDownloadProgress | null>(null);
  const [catalogVersion, setCatalogVersion] = useState(0);

  // Sync API.Bible catalog automatically if a key is already configured in local settings
  useEffect(() => {
    const key = loadApiBibleKey();
    setApiBibleKey(key);
    if (!key.trim()) return;
    let cancelled = false;
    void listAvailableApiBibles(key)
      .then((bibles) => {
        if (cancelled) return;
        const matches = matchApiBiblesToCatalog(bibles);
        bibleStore.applyApiBibleCatalog(matches, true);
        setCatalogVersion((v) => v + 1);
      })
      .catch(() => {
        // Offline or unreachable — bundled & cached translations keep working seamlessly
      });
    return () => {
      cancelled = true;
    };
  }, [showTranslationManager]);

  // Song library state
  const [songQuery, setSongQuery] = useState("");
  const [editingSong, setEditingSong] = useState<{
    id?: string;
    title: string;
    author: string;
    copyright: string;
    lyricsText: string;
    /** B39: the theme this song carries; "" = follows the Themes tab default. Saved to this song only. */
    themeId: string;
  } | null>(null);

  // B38: Escape closes the song editor popup without saving.
  useEffect(() => {
    if (!editingSong) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEditingSong(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingSong]);

  // Alerts & stage state
  const [alertInput, setAlertInput] = useState("");
  const [alertSeverity, setAlertSeverity] = useState<"urgent" | "info">("urgent");
  const [stageNoteInput, setStageNoteInput] = useState("");
  const [timerMinutes, setTimerMinutes] = useState(35);
  const [timerLabel, setTimerLabel] = useState("Sermon Time");
  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  const stageTimerReadout =
    stageTimer && stageTimer.running ? countdownReadout(stageTimer.targetEpochMs, tickNow) : null;

  const translations = useMemo(() => {
    void kjvReady;
    void catalogVersion;
    return bibleStore.listTranslations();
  }, [kjvReady, catalogVersion]);

  const fullCatalog = useMemo(() => {
    void kjvReady;
    void catalogVersion;
    return bibleStore.listCatalog();
  }, [kjvReady, catalogVersion]);

  const chapterCount =
    kjvReady && selectedBook ? bibleStore.getChapterCount(selectedBook, translation) : 0;
  const chapterVerses = useMemo(
    () =>
      kjvReady && selectedBook
        ? bibleStore.getChapterVerses(selectedBook, selectedChapter, translation)
        : [],
    [kjvReady, selectedBook, selectedChapter, translation]
  );

  const rawQuickFindQuery = quickFind.stage === "book" ? quickFind.bookInput.trim() : "";

  const parsedQuickScripture = useMemo(
    () => (rawQuickFindQuery ? parseScriptureReference(rawQuickFindQuery) : null),
    [rawQuickFindQuery]
  );

  const scriptureSearchHits = useMemo(() => {
    if (!kjvReady || quickFind.stage !== "book" || rawQuickFindQuery.length < 2) return [];
    if (parsedQuickScripture || autocompleteBibleBook(rawQuickFindQuery)) return [];
    return passB2SemanticIndex.searchVersesConceptBoosted(rawQuickFindQuery, {
      preferredBook: boostBook,
      translationCode: translation,
      searchAllTranslations,
      limit: 40,
    });
  }, [
    kjvReady,
    quickFind.stage,
    rawQuickFindQuery,
    parsedQuickScripture,
    boostBook,
    translation,
    searchAllTranslations,
  ]);

  const filteredSongs = useMemo(() => {
    const q = songQuery.trim().toLowerCase();
    if (!q) return songs;
    return songs.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.author.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q)) ||
        s.sections.some((sec) => sec.lines.toLowerCase().includes(q))
    );
  }, [songs, songQuery]);

  const activeTheme = themes.find((t) => t.id === activeThemeId) ?? themes[0];

  const handleImportTranslationPack = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetCode?: string
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as RawBibleBook[];
      if (!Array.isArray(parsed) || !parsed[0]?.chapters) {
        setTranslationMsg("Invalid JSON format. Expected array of books with chapters[][].");
        return;
      }
      const code = (targetCode ?? file.name.replace(/\.json$/i, "")).toUpperCase().slice(0, 8);
      const existing = fullCatalog.find((c) => c.code === code);
      await bibleStore.registerAndCacheTranslation(
        existing
          ? { ...existing, source: "local_pack", installed: true }
          : {
              code,
              name: `${code} (Imported Local Pack)`,
              language: "en",
              languageLabel: "Custom",
              group: "recommended",
              source: "local_pack",
              copyright: "Church-provided local pack",
              rightsNote: "Loaded locally from church JSON pack.",
              bundled: false,
              installed: true,
              availabilityStatus: "downloaded",
            },
        parsed
      );
      setCatalogVersion((v) => v + 1);
      onTranslationChange(code);
      setTranslationMsg(`Loaded & cached ${code} (${parsed.length} books) offline.`);
    } catch {
      setTranslationMsg("Could not parse Bible JSON file.");
    }
    e.target.value = "";
  };

  const handleDownloadApiTranslation = async (code: string) => {
    const upper = code.toUpperCase();
    const key = (apiBibleKey || loadApiBibleKey()).trim();
    if (!key) {
      setShowTranslationManager(true);
      setApiStatusMsg(`Enter your API.Bible key below to download and cache ${upper}.`);
      return;
    }

    let meta = bibleStore.listCatalog().find((c) => c.code === upper);
    if (!meta) return;

    try {
      // If catalog hasn't been synced yet for this key, query /v1/bibles first
      if (!meta.apiBibleId) {
        setTranslationMsg(`Querying API.Bible catalog for ${upper}...`);
        const entries = await listAvailableApiBibles(key);
        const matches = matchApiBiblesToCatalog(entries);
        bibleStore.applyApiBibleCatalog(matches, true);
        setCatalogVersion((v) => v + 1);
        meta = bibleStore.listCatalog().find((c) => c.code === upper);
      }

      if (!meta?.apiBibleId) {
        setShowTranslationManager(true);
        setTranslationMsg(
          meta?.followUpNote ||
            `${upper} is not enabled on your API.Bible key. Enable it in your API.Bible dashboard or import a local JSON pack.`
        );
        return;
      }

      setTranslationMsg(`Downloading ${upper} from API.Bible for offline caching...`);
      const books = await downloadFullApiBible(key, meta.apiBibleId, upper, (prog) => {
        setDownloadProgress(prog);
      });
      await bibleStore.registerAndCacheTranslation(
        { ...meta, source: "licensed_api", installed: true, availabilityStatus: "downloaded" },
        books
      );
      setDownloadProgress(null);
      setCatalogVersion((v) => v + 1);
      onTranslationChange(upper);
      setTranslationMsg(
        `Downloaded & cached ${upper} (${books.length} books) locally — now works 100% offline!`
      );
    } catch (err) {
      setDownloadProgress(null);
      setTranslationMsg(
        err instanceof Error ? err.message : `Failed to download ${upper} from API.Bible.`
      );
    }
  };

  const handleSelectTranslationFromDropdown = (code: string) => {
    const upper = code.toUpperCase();
    if (bibleStore.isInstalled(upper)) {
      onTranslationChange(upper);
      return;
    }
    void handleDownloadApiTranslation(upper);
  };

  const handleTestApiBible = async () => {
    saveApiBibleKey(apiBibleKey);
    if (!apiBibleKey.trim()) {
      bibleStore.applyApiBibleCatalog({}, false);
      setCatalogVersion((v) => v + 1);
      setApiStatusMsg("API.Bible key cleared. Bundled & cached translations remain offline.");
      return;
    }
    setApiStatusMsg("Querying API.Bible catalog (/v1/bibles)...");
    try {
      const bibles = await listAvailableApiBibles(apiBibleKey);
      const matches = matchApiBiblesToCatalog(bibles);
      bibleStore.applyApiBibleCatalog(matches, true);
      setCatalogVersion((v) => v + 1);
      const matchedCodes = Object.keys(matches);
      setApiStatusMsg(
        `Connected! ${bibles.length} Bibles accessible on key • Matched ${matchedCodes.length}/14 licensed titles (${matchedCodes.join(", ") || "none"}). Select any ready translation to download & cache offline.`
      );
    } catch (err) {
      setApiStatusMsg(err instanceof Error ? err.message : "Connection failed.");
    }
  };

  const handleSaveSongForm = () => {
    if (!editingSong || !editingSong.title.trim()) return;
    const rawBlocks = editingSong.lyricsText
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);

    const sections =
      rawBlocks.length > 0
        ? rawBlocks.map((block, idx) => {
            const lines = block.split("\n");
            const firstLine = lines[0].trim();
            if (/^\[.+\]$/.test(firstLine) && lines.length > 1) {
              return {
                id: `sec-${idx}-${Date.now()}`,
                label: firstLine.slice(1, -1),
                lines: lines.slice(1).join("\n"),
              };
            }
            return {
              id: `sec-${idx}-${Date.now()}`,
              label: `Slide ${idx + 1}`,
              lines: block,
            };
          })
        : [{ id: `sec-0-${Date.now()}`, label: "Verse 1", lines: "" }];

    onSaveSong({
      id: editingSong.id ?? `song-${crypto.randomUUID()}`,
      title: editingSong.title.trim(),
      author: editingSong.author.trim() || "Unknown",
      copyright: editingSong.copyright.trim() || "Jewel City Church Library",
      tags: ["worship"],
      themeId: editingSong.themeId || undefined,
      sections,
      updatedAt: new Date().toISOString(),
    });
    setEditingSong(null);
  };

  // B35 tab order (Benedict): Songs first, then Scripture, Presentation, Media, Web, Themes; the rest follow.
  const tabs: { id: DockTab; label: string; icon: React.ReactNode }[] = [
    { id: "songs", label: `Songs (${songs.length})`, icon: <Music className="h-3.5 w-3.5" /> },
    { id: "scripture", label: "Scripture", icon: <BookOpen className="h-3.5 w-3.5" /> },
    { id: "presentation", label: "Presentation", icon: <Presentation className="h-3.5 w-3.5" /> },
    { id: "media", label: `Media (${media.length})`, icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: "web", label: "Web", icon: <Globe className="h-3.5 w-3.5" /> },
    { id: "themes", label: "Themes", icon: <Palette className="h-3.5 w-3.5" /> },
    { id: "lexicon", label: "Lexicon", icon: <Languages className="h-3.5 w-3.5" /> },
    { id: "alerts", label: "Alerts & Stage", icon: <AlertTriangle className="h-3.5 w-3.5" /> },
    { id: "pipeline", label: "AI Pipeline", icon: <Mic className="h-3.5 w-3.5" /> },
    { id: "transcripts", label: "Transcripts", icon: <FileText className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="flex h-full flex-col bg-neutral-950 border-t border-neutral-800 overflow-hidden">
      {/* Tab Header — compact wrap-safe so all 7 labels (incl. Agentic Studio) never truncate at 1366x768 or half-screen */}
      <div className="flex flex-nowrap items-center gap-x-0.5 border-b border-neutral-800 bg-neutral-900/70 px-1.5 shrink-0 overflow-x-auto overflow-y-hidden [&::-webkit-scrollbar]:h-1 [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:bg-neutral-800 [&::-webkit-scrollbar-track]:bg-transparent">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={`flex shrink-0 items-center gap-1 border-b-2 px-2 py-1.5 text-[11px] font-medium transition whitespace-nowrap ${
              activeTab === tab.id
                ? "border-blue-500 text-blue-300 bg-neutral-950/60"
                : "border-transparent text-neutral-400 hover:text-neutral-200"
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-hidden p-2.5 min-w-0">
        {/* === SCRIPTURE TAB === */}
        {activeTab === "scripture" && (
          <div className="flex h-full flex-col gap-1.5 min-w-0 overflow-hidden">
            {/* Row 1: Full-width Quick-Find Bar (never collides with translation selector) */}
            <div className="flex items-center gap-1.5 min-w-0 shrink-0">
              <div className="flex-1 min-w-0">
                <QuickFindBar
                  state={quickFind}
                  onStateChange={setQuickFind}
                  translation={translation}
                  kjvReady={kjvReady}
                  focusTrigger={quickFindFocusTrigger}
                  compact
                  placeholder='Quick-Find: "gen" ␣ "1" ␣ "26" ↵  •  or keyword'
                  onClear={() => {
                    // Clearing the search (X or Escape) removes the blue selection
                    // highlights only; the book/chapter/verse lists stay as they are.
                    setSelectionDeselected(true);
                    verseAnchorRef.current = null;
                  }}
                  onSelectionSync={(ref) => {
                    setSelectionDeselected(false);
                    setSelectedBook(ref.book);
                    setSelectedChapter(ref.chapter);
                    setVerseStart(ref.verseStart);
                    setVerseEnd(ref.verseEnd);
                    onPreviewScripture({ ...ref, translation });
                  }}
                  onGoLive={(ref) => {
                    setSelectionDeselected(false);
                    setSelectedBook(ref.book);
                    setSelectedChapter(ref.chapter);
                    setVerseStart(ref.verseStart);
                    setVerseEnd(ref.verseEnd);
                    onGoLiveScripture({ ...ref, translation });
                  }}
                  onFreeTextEnter={(txt) => {
                    const parsed = parseScriptureReference(txt);
                    if (parsed) {
                      setSelectionDeselected(false);
                      onGoLiveScripture({ ...parsed, translation });
                    }
                  }}
                />
              </div>
              <button
                type="button"
                onClick={toggleTranslationsBar}
                title={
                  translationsBarCollapsed
                    ? "Expand Translations toolbar"
                    : "Minimize Translations toolbar for more picker space"
                }
                className="flex shrink-0 items-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] font-medium text-neutral-300 hover:border-blue-500/50 hover:text-white"
              >
                <Globe className="h-3.5 w-3.5 text-blue-400" />
                <span className="font-mono font-semibold text-blue-300">{translation}</span>
                {translationsBarCollapsed ? (
                  <ChevronDown className="h-3 w-3 text-neutral-400" />
                ) : (
                  <ChevronUp className="h-3 w-3 text-neutral-400" />
                )}
              </button>
            </div>

            {/* Row 2: Dedicated Collapsible Translations Toolbar */}
            {!translationsBarCollapsed && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-neutral-800/80 bg-neutral-900/40 px-2 py-1.5 min-w-0 shrink-0">
                <select
                  value={translation}
                  onChange={(e) => handleSelectTranslationFromDropdown(e.target.value)}
                  disabled={downloadProgress !== null}
                  title="Switch active Bible translation (Shortcut: T). Selecting an API.Bible translation downloads & caches it offline."
                  className="min-w-[150px] flex-1 max-w-sm rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-blue-300 focus:border-blue-500 focus:outline-none disabled:opacity-60"
                >
                  <optgroup label={`Offline Ready (${translations.length})`}>
                    {translations.map((t) => (
                      <option key={t.code} value={t.code}>
                        {t.code} — {t.name}
                      </option>
                    ))}
                  </optgroup>
                  {fullCatalog.some(
                    (c) =>
                      !c.installed &&
                      bibleStore.getStatus(c.code, Boolean(apiBibleKey.trim())) ===
                        "ready_to_download"
                  ) && (
                    <optgroup label="API.Bible — Click to Download & Cache">
                      {fullCatalog
                        .filter(
                          (c) =>
                            !c.installed &&
                            bibleStore.getStatus(c.code, Boolean(apiBibleKey.trim())) ===
                              "ready_to_download"
                        )
                        .map((c) => (
                          <option key={c.code} value={c.code}>
                            ⬇ {c.code} — {c.name} (Download)
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>

                <label className="flex shrink-0 items-center gap-1 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={searchAllTranslations}
                    onChange={(e) => setSearchAllTranslations(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Search All ({translations.length})</span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowTranslationManager((v) => !v)}
                  className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    showTranslationManager
                      ? "border-blue-500 bg-blue-950/40 text-blue-300"
                      : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-blue-500/50 hover:text-white"
                  }`}
                >
                  <Globe className="h-3 w-3" />
                  <span>
                    Manage ({translations.length}/{fullCatalog.length})
                  </span>
                </button>

                <span className="ml-auto hidden lg:inline text-[10px] text-neutral-500">
                  {kjvReady ? `${translation} Offline Ready` : "Loading Bibles..."}
                </span>
              </div>
            )}

            {downloadProgress && (
              <div className="rounded-lg border border-blue-500/50 bg-blue-950/40 px-3 py-1.5 text-[11px] text-neutral-100 space-y-1">
                <div className="flex items-center justify-between">
                  <span>
                    Caching <strong>{downloadProgress.code}</strong> offline —{" "}
                    {downloadProgress.currentBook}
                  </span>
                  <span className="font-mono text-blue-300">
                    {downloadProgress.completedChapters}/{downloadProgress.totalChapters} ch (
                    {Math.round(
                      (downloadProgress.completedChapters /
                        Math.max(1, downloadProgress.totalChapters)) *
                        100
                    )}
                    %)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                  <div
                    className="h-full bg-blue-600 transition-all"
                    style={{
                      width: `${Math.round(
                        (downloadProgress.completedChapters /
                          Math.max(1, downloadProgress.totalChapters)) *
                          100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {translationMsg && (
              <div className="text-[11px] text-blue-300">{translationMsg}</div>
            )}

            {/* === 18-TRANSLATION JEWEL CITY MANAGER (English + Hausa/Yoruba/Igbo/Pidgin + Recommended) === */}
            {showTranslationManager ? (
              <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-2.5">
                  <div>
                    <div className="text-xs font-semibold text-blue-300">
                      Jewel City Church Translation Set (PRD v1.1 Locked)
                    </div>
                    <div className="text-[11px] text-neutral-400">
                      Press <kbd className="rounded bg-neutral-800 px-1 text-neutral-200">T</kbd> anytime to switch live scripture across installed versions.
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-blue-400" />
                    <input
                      type="password"
                      value={apiBibleKey}
                      onChange={(e) => setApiBibleKey(e.target.value)}
                      placeholder="API.Bible key (local settings only)"
                      className="w-48 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleTestApiBible()}
                      className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Save &amp; Test
                    </button>
                  </div>
                </div>
                {apiStatusMsg && <div className="text-[11px] text-blue-300">{apiStatusMsg}</div>}

                {(
                  [
                    { id: "confirmed_nigerian", label: "Nigerian Languages (Hausa, Yoruba, Igbo, Pidgin)" },
                    { id: "confirmed_english", label: "Confirmed English Translations (Church Set)" },
                    { id: "recommended", label: "Recommended Additions" },
                  ] as const
                ).map((grp) => (
                  <div key={grp.id} className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                      {grp.label}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                      {fullCatalog
                        .filter((c) => c.group === grp.id)
                        .map((item) => {
                          const status = bibleStore.getStatus(item.code, Boolean(apiBibleKey.trim()));
                          const isDownloadingThis = downloadProgress?.code === item.code;
                          return (
                            <div
                              key={item.code}
                              className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                                status === "bundled" || status === "downloaded"
                                  ? "border-emerald-700/50 bg-emerald-950/20"
                                  : status === "ready_to_download"
                                  ? "border-blue-500/40 bg-blue-950/30"
                                  : status === "unavailable"
                                  ? "border-neutral-800/80 bg-neutral-950/50 opacity-85"
                                  : "border-neutral-800 bg-neutral-950/70"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="font-bold text-neutral-100">{item.code}</span>
                                  <span className="rounded bg-neutral-800 px-1 py-0.2 text-[9px] text-neutral-300">
                                    {item.languageLabel}
                                  </span>
                                  {status === "bundled" && (
                                    <span className="rounded bg-emerald-900/70 px-1 py-0.2 text-[9px] font-semibold text-emerald-300">
                                      BUNDLED
                                    </span>
                                  )}
                                  {status === "downloaded" && (
                                    <span className="rounded bg-teal-900/70 px-1 py-0.2 text-[9px] font-semibold text-teal-200">
                                      DOWNLOADED
                                    </span>
                                  )}
                                  {status === "ready_to_download" && (
                                    <span className="rounded bg-blue-950/50 px-1 py-0.2 text-[9px] font-semibold text-blue-300">
                                      API.BIBLE READY
                                    </span>
                                  )}
                                  {status === "needs_api_key" && (
                                    <span className="rounded bg-amber-950/80 px-1 py-0.2 text-[9px] text-amber-300">
                                      NEEDS API KEY
                                    </span>
                                  )}
                                  {status === "unavailable" && (
                                    <span className="rounded bg-rose-950/70 px-1 py-0.2 text-[9px] text-rose-300">
                                      UNAVAILABLE
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[11px] text-neutral-300">{item.name}</div>
                                <div className="truncate text-[10px] text-neutral-500">
                                  {item.copyright}
                                </div>
                                {status === "unavailable" && item.followUpNote && (
                                  <div className="mt-1 text-[10px] leading-snug text-amber-200/80">
                                    Follow-up: {item.followUpNote}
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                {item.installed ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onTranslationChange(item.code);
                                      setShowTranslationManager(false);
                                    }}
                                    className={`rounded px-2 py-1 text-[10px] font-bold ${
                                      translation === item.code
                                        ? "bg-blue-600 text-white"
                                        : "bg-neutral-800 text-neutral-200 hover:bg-neutral-700"
                                    }`}
                                  >
                                    {translation === item.code ? "Active" : "Use"}
                                  </button>
                                ) : (
                                  <>
                                    {status === "ready_to_download" && (
                                      <button
                                        type="button"
                                        disabled={downloadProgress !== null}
                                        onClick={() => void handleDownloadApiTranslation(item.code)}
                                        className="flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                                      >
                                        <Download className="h-3 w-3" />
                                        {isDownloadingThis ? "Caching..." : "Download"}
                                      </button>
                                    )}
                                    <label className="flex cursor-pointer items-center gap-1 rounded bg-neutral-800 px-2 py-1 text-[10px] text-neutral-200 hover:bg-neutral-700">
                                      <Upload className="h-3 w-3" />
                                      <span>JSON</span>
                                      <input
                                        type="file"
                                        accept=".json"
                                        onChange={(e) => void handleImportTranslationPack(e, item.code)}
                                        className="hidden"
                                      />
                                    </label>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>

            {/* Quick parsed reference banner */}
            {parsedQuickScripture && (
              <div className="flex items-center justify-between rounded-lg border border-blue-500/40 bg-blue-950/30 px-3 py-1.5 text-xs">
                <span className="font-medium text-neutral-100">
                  Quick Match:{" "}
                  <strong className="text-blue-400">
                    {formatReferenceLabel(
                      parsedQuickScripture.book,
                      parsedQuickScripture.chapter,
                      parsedQuickScripture.verseStart,
                      parsedQuickScripture.verseEnd
                    )}{" "}
                    ({translation})
                  </strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onAddScriptureToSchedule({
                        book: parsedQuickScripture.book,
                        chapter: parsedQuickScripture.chapter,
                        verseStart: parsedQuickScripture.verseStart,
                        verseEnd: parsedQuickScripture.verseEnd,
                        translation,
                      })
                    }
                    className="rounded bg-neutral-800 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
                  >
                    + Schedule
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onGoLiveScripture({
                        book: parsedQuickScripture.book,
                        chapter: parsedQuickScripture.chapter,
                        verseStart: parsedQuickScripture.verseStart,
                        verseEnd: parsedQuickScripture.verseEnd,
                        translation,
                      })
                    }
                    className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-500"
                  >
                    Go Live
                  </button>
                </div>
              </div>
            )}

            {/* Book-boosted concept search results (Books column stays clickable to re-boost) OR 3-column Book / Chapter / Verse browser */}
            {scriptureSearchHits.length > 0 ? (
              <div className="grid flex-1 grid-cols-12 gap-2 overflow-hidden">
                {/* Books column stays live so clicking any book immediately boosts its matches to top */}
                <div className="col-span-3 min-w-0 overflow-y-auto overflow-x-hidden rounded-lg border border-neutral-800 bg-neutral-900/50 p-1">
                  <div className="px-2 py-1 text-[9.5px] font-semibold uppercase tracking-wider text-neutral-400">
                    Boost Book
                  </div>
                  {CANONICAL_BOOKS.map((b) => (
                    <button
                      key={`boost-${b.canonical}`}
                      type="button"
                      onClick={() => {
                        setSelectedBook(b.canonical);
                        setSelectionDeselected(false);
                        setSelectedChapter(1);
                        setVerseStart(1);
                        setVerseEnd(1);
                      }}
                      ref={(el) => {
                        bookButtonRefs.current[b.canonical] = el;
                      }}
                      className={`w-full truncate rounded px-2 py-1 text-left text-[11px] transition ${
                        !selectionDeselected && selectedBook === b.canonical
                          ? "bg-blue-600 font-bold text-white"
                          : "text-neutral-300 hover:bg-neutral-800"
                      }`}
                    >
                      {b.canonical}
                    </button>
                  ))}
                </div>

                {/* Ranked results: Selected Book first, then Rest of Bible below */}
                <div className="col-span-9 flex flex-col min-w-0 overflow-hidden">
                  <div className="mb-1 flex items-center justify-between px-1 text-[10px] text-neutral-400 shrink-0">
                    <span>
                      {boostBook ? (
                        <>
                          Boosting <strong className="text-blue-300">{boostBook}</strong> first, then
                          rest of Bible ({scriptureSearchHits.length} hits • concept-normalized)
                        </>
                      ) : (
                        <span>
                          Whole-Bible results ({scriptureSearchHits.length} hits • concept-normalized)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-1 pr-1">
                    {scriptureSearchHits.map((hit, idx) => {
                      const prevHit = idx > 0 ? scriptureSearchHits[idx - 1] : null;
                      const showRestDivider =
                        prevHit && prevHit.inPreferredBook && !hit.inPreferredBook;
                      return (
                        <React.Fragment key={`${hit.book}-${hit.chapter}-${hit.verse}-${hit.translation}`}>
                          {showRestDivider && (
                            <div className="flex items-center gap-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                              <div className="h-px flex-1 bg-neutral-800" />
                              <span>Rest of Bible</span>
                              <div className="h-px flex-1 bg-neutral-800" />
                            </div>
                          )}
                          <div
                            draggable
                            onDragStart={(e) =>
                              startLibraryDrag(e, {
                                source: "library",
                                kind: "scripture",
                                scriptureRef: {
                                  book: hit.book,
                                  chapter: hit.chapter,
                                  verseStart: hit.verse,
                                  verseEnd: hit.verse,
                                  translation: hit.translation,
                                },
                              })
                            }
                            onClick={() => {
                              setSelectedBook(hit.book);
                              setSelectedChapter(hit.chapter);
                              setVerseStart(hit.verse);
                              setVerseEnd(hit.verse);
                              onPreviewScripture({
                                book: hit.book,
                                chapter: hit.chapter,
                                verseStart: hit.verse,
                                verseEnd: hit.verse,
                                translation: hit.translation,
                              });
                            }}
                            className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 transition ${
                              hit.inPreferredBook
                                ? "border-blue-500/45 bg-blue-950/20 hover:border-blue-400"
                                : "border-neutral-800/80 bg-neutral-900/60 hover:border-blue-500/40"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-blue-300">
                                <span>
                                  {hit.book} {hit.chapter}:{hit.verse} ({hit.translation})
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.2 text-[9px] font-semibold ${
                                    hit.inPreferredBook
                                      ? "bg-blue-600/30 text-blue-200 border border-blue-500/40"
                                      : "bg-neutral-800 text-neutral-400"
                                  }`}
                                >
                                  {hit.inPreferredBook ? `${hit.book} • Ch ${hit.chapter}` : `${hit.book} Ch ${hit.chapter}`}
                                </span>
                                {hit.matchedByConcept && (
                                  <span className="rounded bg-cyan-950/70 border border-cyan-700/40 px-1 py-0.2 text-[9px] text-cyan-300">
                                    Concept
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-xs text-neutral-300">{hit.text}</div>
                            </div>
                            <div
                              className="flex shrink-0 gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onAddScriptureToSchedule({
                                    book: hit.book,
                                    chapter: hit.chapter,
                                    verseStart: hit.verse,
                                    verseEnd: hit.verse,
                                    translation: hit.translation,
                                  })
                                }
                                className="rounded bg-neutral-800 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
                              >
                                + Sched
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onGoLiveScripture({
                                    book: hit.book,
                                    chapter: hit.chapter,
                                    verseStart: hit.verse,
                                    verseEnd: hit.verse,
                                    translation: hit.translation,
                                  })
                                }
                                className="rounded bg-blue-600 px-2 py-1 text-[11px] font-bold text-white"
                              >
                                Live
                              </button>
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-12 gap-2 overflow-hidden">
                {/* Books */}
                <div className="col-span-3 min-w-0 overflow-y-auto overflow-x-hidden rounded-lg border border-neutral-800 bg-neutral-900/50 p-1">
                  {CANONICAL_BOOKS.map((b) => (
                    <button
                      key={b.canonical}
                      type="button"
                      onClick={() => {
                        setSelectedBook(b.canonical);
                        setSelectionDeselected(false);
                        setSelectedChapter(1);
                        setVerseStart(1);
                        setVerseEnd(1);
                        onPreviewScripture({
                          book: b.canonical,
                          chapter: 1,
                          verseStart: 1,
                          verseEnd: 1,
                          translation,
                        });
                      }}
                      ref={(el) => {
                        bookButtonRefs.current[b.canonical] = el;
                      }}
                      className={`block w-full truncate rounded px-2 py-1 text-left text-xs transition ${
                        !selectionDeselected && selectedBook === b.canonical
                          ? "bg-blue-600 font-bold text-white"
                          : "text-neutral-300 hover:bg-neutral-800"
                      }`}
                    >
                      {b.canonical}
                    </button>
                  ))}
                </div>

                {/* Chapters */}
                <div className="col-span-2 min-w-0 overflow-y-auto overflow-x-hidden rounded-lg border border-neutral-800 bg-neutral-900/50 p-1.5">
                  <div className="mb-1 truncate text-[10px] font-semibold uppercase text-neutral-500">
                    Ch ({chapterCount})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                    {Array.from({ length: chapterCount }, (_, idx) => idx + 1).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => {
                          setSelectedChapter(ch);
                          setSelectionDeselected(false);
                          setVerseStart(1);
                          setVerseEnd(1);
                          onPreviewScripture({
                            book: selectedBook,
                            chapter: ch,
                            verseStart: 1,
                            verseEnd: 1,
                            translation,
                          });
                        }}
                        className={`rounded py-1 text-center text-xs ${
                          !selectionDeselected && selectedChapter === ch
                            ? "bg-blue-600 font-bold text-white"
                            : "bg-neutral-800/80 text-neutral-300 hover:bg-neutral-700"
                        }`}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Verses */}
                <div className="col-span-7 flex flex-col overflow-hidden min-w-0 rounded-lg border border-neutral-800 bg-neutral-900/50">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-neutral-800 px-2.5 py-1.5 text-xs min-w-0">
                    <span
                      draggable
                      onDragStart={(e) =>
                        startLibraryDrag(e, {
                          source: "library",
                          kind: "scripture",
                          scriptureRef: {
                            book: selectedBook,
                            chapter: selectedChapter,
                            verseStart,
                            verseEnd,
                            translation,
                          },
                        })
                      }
                      title="Drag onto Schedule or Preview Monitor"
                      className="cursor-grab truncate font-semibold text-blue-300 hover:underline active:cursor-grabbing"
                    >
                      ⋮⋮ {formatReferenceLabel(selectedBook, selectedChapter, verseStart, verseEnd)} (
                      {translation})
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="hidden xl:inline text-[10px] text-neutral-400">
                        Click verse · Shift+Click range · ↑↓ move · Shift+↑↓ extend
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onAddScriptureToSchedule({
                            book: selectedBook,
                            chapter: selectedChapter,
                            verseStart,
                            verseEnd,
                            translation,
                          })
                        }
                        className="rounded bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-200 hover:bg-neutral-700"
                      >
                        + Schedule
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onGoLiveScripture({
                            book: selectedBook,
                            chapter: selectedChapter,
                            verseStart,
                            verseEnd,
                            translation,
                          })
                        }
                        className="rounded bg-blue-600 px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-blue-500"
                      >
                        Go Live
                      </button>
                    </div>
                  </div>
                  <div
                    className="flex-1 overflow-y-auto p-1.5 space-y-1"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                      e.preventDefault();
                      setSelectionDeselected(false);
                      const maxVerse = chapterVerses.length;
                      const next = computeArrowVerseSelection(
                        e.key === "ArrowDown" ? "down" : "up",
                        e.shiftKey,
                        verseAnchorRef.current,
                        verseCursor,
                        maxVerse
                      );
                      verseAnchorRef.current = e.shiftKey ? verseAnchorRef.current ?? verseStart : next.cursor;
                      setVerseCursor(next.cursor);
                      setVerseStart(next.verseStart);
                      setVerseEnd(next.verseEnd);
                      verseButtonRefs.current[next.cursor]?.scrollIntoView({ block: "nearest" });
                      onPreviewScripture({
                        book: selectedBook,
                        chapter: selectedChapter,
                        verseStart: next.verseStart,
                        verseEnd: next.verseEnd,
                        translation,
                      });
                    }}
                  >
                    {chapterVerses.map((v) => {
                      const inRange = !selectionDeselected && v.verse >= verseStart && v.verse <= verseEnd;
                      return (
                        <button
                          key={v.verse}
                          type="button"
                          draggable
                          ref={(el) => {
                            verseButtonRefs.current[v.verse] = el;
                          }}
                          onDragStart={(e) =>
                            startLibraryDrag(e, {
                              source: "library",
                              kind: "scripture",
                              scriptureRef: {
                                book: selectedBook,
                                chapter: selectedChapter,
                                verseStart: inRange ? verseStart : v.verse,
                                verseEnd: inRange ? verseEnd : v.verse,
                                translation,
                              },
                            })
                          }
                          onClick={(e) => {
                            setSelectionDeselected(false);
                            if (e.shiftKey) {
                              const lo = Math.min(verseStart, v.verse);
                              const hi = Math.max(verseStart, v.verse);
                              setVerseCursor(v.verse);
                              setVerseStart(lo);
                              setVerseEnd(hi);
                              onPreviewScripture({
                                book: selectedBook,
                                chapter: selectedChapter,
                                verseStart: lo,
                                verseEnd: hi,
                                translation,
                              });
                            } else {
                              verseAnchorRef.current = v.verse;
                              setVerseCursor(v.verse);
                              setVerseStart(v.verse);
                              setVerseEnd(v.verse);
                              onPreviewScripture({
                                book: selectedBook,
                                chapter: selectedChapter,
                                verseStart: v.verse,
                                verseEnd: v.verse,
                                translation,
                              });
                            }
                          }}
                          onDoubleClick={() =>
                            onGoLiveScripture({
                              book: selectedBook,
                              chapter: selectedChapter,
                              verseStart: v.verse,
                              verseEnd: v.verse,
                              translation,
                            })
                          }
                          onContextMenu={(e) =>
                            copyMenu.onContextMenu(
                              e,
                              v.text,
                              `${formatReferenceLabel(selectedBook, selectedChapter, v.verse, v.verse)} (${translation})`
                            )
                          }
                          className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-xs transition ${
                            inRange
                              ? "bg-blue-950/50 text-neutral-100 border border-blue-500/40"
                              : "text-neutral-300 hover:bg-neutral-800/80"
                          }`}
                        >
                          <span className="w-5 shrink-0 font-mono text-[11px] font-bold text-blue-400">
                            {v.verse}
                          </span>
                          <span className="leading-relaxed">{v.text}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
              </>
            )}
          </div>
        )}

        {/* === SONGS TAB === */}
        {activeTab === "songs" && (
          <div className="flex h-full flex-col gap-2 overflow-hidden">
            {(
              <>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-neutral-500" />
                    <input
                      value={songQuery}
                      onChange={(e) => setSongQuery(e.target.value)}
                      placeholder="Search songs by title, lyrics, author, or tag..."
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-900 py-1.5 pl-8 pr-3 text-xs text-white placeholder-neutral-500 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingSong({
                        title: "",
                        author: "",
                        copyright: "Jewel City Church Library",
                        lyricsText: "",
                        themeId: "",
                      })
                    }
                    className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Song
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-1 pr-1">
                  {filteredSongs.map((song) => {
                    const isPreviewed = previewSongId === song.id;
                    const isTraced = songFocusRequest?.songId === song.id;
                    return (
                    <div
                      key={song.id}
                      draggable
                      ref={(el) => {
                        songRowRefs.current[song.id] = el;
                      }}
                      onClick={() => onPreviewSong(song)}
                      onDoubleClick={() => onGoLiveSong(song)}
                      onDragStart={(e) =>
                        startLibraryDrag(e, { source: "library", kind: "song", songId: song.id })
                      }
                      onContextMenu={(e) =>
                        copyMenu.onContextMenu(
                          e,
                          song.sections.map((sec) => sec.lines).join("\n\n")
                        )
                      }
                      title="Click to preview • Double-click for Live • Drag into Schedule or Preview Monitor"
                      className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 transition active:cursor-grabbing ${
                        isPreviewed || isTraced
                          ? "border-blue-500/70 bg-blue-950/40"
                          : "border-neutral-800/80 bg-neutral-900/60 hover:border-blue-500/40"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-neutral-100">
                          {song.title}
                        </div>
                        <div className="truncate text-[11px] text-neutral-400">
                          {song.author} • {song.sections.length} slides • {song.copyright}
                        </div>
                      </div>
                      <div
                        className="flex shrink-0 items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setEditingSong({
                              id: song.id,
                              title: song.title,
                              author: song.author,
                              copyright: song.copyright,
                              lyricsText: song.sections
                                .map((s) => `[${s.label}]\n${s.lines}`)
                                .join("\n\n"),
                              themeId: song.themeId ?? "",
                            })
                          }
                          className="rounded bg-neutral-800 px-2 py-1 text-[11px] text-neutral-300 hover:bg-neutral-700"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddSongToSchedule(song)}
                          className="rounded bg-neutral-800 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
                        >
                          + Sched
                        </button>
                        <button
                          type="button"
                          onClick={() => onGoLiveSong(song)}
                          className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          Live
                        </button>
                        <button
                          type="button"
                          onClick={() => armOrConfirmDelete(song.id, () => onDeleteSong(song.id))}
                          title={confirmDeleteId === song.id ? "Click again to delete permanently" : "Delete song"}
                          className={`rounded px-1.5 py-1 text-[10px] font-bold ${
                            confirmDeleteId === song.id
                              ? "bg-red-600 text-white hover:bg-red-500"
                              : "text-neutral-500 hover:bg-red-950/60 hover:text-red-400"
                          }`}
                        >
                          {confirmDeleteId === song.id ? "Confirm?" : <Trash2 className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* === MEDIA TAB (Virtualized, Lazy-Loaded, Categorized + Feeds + Re-index) === */}
        {activeTab === "web" && (
          <WebTabView
            links={webLinks}
            onSaveLink={onSaveWebLink}
            onDeleteLink={onDeleteWebLink}
            onAddToSchedule={onAddWebToSchedule}
            onOpenInBrowser={onOpenWebInBrowser}
          />
        )}
        {activeTab === "lexicon" && <LexiconView />}

        {activeTab === "media" && (
          <MediaLibraryView
            media={media}
            libraryPath={libraryPath}
            onImportMedia={onAddMedia}
            onUpdateMediaAsset={onUpdateMediaAsset}
            onReplaceAllMedia={onReplaceAllMedia}
            onDeleteMedia={onDeleteMedia}
            onAddMediaToSchedule={onAddMediaToSchedule}
            onPreviewMedia={onPreviewMedia}
            onGoLiveMedia={onGoLiveMedia}
            startLibraryDrag={startLibraryDrag}
          />
        )}

        {/* === THEMES TAB (SEPARATE THEME SETS PER ITEM TYPE — PRD v1.3) === */}
        {activeTab === "themes" && activeTheme && (
          <div className="grid h-full grid-cols-1 lg:grid-cols-12 gap-2.5 overflow-y-auto lg:overflow-hidden min-w-0">
            {/* Left: Per-Item-Type Theme Assignment + Theme Presets */}
            <div className="lg:col-span-5 flex flex-col gap-2 min-w-0 lg:overflow-y-auto pr-1">
              <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 p-2 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-blue-300">
                  Default Theme Per Item Type
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {(
                    [
                      ["scripture", "Scriptures"],
                      ["song", "Songs"],
                      ["slide", "Slides"],
                      ["announcement", "Announcements"],
                    ] as const
                  ).map(([kindKey, label]) => (
                    <label key={kindKey} className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-neutral-400">{label}</span>
                      <select
                        value={themeAssignments[kindKey]}
                        onChange={(e) =>
                          onUpdateThemeAssignments({
                            ...themeAssignments,
                            [kindKey]: e.target.value,
                          })
                        }
                        className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
                      >
                        {themes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 px-0.5">
                  Theme Presets (click to edit)
                </div>
                {themes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectDefaultTheme(t.id)}
                    className={`flex w-full items-center gap-2 rounded-lg border p-1.5 text-left transition ${
                      t.id === activeThemeId
                        ? "border-blue-500 bg-blue-950/30"
                        : "border-neutral-800 bg-neutral-900/60 hover:border-neutral-700"
                    }`}
                  >
                    <div
                      className="h-7 w-10 shrink-0 rounded border border-white/15"
                      style={{
                        background: `linear-gradient(${t.background.angleDeg ?? 145}deg, ${t.background.colorStart}, ${t.background.colorEnd ?? t.background.colorStart})`,
                      }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-neutral-100">{t.name}</div>
                      <div className="text-[10px] text-neutral-400">
                        {t.id === activeThemeId ? "Editing Now" : "Click to edit"}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Right: theme management — EasyWorship-style Edit Theme modal (B30) */}
            <div className="lg:col-span-7 min-w-0 rounded-lg border border-neutral-800 bg-neutral-900/50 p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-blue-300">{activeTheme.name}</span>
                <button
                  type="button"
                  onClick={openThemeEditor}
                  className="rounded-lg border border-blue-500/50 bg-blue-950/50 px-3 py-1.5 text-[11px] font-bold text-neutral-100 hover:bg-blue-600/30"
                >
                  Edit Theme
                </button>
              </div>
              {/* B34: live preview of what THIS theme currently holds, per item type */}
              <div className="grid grid-cols-2 gap-2">
                {THEME_PREVIEW_SAMPLES.map((sample) => {
                  const ruleKey =
                    sample.kind === "song"
                      ? "song"
                      : sample.kind === "scripture"
                      ? "scripture"
                      : sample.kind === "announcement"
                      ? "announcement"
                      : "slide";
                  const rule = activeTheme[ruleKey];
                  const summary = [
                    rule.fontFamily.split(",")[0].trim().replace(/["']/g, ""),
                    `${rule.fontSizePx}px`,
                    rule.fontWeight >= 600 ? "Bold" : "",
                    rule.align,
                  ].filter(Boolean).join(" · ");
                  return (
                    <div key={sample.kind} className="min-w-0 space-y-1">
                      <div className="aspect-video w-full overflow-hidden rounded-md border border-neutral-800 bg-black">
                        <SlideCanvas
                          slide={{
                            id: `theme-preview-${sample.kind}`,
                            kind: sample.kind,
                            label: sample.label ?? sample.typeLabel,
                            heading: sample.heading,
                            body: sample.body,
                            footer: sample.footer,
                            theme: activeTheme,
                          }}
                          mode="live"
                          scale="thumbnail"
                        />
                      </div>
                      <p
                        className="truncate text-[10px] text-neutral-400"
                        title={`${sample.typeLabel}: ${summary} · colour ${rule.textColor}`}
                      >
                        <span className="font-semibold text-neutral-300">{sample.typeLabel}</span>
                        {" · "}
                        {summary}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* === ALERTS & STAGE TAB (Bug 11: strictly contained cards, flex-wrap rows, auto-rows-max so cards NEVER clip vertically) === */}
        {activeTab === "alerts" && (
          <div className="h-full overflow-y-auto pr-0.5 min-h-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-12 auto-rows-max gap-2.5">
            {/* Congregation Urgent Alert */}
            <div className="xl:col-span-5 min-w-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-blue-300">
                  Urgent Congregation Alert (All Screens)
                </span>
                {congregationAlert && (
                  <button
                    type="button"
                    onClick={() => onSetCongregationAlert(null)}
                    className="shrink-0 rounded bg-red-900/60 px-2 py-0.5 text-[11px] text-red-200 hover:bg-red-800"
                  >
                    Clear Alert
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <input
                  value={alertInput}
                  onChange={(e) => setAlertInput(e.target.value)}
                  placeholder="e.g., Black Corolla GMB-214-AA blocking gate..."
                  className="min-w-[140px] flex-1 rounded border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-white"
                />
                <select
                  value={alertSeverity}
                  onChange={(e) => setAlertSeverity(e.target.value as "urgent" | "info")}
                  className="shrink-0 rounded border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-200"
                >
                  <option value="urgent">Urgent</option>
                  <option value="info">Info</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (!alertInput.trim()) return;
                    onSetCongregationAlert({
                      id: crypto.randomUUID(),
                      message: alertInput.trim(),
                      severity: alertSeverity,
                      createdAt: new Date().toISOString(),
                    });
                    setAlertInput("");
                  }}
                  className="flex shrink-0 items-center gap-1 rounded bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                >
                  <Send className="h-3.5 w-3.5" />
                  Push
                </button>
              </div>
              {congregationAlert && (
                <div className="rounded bg-blue-950/50 px-2.5 py-1.5 text-xs text-neutral-100 break-words">
                  Active: {congregationAlert.message}
                </div>
              )}
            </div>

            {/* Stage-Only Preacher Note */}
            <div className="xl:col-span-4 min-w-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-neutral-200">
                  Stage Display Note (Preacher Only)
                </span>
                {stageNote && (
                  <button
                    type="button"
                    onClick={() => onSetStageNote(null)}
                    className="shrink-0 rounded bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-300"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <input
                  value={stageNoteInput}
                  onChange={(e) => setStageNoteInput(e.target.value)}
                  placeholder='e.g., "5 minutes remaining"'
                  className="min-w-[140px] flex-1 rounded border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!stageNoteInput.trim()) return;
                    onSetStageNote({
                      id: crypto.randomUUID(),
                      message: stageNoteInput.trim(),
                      createdAt: new Date().toISOString(),
                    });
                    setStageNoteInput("");
                  }}
                  className="shrink-0 rounded bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                >
                  Send
                </button>
              </div>
              {stageNote && (
                <div className="rounded bg-neutral-800 px-2.5 py-1.5 text-xs text-blue-300 break-words">
                  On Stage: {stageNote.message}
                </div>
              )}
            </div>

            {/* Stage Countdown Timer */}
            <div className="lg:col-span-2 xl:col-span-3 min-w-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="flex items-center gap-1 text-xs font-semibold text-neutral-200">
                  <Timer className="h-3.5 w-3.5 text-blue-400" />
                  Stage Timer
                </span>
                {stageTimer && (
                  <button
                    type="button"
                    onClick={() => onSetStageTimer(null)}
                    className="shrink-0 rounded bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-300 hover:bg-neutral-700"
                  >
                    Stop
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="text-[10px] uppercase tracking-wider text-neutral-500">Main screen</span>
                {(["hidden", "corner", "full"] as CountdownDisplay[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onSetCountdownDisplay(mode)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      countdownDisplay === mode
                        ? "bg-blue-600 text-white"
                        : "bg-neutral-800 text-neutral-400 hover:bg-neutral-700"
                    }`}
                  >
                    {mode === "hidden" ? "Off" : mode === "corner" ? "Corner" : "Full"}
                  </button>
                ))}
              </div>
              {stageTimerReadout && (
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-mono text-2xl font-bold ${
                      stageTimerReadout.expired ? "animate-pulse text-red-400" : "text-[#D4AF37]"
                    }`}
                  >
                    {stageTimerReadout.text}
                  </span>
                  {stageTimerReadout.expired && (
                    <span className="rounded bg-red-900/70 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-200">
                      Time expired
                    </span>
                  )}
                  {countdownDisplay === "hidden" && (
                    <span className="text-[10px] uppercase tracking-wider text-neutral-500">stage only</span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <input
                  value={timerLabel}
                  onChange={(e) => setTimerLabel(e.target.value)}
                  placeholder="Label"
                  className="min-w-[80px] flex-1 rounded border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={timerMinutes}
                  onChange={(e) => setTimerMinutes(Number(e.target.value))}
                  aria-label="Timer minutes"
                  className="w-16 shrink-0 rounded border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    onSetStageTimer({
                      label: timerLabel || "Timer",
                      targetEpochMs: Date.now() + timerMinutes * 60_000,
                      running: true,
                    })
                  }
                  className="shrink-0 rounded bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                >
                  Start
                </button>
              </div>
            </div>
            </div>
          </div>
        )}

        {/* === PIPELINE (MODULE 1 CONFIGURATION — LIVE MONITORING LIVES IN RIGHT-HAND DOCK) === */}
        {activeTab === "pipeline" && (
          <PipelinePanel
            settings={pipelineSettings}
            onUpdateSettings={onUpdatePipelineSettings}
            geminiValidation={geminiValidation}
            deepgramValidation={deepgramValidation}
            onSaveAndValidateGeminiKey={onSaveAndValidateGeminiKey}
            onSaveAndValidateDeepgramKey={onSaveAndValidateDeepgramKey}
            statusMessage={pipelineStatusMsg}
            activeEngineLabel={activeEngineLabel}
            telemetry={telemetry}
            auditLog={auditLog}
            onSimulateTranscript={onSimulateTranscript}
            evaluationWindowText={evaluationWindowText}
            onClearEvaluationWindow={onClearEvaluationWindow}
            whisperModels={whisperModels}
            downloadingModelId={downloadingModelId}
            downloadProgress={whisperDownloadProgress}
            onDownloadWhisperModel={onDownloadWhisperModel}
            isListening={isListening}
          />
        )}

        {/* === TRANSCRIPT HISTORY (ITEM 15: DAILY JSON ARCHIVE + COPY + TXT/MD/SRT EXPORT) === */}
        {activeTab === "transcripts" && (
          <TranscriptHistoryPanel refreshSignal={transcriptHistoryVersion} />
        )}

        {/* === AGENTIC STUDIO (MODULE 3: LYRICS, VOICE, SERMON-TO-SLIDES, ARCHIVE & OBS) === */}
        {activeTab === "presentation" && (
          <PresentationPanel
            media={media}
            sermonArchives={sermonArchives}
            translation={translation}
            geminiApiKey={pipelineSettings.geminiApiKey}
            onAddItemsToSchedule={onAddItemsToSchedule}
            presentations={presentations}
            onSavePresentation={onSavePresentation}
            onDeletePresentation={onDeletePresentation}
            customPresentations={customPresentations}
            onAddDeckToSchedule={onAddDeckToSchedule}
            onEditDeckMaster={onEditDeckMaster}
            onDeleteCustomDeck={onDeleteCustomDeck}
          />
        )}
        {/* B38: song editor as a true popup modal, song preloaded when opened from a row's Edit button */}
        {editingSong && (
          <div
            className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4"
            onClick={() => setEditingSong(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-xl border border-neutral-700 bg-neutral-900 p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-blue-300">
                  {editingSong.id ? "Edit Song" : "New Song / Import Lyrics"}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingSong(null)}
                    className="rounded bg-neutral-800 px-2.5 py-1 text-xs text-neutral-300 hover:bg-neutral-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveSongForm}
                    className="rounded bg-blue-600 px-3 py-1 text-xs font-bold text-white hover:bg-blue-500"
                  >
                    Save Song
                  </button>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <input
                  value={editingSong.title}
                  onChange={(e) => setEditingSong({ ...editingSong, title: e.target.value })}
                  placeholder="Song Title"
                  className="rounded border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={editingSong.author}
                  onChange={(e) => setEditingSong({ ...editingSong, author: e.target.value })}
                  placeholder="Author / Artist"
                  className="rounded border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={editingSong.copyright}
                  onChange={(e) => setEditingSong({ ...editingSong, copyright: e.target.value })}
                  placeholder="Copyright / CCLI #"
                  className="rounded border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              {/* B39: the theme this song carries; override here applies to this song only. */}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-[10px] text-neutral-400">
                  Theme
                  <select
                    value={editingSong.themeId}
                    onChange={(e) => setEditingSong({ ...editingSong, themeId: e.target.value })}
                    className="rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-white"
                  >
                    <option value="">
                      {`Follow Themes tab default (${
                        themes.find((t) => t.id === themeAssignments.song)?.name ?? "first theme"
                      })`}
                    </option>
                    {themes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="text-[10px] text-neutral-500">
                  Picking a theme here belongs to this song only; leave it on default to follow the Themes tab.
                </span>
              </div>
              <textarea
                value={editingSong.lyricsText}
                onChange={(e) => setEditingSong({ ...editingSong, lyricsText: e.target.value })}
                placeholder={"[Verse 1]\nLine one...\nLine two...\n\n[Chorus]\nChorus lines separated by blank lines become separate slides..."}
                className="mt-2 min-h-[280px] flex-1 rounded border border-neutral-700 bg-neutral-950 p-2.5 font-mono text-xs text-neutral-200 focus:border-blue-500 focus:outline-none"
              />
              <p className="mt-1.5 text-[10px] text-neutral-500">
                Blank lines between sections split the song into slides. Section labels like [Verse 1] become slide labels.
              </p>
            </div>
          </div>
        )}
        {copyMenu.menu}
        {themeModalOpen && themeDraft && (
          <ThemeEditorModal
            theme={themeDraft}
            kind={themeDraftKind}
            media={media}
            libraryPath={libraryPath}
            onChangeTheme={setThemeDraft}
            onChangeKind={setThemeDraftKind}
            onClose={() => setThemeModalOpen(false)}
            onSave={(next) => {
              onUpdateTheme({ ...next, updatedAt: new Date().toISOString() });
              setThemeModalOpen(false);
            }}
          />
        )}
      </div>
    </div>
  );
};
