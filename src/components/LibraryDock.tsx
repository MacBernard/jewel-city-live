import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Download,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Mic,
  Music,
  Palette,
  Plus,
  Search,
  Send,
  Sparkles,
  Timer,
  Trash2,
  Upload,
} from "lucide-react";
import {
  AlertBanner,
  AuditLogEntry,
  DragItemPayload,
  MediaAsset,
  RawBibleBook,
  ScheduleItem,
  ScriptureRef,
  SermonArchive,
  ServiceType,
  Song,
  StageNote,
  StageTimer,
  ThemeAssignments,
  ThemeConfig,
} from "../types/domain";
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
import { AudioSignalTelemetry } from "../lib/pipeline/audioCapture";
import { PipelineSettings } from "../lib/pipeline/pipelineSettings";
import { PipelinePanel } from "./PipelinePanel";
import { AgenticPanel, LyricFollowMode } from "./AgenticPanel";
import {
  autocompleteBibleBook,
  INITIAL_QUICK_FIND_STATE,
  QuickFindState,
} from "../lib/quickFind";
import { QuickFindBar } from "./QuickFindBar";

export type DockTab = "scripture" | "songs" | "media" | "themes" | "alerts" | "pipeline" | "agentic";

interface LibraryDockProps {
  activeTab: DockTab;
  onTabChange: (tab: DockTab) => void;
  kjvReady: boolean;
  translation: string;
  onTranslationChange: (code: string) => void;
  songs: Song[];
  media: MediaAsset[];
  themes: ThemeConfig[];
  activeThemeId: string;
  themeAssignments: ThemeAssignments;
  onUpdateThemeAssignments: (next: ThemeAssignments) => void;
  quickFindFocusTrigger: number;
  congregationAlert: AlertBanner | null;
  stageNote: StageNote | null;
  stageTimer: StageTimer | null;
  auditLog: AuditLogEntry[];
  pipelineSettings: PipelineSettings;
  onUpdatePipelineSettings: (next: PipelineSettings) => void;
  pipelineStatusMsg: string;
  activeEngineLabel: string;
  telemetry: AudioSignalTelemetry;
  onSimulateTranscript: (text: string) => void;
  previewSongId?: string;
  onPreviewScripture: (ref: ScriptureRef) => void;
  onGoLiveScripture: (ref: ScriptureRef) => void;
  onAddScriptureToSchedule: (ref: ScriptureRef) => void;
  onPreviewSong: (song: Song) => void;
  onGoLiveSong: (song: Song) => void;
  onAddSongToSchedule: (song: Song) => void;
  onSaveSong: (song: Song) => void;
  onDeleteSong: (id: string) => void;
  onAddMedia: (asset: MediaAsset) => void;
  onDeleteMedia: (id: string) => void;
  onGoLiveMedia: (asset: MediaAsset) => void;
  onAddMediaToSchedule: (asset: MediaAsset) => void;
  onSelectDefaultTheme: (id: string) => void;
  onUpdateTheme: (theme: ThemeConfig) => void;
  onSetCongregationAlert: (alert: AlertBanner | null) => void;
  onSetStageNote: (note: StageNote | null) => void;
  onSetStageTimer: (timer: StageTimer | null) => void;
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
  sermonArchives: SermonArchive[];
  onSaveArchive: (archive: SermonArchive) => void;
  onDeleteArchive: (id: string) => void;
  onAddItemsToSchedule: (items: ScheduleItem[]) => void;
}

export const LibraryDock: React.FC<LibraryDockProps> = ({
  activeTab,
  onTabChange,
  kjvReady,
  translation,
  onTranslationChange,
  songs,
  media,
  themes,
  activeThemeId,
  themeAssignments,
  onUpdateThemeAssignments,
  quickFindFocusTrigger,
  congregationAlert,
  stageNote,
  stageTimer,
  auditLog,
  pipelineSettings,
  onUpdatePipelineSettings,
  pipelineStatusMsg,
  activeEngineLabel,
  telemetry,
  onSimulateTranscript,
  previewSongId,
  onPreviewScripture,
  onGoLiveScripture,
  onAddScriptureToSchedule,
  onPreviewSong,
  onGoLiveSong,
  onAddSongToSchedule,
  onSaveSong,
  onDeleteSong,
  onAddMedia,
  onDeleteMedia,
  onGoLiveMedia,
  onAddMediaToSchedule,
  onSelectDefaultTheme,
  onUpdateTheme,
  onSetCongregationAlert,
  onSetStageNote,
  onSetStageTimer,
  activeServiceType,
  lyricFollowMode,
  onLyricFollowModeChange,
  voiceCommandsEnabled,
  onVoiceCommandsEnabledChange,
  voiceRequireWake,
  onVoiceRequireWakeChange,
  voiceCommandLog,
  sessionTranscriptText,
  sessionProjectedRefs,
  sermonArchives,
  onSaveArchive,
  onDeleteArchive,
  onAddItemsToSchedule,
}) => {
  // Scripture browser state (Mouse picker + EasyWorship Quick-Find synced to one engine)
  const [selectedBook, setSelectedBook] = useState("John");
  const [selectedChapter, setSelectedChapter] = useState(3);
  const [verseStart, setVerseStart] = useState(16);
  const [verseEnd, setVerseEnd] = useState(16);
  const [quickFind, setQuickFind] = useState<QuickFindState>({ ...INITIAL_QUICK_FIND_STATE });
  const [searchAllTranslations, setSearchAllTranslations] = useState(false);
  const [themeEditKind, setThemeEditKind] = useState<"scripture" | "song" | "slide" | "announcement">("scripture");

  const startLibraryDrag = (e: React.DragEvent, payload: DragItemPayload) => {
    const serialized = JSON.stringify(payload);
    e.dataTransfer.setData("application/x-jcl-drag", serialized);
    e.dataTransfer.setData("text/plain", serialized);
    e.dataTransfer.effectAllowed = "copy";
  };
  const [showTranslationManager, setShowTranslationManager] = useState(false);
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
  } | null>(null);

  // Alerts & stage state
  const [alertInput, setAlertInput] = useState("");
  const [alertSeverity, setAlertSeverity] = useState<"urgent" | "info">("urgent");
  const [stageNoteInput, setStageNoteInput] = useState("");
  const [timerMinutes, setTimerMinutes] = useState(35);
  const [timerLabel, setTimerLabel] = useState("Sermon Time");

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

  const chapterCount = kjvReady ? bibleStore.getChapterCount(selectedBook, translation) : 1;
  const chapterVerses = useMemo(
    () => (kjvReady ? bibleStore.getChapterVerses(selectedBook, selectedChapter, translation) : []),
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
    return bibleStore.searchKeyword(
      rawQuickFindQuery,
      searchAllTranslations ? "ALL" : translation,
      30
    );
  }, [kjvReady, quickFind.stage, rawQuickFindQuery, parsedQuickScripture, translation, searchAllTranslations]);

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
      sections,
      updatedAt: new Date().toISOString(),
    });
    setEditingSong(null);
  };

  const handleMediaFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => {
      const isVideo = file.type.startsWith("video/");
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          onAddMedia({
            id: `media-${crypto.randomUUID()}`,
            name: file.name,
            folder: isVideo ? "Motion Loops" : "Images & Graphics",
            kind: isVideo ? "video" : "image",
            src: reader.result,
            createdAt: new Date().toISOString(),
          });
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const tabs: { id: DockTab; label: string; icon: React.ReactNode }[] = [
    { id: "scripture", label: "Scripture", icon: <BookOpen className="h-3.5 w-3.5" /> },
    { id: "songs", label: `Songs (${songs.length})`, icon: <Music className="h-3.5 w-3.5" /> },
    { id: "media", label: `Media (${media.length})`, icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: "themes", label: "Themes", icon: <Palette className="h-3.5 w-3.5" /> },
    { id: "alerts", label: "Alerts & Stage", icon: <AlertTriangle className="h-3.5 w-3.5" /> },
    { id: "pipeline", label: "AI Pipeline", icon: <Mic className="h-3.5 w-3.5" /> },
    { id: "agentic", label: "Agentic Studio", icon: <Sparkles className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="flex h-full flex-col bg-neutral-950 border-t border-neutral-800 overflow-hidden">
      {/* Tab Header */}
      <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900/70 px-2">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition whitespace-nowrap ${
                activeTab === tab.id
                  ? "border-[#D4AF37] text-[#F0D78C] bg-neutral-950/60"
                  : "border-transparent text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
        <div className="hidden sm:flex items-center gap-2 pr-2 text-[11px] text-neutral-500">
          {activeTab === "scripture" && (
            <span>{kjvReady ? `${translation} Offline Ready` : "Loading KJV..."}</span>
          )}
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-hidden p-2.5">
        {/* === SCRIPTURE TAB === */}
        {activeTab === "scripture" && (
          <div className="flex h-full flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[260px]">
                <QuickFindBar
                  state={quickFind}
                  onStateChange={setQuickFind}
                  translation={translation}
                  kjvReady={kjvReady}
                  focusTrigger={quickFindFocusTrigger}
                  compact
                  placeholder='Quick-Find: "gen" ␣ "1" ␣ "26" ↵  •  or keyword search'
                  onSelectionSync={(ref) => {
                    setSelectedBook(ref.book);
                    setSelectedChapter(ref.chapter);
                    setVerseStart(ref.verseStart);
                    setVerseEnd(ref.verseEnd);
                    onPreviewScripture({ ...ref, translation });
                  }}
                  onGoLive={(ref) => {
                    setSelectedBook(ref.book);
                    setSelectedChapter(ref.chapter);
                    setVerseStart(ref.verseStart);
                    setVerseEnd(ref.verseEnd);
                    onGoLiveScripture({ ...ref, translation });
                  }}
                  onFreeTextEnter={(txt) => {
                    const parsed = parseScriptureReference(txt);
                    if (parsed) {
                      onGoLiveScripture({ ...parsed, translation });
                    }
                  }}
                />
              </div>

              <select
                value={translation}
                onChange={(e) => handleSelectTranslationFromDropdown(e.target.value)}
                disabled={downloadProgress !== null}
                title="Switch active Bible translation (Shortcut: T). Selecting an API.Bible translation downloads & caches it offline."
                className="rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1.5 text-xs text-[#F0D78C] focus:border-[#D4AF37]/60 focus:outline-none disabled:opacity-60"
              >
                <optgroup label={`Offline Ready (${translations.length})`}>
                  {translations.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code} — {t.name}
                    </option>
                  ))}
                </optgroup>
                {fullCatalog.some(
                  (c) => !c.installed && bibleStore.getStatus(c.code, Boolean(apiBibleKey.trim())) === "ready_to_download"
                ) && (
                  <optgroup label="API.Bible — Click to Download & Cache">
                    {fullCatalog
                      .filter(
                        (c) =>
                          !c.installed &&
                          bibleStore.getStatus(c.code, Boolean(apiBibleKey.trim())) === "ready_to_download"
                      )
                      .map((c) => (
                        <option key={c.code} value={c.code}>
                          ⬇ {c.code} — {c.name} (Download)
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>

              <label className="flex items-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1.5 text-[11px] text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={searchAllTranslations}
                  onChange={(e) => setSearchAllTranslations(e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                <span>All ({translations.length})</span>
              </label>

              <button
                type="button"
                onClick={() => setShowTranslationManager((v) => !v)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                  showTranslationManager
                    ? "border-[#D4AF37] bg-[#4A0E1E]/60 text-[#F0D78C]"
                    : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-[#D4AF37]/50 hover:text-white"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Translations ({translations.length}/{fullCatalog.length})</span>
              </button>
            </div>

            {downloadProgress && (
              <div className="rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/50 px-3 py-1.5 text-[11px] text-[#FBF7F0] space-y-1">
                <div className="flex items-center justify-between">
                  <span>
                    Caching <strong>{downloadProgress.code}</strong> offline —{" "}
                    {downloadProgress.currentBook}
                  </span>
                  <span className="font-mono text-[#F0D78C]">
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
                    className="h-full bg-[#D4AF37] transition-all"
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
              <div className="text-[11px] text-[#F0D78C]">{translationMsg}</div>
            )}

            {/* === 18-TRANSLATION JEWEL CITY MANAGER (English + Hausa/Yoruba/Igbo/Pidgin + Recommended) === */}
            {showTranslationManager ? (
              <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-2.5">
                  <div>
                    <div className="text-xs font-semibold text-[#F0D78C]">
                      Jewel City Church Translation Set (PRD v1.1 Locked)
                    </div>
                    <div className="text-[11px] text-neutral-400">
                      Press <kbd className="rounded bg-neutral-800 px-1 text-neutral-200">T</kbd> anytime to switch live scripture across installed versions.
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-[#D4AF37]" />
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
                      className="rounded bg-[#D4AF37] px-2.5 py-1 text-[11px] font-bold text-[#24060F]"
                    >
                      Save &amp; Test
                    </button>
                  </div>
                </div>
                {apiStatusMsg && <div className="text-[11px] text-[#F0D78C]">{apiStatusMsg}</div>}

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
                                  ? "border-[#D4AF37]/40 bg-[#4A0E1E]/25"
                                  : status === "unavailable"
                                  ? "border-neutral-800/80 bg-neutral-950/50 opacity-85"
                                  : "border-neutral-800 bg-neutral-950/70"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="font-bold text-[#FBF7F0]">{item.code}</span>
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
                                    <span className="rounded bg-[#D4AF37]/25 px-1 py-0.2 text-[9px] font-semibold text-[#F0D78C]">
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
                                        ? "bg-[#D4AF37] text-[#24060F]"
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
                                        className="flex items-center gap-1 rounded bg-[#D4AF37] px-2 py-1 text-[10px] font-bold text-[#24060F] hover:bg-[#e5c351] disabled:opacity-50"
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
              <div className="flex items-center justify-between rounded-lg border border-[#D4AF37]/40 bg-[#4A0E1E]/40 px-3 py-1.5 text-xs">
                <span className="font-medium text-[#FBF7F0]">
                  Quick Match:{" "}
                  <strong className="text-[#D4AF37]">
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
                    className="rounded bg-[#D4AF37] px-2.5 py-1 text-[11px] font-bold text-[#24060F] hover:bg-[#e5c14d]"
                  >
                    Go Live
                  </button>
                </div>
              </div>
            )}

            {/* Keyword search results OR 3-column Book / Chapter / Verse browser */}
            {scriptureSearchHits.length > 0 ? (
              <div className="flex-1 overflow-y-auto space-y-1 pr-1">
                {scriptureSearchHits.map((hit) => (
                  <div
                    key={`${hit.book}-${hit.chapter}-${hit.verse}`}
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
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-neutral-800/80 bg-neutral-900/60 px-3 py-2 hover:border-[#D4AF37]/40"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F0D78C]">
                        {hit.book} {hit.chapter}:{hit.verse} ({hit.translation})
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
                        className="rounded bg-[#D4AF37] px-2 py-1 text-[11px] font-bold text-[#24060F]"
                      >
                        Live
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-12 gap-2 overflow-hidden">
                {/* Books */}
                <div className="col-span-3 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/50 p-1">
                  {CANONICAL_BOOKS.map((b) => (
                    <button
                      key={b.canonical}
                      type="button"
                      onClick={() => {
                        setSelectedBook(b.canonical);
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
                      className={`block w-full rounded px-2 py-1 text-left text-xs transition ${
                        selectedBook === b.canonical
                          ? "bg-[#4A0E1E] font-semibold text-[#F0D78C]"
                          : "text-neutral-300 hover:bg-neutral-800"
                      }`}
                    >
                      {b.canonical}
                    </button>
                  ))}
                </div>

                {/* Chapters */}
                <div className="col-span-2 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/50 p-1.5">
                  <div className="mb-1 text-[10px] font-semibold uppercase text-neutral-500">
                    Ch ({chapterCount})
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {Array.from({ length: chapterCount }, (_, idx) => idx + 1).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => {
                          setSelectedChapter(ch);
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
                          selectedChapter === ch
                            ? "bg-[#D4AF37] font-bold text-[#24060F]"
                            : "bg-neutral-800/80 text-neutral-300 hover:bg-neutral-700"
                        }`}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Verses */}
                <div className="col-span-7 flex flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/50">
                  <div className="flex items-center justify-between border-b border-neutral-800 px-2.5 py-1.5 text-xs">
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
                      className="cursor-grab font-semibold text-[#F0D78C] hover:underline active:cursor-grabbing"
                    >
                      ⋮⋮ {formatReferenceLabel(selectedBook, selectedChapter, verseStart, verseEnd)} (
                      {translation})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-neutral-400">
                        Click verse (Shift+Click for range)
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
                        className="rounded bg-[#D4AF37] px-2.5 py-0.5 text-[11px] font-bold text-[#24060F] hover:bg-[#e5c14d]"
                      >
                        Go Live
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
                    {chapterVerses.map((v) => {
                      const inRange = v.verse >= verseStart && v.verse <= verseEnd;
                      return (
                        <button
                          key={v.verse}
                          type="button"
                          draggable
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
                            if (e.shiftKey) {
                              const lo = Math.min(verseStart, v.verse);
                              const hi = Math.max(verseStart, v.verse);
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
                          className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-xs transition ${
                            inRange
                              ? "bg-[#4A0E1E]/80 text-[#FBF7F0] border border-[#D4AF37]/40"
                              : "text-neutral-300 hover:bg-neutral-800/80"
                          }`}
                        >
                          <span className="w-5 shrink-0 font-mono text-[11px] font-bold text-[#D4AF37]">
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
            {editingSong ? (
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F0D78C]">
                    {editingSong.id ? "Edit Song" : "New Song / Import Lyrics"}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSong(null)}
                      className="rounded bg-neutral-800 px-2.5 py-1 text-xs text-neutral-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSongForm}
                      className="rounded bg-[#D4AF37] px-3 py-1 text-xs font-bold text-[#24060F]"
                    >
                      Save Song
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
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
                <textarea
                  value={editingSong.lyricsText}
                  onChange={(e) => setEditingSong({ ...editingSong, lyricsText: e.target.value })}
                  placeholder={"[Verse 1]\nLine one...\nLine two...\n\n[Chorus]\nChorus lines separated by blank lines become separate slides..."}
                  className="flex-1 min-h-[100px] rounded border border-neutral-700 bg-neutral-950 p-2.5 font-mono text-xs text-neutral-200 focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-neutral-500" />
                    <input
                      value={songQuery}
                      onChange={(e) => setSongQuery(e.target.value)}
                      placeholder="Search songs by title, lyrics, author, or tag..."
                      className="w-full rounded-lg border border-neutral-800 bg-neutral-900 py-1.5 pl-8 pr-3 text-xs text-white placeholder-neutral-500 focus:border-[#D4AF37]/60 focus:outline-none"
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
                      })
                    }
                    className="flex items-center gap-1 rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-bold text-[#24060F] hover:bg-[#e5c14d]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Song
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-1 pr-1">
                  {filteredSongs.map((song) => {
                    const isPreviewed = previewSongId === song.id;
                    return (
                    <div
                      key={song.id}
                      draggable
                      onClick={() => onPreviewSong(song)}
                      onDoubleClick={() => onGoLiveSong(song)}
                      onDragStart={(e) =>
                        startLibraryDrag(e, { source: "library", kind: "song", songId: song.id })
                      }
                      title="Click to preview • Double-click for Live • Drag into Schedule or Preview Monitor"
                      className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 transition active:cursor-grabbing ${
                        isPreviewed
                          ? "border-[#D4AF37]/70 bg-[#4A0E1E]/60"
                          : "border-neutral-800/80 bg-neutral-900/60 hover:border-[#D4AF37]/40"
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
                          className="rounded bg-[#D4AF37] px-2.5 py-1 text-[11px] font-bold text-[#24060F]"
                        >
                          Live
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSong(song.id)}
                          title="Delete song"
                          className="rounded p-1 text-neutral-500 hover:bg-red-950/60 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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

        {/* === MEDIA TAB === */}
        {activeTab === "media" && (
          <div className="flex h-full flex-col gap-2 overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-xs text-neutral-400">
                Local images &amp; motion video backgrounds (100% offline).
              </span>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-bold text-[#24060F] hover:bg-[#e5c14d]">
                <Upload className="h-3.5 w-3.5" />
                Import Media
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  onChange={handleMediaFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {media.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-neutral-800 text-xs text-neutral-500">
                No media imported yet. Click "Import Media" to add sermon slides, church graphics, or motion loops.
              </div>
            ) : (
              <div className="grid flex-1 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 overflow-y-auto pr-1">
                {media.map((asset) => (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) =>
                      startLibraryDrag(e, { source: "library", kind: "media", mediaId: asset.id })
                    }
                    title="Drag into Schedule or onto Preview Monitor"
                    className="group relative flex cursor-grab flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 active:cursor-grabbing"
                  >
                    <div className="aspect-video w-full bg-black overflow-hidden">
                      {asset.kind === "video" ? (
                        <video src={asset.src} muted className="h-full w-full object-cover" />
                      ) : (
                        <img src={asset.src} alt={asset.name} className="h-full w-full object-cover" />
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                      <span className="truncate text-[11px] text-neutral-300">{asset.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onAddMediaToSchedule(asset)}
                          className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-200"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => onGoLiveMedia(asset)}
                          className="rounded bg-[#D4AF37] px-1.5 py-0.5 text-[10px] font-bold text-[#24060F]"
                        >
                          Live
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMedia(asset.id)}
                          className="text-neutral-500 hover:text-red-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* === THEMES TAB (SEPARATE THEME SETS PER ITEM TYPE — PRD v1.3) === */}
        {activeTab === "themes" && activeTheme && (
          <div className="grid h-full grid-cols-12 gap-3 overflow-hidden">
            {/* Left: Per-Item-Type Theme Assignment + Theme Presets */}
            <div className="col-span-5 flex flex-col gap-2 overflow-y-auto pr-1">
              <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 p-2 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#F0D78C]">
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
                        ? "border-[#D4AF37] bg-[#4A0E1E]/40"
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

            {/* Right: Per-Item-Type Typography, Colour, Alignment & Background Editor */}
            <div className="col-span-7 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/50 p-3 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#F0D78C]">
                  Edit: {activeTheme.name}
                </span>
                <div className="flex items-center gap-0.5 rounded-md bg-neutral-950 p-0.5 border border-neutral-800">
                  {(["scripture", "song", "slide", "announcement"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setThemeEditKind(k)}
                      className={`rounded px-2 py-0.5 text-[10px] font-bold capitalize ${
                        themeEditKind === k
                          ? "bg-[#D4AF37] text-[#24060F]"
                          : "text-neutral-400 hover:text-white"
                      }`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">BG Start</span>
                  <input
                    type="color"
                    value={activeTheme.background.colorStart}
                    onChange={(e) =>
                      onUpdateTheme({
                        ...activeTheme,
                        background: { ...activeTheme.background, colorStart: e.target.value },
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="h-7 w-full cursor-pointer rounded bg-transparent"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">BG End</span>
                  <input
                    type="color"
                    value={activeTheme.background.colorEnd ?? "#1B050B"}
                    onChange={(e) =>
                      onUpdateTheme({
                        ...activeTheme,
                        background: { ...activeTheme.background, colorEnd: e.target.value },
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="h-7 w-full cursor-pointer rounded bg-transparent"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400 capitalize">{themeEditKind} Text</span>
                  <input
                    type="color"
                    value={activeTheme[themeEditKind].textColor}
                    onChange={(e) =>
                      onUpdateTheme({
                        ...activeTheme,
                        [themeEditKind]: {
                          ...activeTheme[themeEditKind],
                          textColor: e.target.value,
                        },
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="h-7 w-full cursor-pointer rounded bg-transparent"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400 capitalize">{themeEditKind} Accent</span>
                  <input
                    type="color"
                    value={activeTheme[themeEditKind].accentColor}
                    onChange={(e) =>
                      onUpdateTheme({
                        ...activeTheme,
                        [themeEditKind]: {
                          ...activeTheme[themeEditKind],
                          accentColor: e.target.value,
                        },
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="h-7 w-full cursor-pointer rounded bg-transparent"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">Font Family</span>
                  <select
                    value={activeTheme[themeEditKind].fontFamily}
                    onChange={(e) =>
                      onUpdateTheme({
                        ...activeTheme,
                        [themeEditKind]: {
                          ...activeTheme[themeEditKind],
                          fontFamily: e.target.value,
                        },
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
                  >
                    <option value="'Segoe UI', Inter, system-ui, sans-serif">Modern Sans</option>
                    <option value="Georgia, 'Times New Roman', serif">Classic Serif</option>
                    <option value="'Trebuchet MS', Verdana, sans-serif">Clean Sanctuary</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">Align</span>
                  <select
                    value={activeTheme[themeEditKind].align}
                    onChange={(e) =>
                      onUpdateTheme({
                        ...activeTheme,
                        [themeEditKind]: {
                          ...activeTheme[themeEditKind],
                          align: e.target.value as "left" | "center" | "right",
                        },
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
                  >
                    <option value="center">Center</option>
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-neutral-400">
                    Size ({activeTheme[themeEditKind].fontSizePx}px)
                  </span>
                  <input
                    type="range"
                    min={28}
                    max={72}
                    value={activeTheme[themeEditKind].fontSizePx}
                    onChange={(e) =>
                      onUpdateTheme({
                        ...activeTheme,
                        [themeEditKind]: {
                          ...activeTheme[themeEditKind],
                          fontSizePx: Number(e.target.value),
                        },
                        updatedAt: new Date().toISOString(),
                      })
                    }
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {/* === ALERTS & STAGE TAB === */}
        {activeTab === "alerts" && (
          <div className="grid h-full grid-cols-12 gap-3 overflow-y-auto">
            {/* Congregation Urgent Alert */}
            <div className="col-span-12 md:col-span-5 rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F0D78C]">
                  Urgent Congregation Alert (All Screens)
                </span>
                {congregationAlert && (
                  <button
                    type="button"
                    onClick={() => onSetCongregationAlert(null)}
                    className="rounded bg-red-900/60 px-2 py-0.5 text-[11px] text-red-200 hover:bg-red-800"
                  >
                    Clear Alert
                  </button>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={alertInput}
                  onChange={(e) => setAlertInput(e.target.value)}
                  placeholder="e.g., Black Corolla GMB-214-AA blocking gate..."
                  className="flex-1 rounded border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-white"
                />
                <select
                  value={alertSeverity}
                  onChange={(e) => setAlertSeverity(e.target.value as "urgent" | "info")}
                  className="rounded border border-neutral-700 bg-neutral-950 px-2 text-xs text-neutral-200"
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
                  className="flex items-center gap-1 rounded bg-[#D4AF37] px-2.5 py-1.5 text-xs font-bold text-[#24060F]"
                >
                  <Send className="h-3.5 w-3.5" />
                  Push
                </button>
              </div>
              {congregationAlert && (
                <div className="rounded bg-[#4A0E1E]/70 px-2.5 py-1.5 text-xs text-[#FBF7F0]">
                  Active: {congregationAlert.message}
                </div>
              )}
            </div>

            {/* Stage-Only Preacher Note */}
            <div className="col-span-12 md:col-span-4 rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-200">
                  Stage Display Note (Preacher Only)
                </span>
                {stageNote && (
                  <button
                    type="button"
                    onClick={() => onSetStageNote(null)}
                    className="rounded bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-300"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={stageNoteInput}
                  onChange={(e) => setStageNoteInput(e.target.value)}
                  placeholder='e.g., "5 minutes remaining"'
                  className="flex-1 rounded border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 text-xs text-white"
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
                  className="rounded bg-neutral-100 px-2.5 py-1.5 text-xs font-bold text-neutral-950"
                >
                  Send
                </button>
              </div>
              {stageNote && (
                <div className="rounded bg-neutral-800 px-2.5 py-1.5 text-xs text-[#F0D78C]">
                  On Stage: {stageNote.message}
                </div>
              )}
            </div>

            {/* Stage Countdown Timer */}
            <div className="col-span-12 md:col-span-3 rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-xs font-semibold text-neutral-200">
                  <Timer className="h-3.5 w-3.5 text-[#D4AF37]" />
                  Stage Timer
                </span>
                {stageTimer && (
                  <button
                    type="button"
                    onClick={() => onSetStageTimer(null)}
                    className="rounded bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-300"
                  >
                    Stop
                  </button>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={timerLabel}
                  onChange={(e) => setTimerLabel(e.target.value)}
                  className="w-24 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={timerMinutes}
                  onChange={(e) => setTimerMinutes(Number(e.target.value))}
                  className="w-16 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-white"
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
                  className="flex-1 rounded bg-[#D4AF37] px-2 py-1 text-xs font-bold text-[#24060F]"
                >
                  Start
                </button>
              </div>
            </div>
          </div>
        )}

        {/* === PIPELINE (MODULE 1 CONFIGURATION — LIVE MONITORING LIVES IN RIGHT-HAND DOCK) === */}
        {activeTab === "pipeline" && (
          <PipelinePanel
            settings={pipelineSettings}
            onUpdateSettings={onUpdatePipelineSettings}
            statusMessage={pipelineStatusMsg}
            activeEngineLabel={activeEngineLabel}
            telemetry={telemetry}
            auditLog={auditLog}
            onSimulateTranscript={onSimulateTranscript}
          />
        )}

        {/* === AGENTIC STUDIO (MODULE 3: LYRICS, VOICE, SERMON-TO-SLIDES, ARCHIVE & OBS) === */}
        {activeTab === "agentic" && (
          <AgenticPanel
            geminiApiKey={pipelineSettings.geminiApiKey}
            translation={translation}
            activeServiceType={activeServiceType}
            lyricFollowMode={lyricFollowMode}
            onLyricFollowModeChange={onLyricFollowModeChange}
            voiceCommandsEnabled={voiceCommandsEnabled}
            onVoiceCommandsEnabledChange={onVoiceCommandsEnabledChange}
            voiceRequireWake={voiceRequireWake}
            onVoiceRequireWakeChange={onVoiceRequireWakeChange}
            voiceCommandLog={voiceCommandLog}
            sessionTranscriptText={sessionTranscriptText}
            sessionProjectedRefs={sessionProjectedRefs}
            sermonArchives={sermonArchives}
            onSaveArchive={onSaveArchive}
            onDeleteArchive={onDeleteArchive}
            onAddItemsToSchedule={onAddItemsToSchedule}
          />
        )}
      </div>
    </div>
  );
};
