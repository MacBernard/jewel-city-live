import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  List,
  Mic,
  MicOff,
  Monitor,
  Moon,
  Music,
  Pencil,
  Play,
  Plus,
  Presentation,
  Radio,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Tag,
  Square,
  Sun,
  Trash2,
  Tv,
  WifiOff,
  X,
  Compass,
} from "lucide-react";
import {
  AlertBanner,
  TextOverlay,
  AuditLogEntry,
  DetectedVerseHistoryItem,
  DisplayInfo,
  DragItemPayload,
  LivePresentationState,
  LyricFollowSuggestion,
  MediaAsset,
  OutputMode,
  RenderedSlide,
  Schedule,
  CountdownDisplay,
  ScheduleItem,
  ScriptureRef,
  PresentationDeck,
  SermonArchive,
  Song,
  StageNote,
  StageTimer,
  ThemeAssignments,
  ThemeConfig,
  TranscriptHistorySegment,
  VerseDetectionEvent,
  MediaTransportCommand,
  MediaTransportState,
} from "../types/domain";
import { MediaTransport } from "../components/MediaTransport";
import {
  buildTranscriptSessionRecord,
  persistTranscriptSession,
} from "../lib/transcriptHistory";
import { DEFAULT_OUTPUT_RESOLUTION, OutputResolution } from "../lib/slideAutoFit";
import {
  classifyConnection,
  connectionStatusLabel,
  shouldAutoStopListening,
  ConnectionHealthStatus,
} from "../lib/connectionHealth";
import { bibleStore } from "../lib/bibleStore";
import { ensureTranslationInstalled, getBibleSelectOptions } from "../lib/bibleActivation";
import { formatReferenceLabel, parseScriptureReference } from "../lib/bibleParser";
import { presentationBus } from "../lib/eventBus";

import {
  buildScriptureSlides,
  buildSongSlides,
  loadThemeAssignments,
  renderScheduleItemSlides,
  resolveThemeForKind,
  saveThemeAssignments,
} from "../lib/slideRenderer";
import {
  DEFAULT_SCHEDULES,
  DEFAULT_SONGS,
  DEFAULT_THEMES,
  JEWEL_CITY_ROYAL_THEME,
  deleteCollectionItem,
  loadActiveScheduleId,
  loadCollection,
  loadLocalAuditLog,
  loadMediaAssets,
  saveActiveScheduleId,
  saveAuditEntry,
  saveCollectionItem,
} from "../lib/storage";
import {
  clearActiveDragPayload,
  getActiveDragPayload,
  setActiveDragPayload,
} from "../lib/dragSession";
import {
  isTauriRuntime,
  ModelDownloadProgress,
  NativeTranscriptError,
  tauriCloseDisplay,
  tauriGetAppApiKeys,
  tauriLibraryGetInfo,
  tauriListDisplays,
  tauriOpenDisplay,
  tauriSetAppApiKeys,
  tauriWhisperDiagnosticsProbe,
  tauriWhisperDownloadModel,
  tauriWhisperListModels,
  WhisperModelStatus,
  WorkerDiagnostics,
  tauriSetOutputWeb,
} from "../lib/tauriBridge";
import { listen } from "@tauri-apps/api/event";
import { loadApiBibleKey, saveApiBibleKey } from "../lib/apiBibleClient";
import {
  isSafeHttpUrl,
  normalizeMediaAsset,
  parseFeedEmbed,
  resolveMediaAssetUrl,
  resolveMediaThumbUrl,
} from "../lib/mediaLibrary";
import {
  ApiKeyValidationResult,
  IDLE_KEY_VALIDATION,
  validateDeepgramApiKey,
  validateGeminiApiKey,
} from "../lib/pipeline/apiKeyValidator";
import {
  applyUiThemeToDocument,
  loadUiThemePreference,
  ResolvedUiTheme,
  saveUiThemePreference,
  UiThemePreference,
} from "../lib/uiTheme";
import { LibraryInfo } from "../lib/librarySettings";
import { SlideCanvas } from "../components/SlideCanvas";
import { JewelDiamondLogo } from "../components/JewelDiamondLogo";
import { QuickJumpModal } from "../components/QuickJumpModal";
import { DetectedVersesPanel } from "../components/DetectedVersesPanel";
import { DockTab, LibraryDock } from "../components/LibraryDock";
import {
  makeVerseRefKey,
  markDetectedVerseLive,
  recordDetectedVerse,
} from "../lib/detectedVersesHistory";
import {
  AudioSignalTelemetry,
  describeSignalHealth,
  IDLE_TELEMETRY,
} from "../lib/pipeline/audioCapture";
import {
  loadPipelineSettings,
  PipelineSettings,
  savePipelineSettings,
  WhisperModelId,
} from "../lib/pipeline/pipelineSettings";
import { PipelineRunner } from "../lib/pipeline/pipelineRunner";
import { passB2SemanticIndex } from "../lib/pipeline/passB2Semantic";
import { TranscriptSegment } from "../lib/pipeline/transcriptionEngines";
import { AgenticPanel, LyricFollowMode } from "../components/AgenticPanel";
import type { SavedDeck } from "../lib/agentic/sermonToSlides";
import { matchSungLyricSlide } from "../lib/agentic/lyricFollower";
import { parseVoiceCommand } from "../lib/agentic/voiceCommands";
import { SettingsAndShipModal } from "../components/SettingsAndShipModal";
import {
  EasyWorshipEditorModal,
  EasyWorshipEditorMode,
} from "../components/EasyWorshipEditorModal";
import { EasyWorshipImportModal } from "../components/EasyWorshipImportModal";
import { FirstLaunchLibraryModal } from "../components/FirstLaunchLibraryModal";
import {
  OnboardingTour,
  isOnboardingDone,
  markOnboardingDone,
} from "../components/OnboardingTour";
import {
  WebLink,
  loadWebLinks,
  saveWebLinks,
} from "../lib/webLinks";
import {
  ChurchBackupBundle,
  loadRemotePin,
  verifyRemoteCommandPin,
} from "../lib/backupAndRemote";
import {
  loadShortcutMap,
  matchesShortcut,
  saveShortcutMap,
  ShortcutMap,
} from "../lib/shortcuts";
import {
  BUILTIN_LAYOUT_PRESETS,
  clampLayout,
  DEFAULT_OPERATOR_LAYOUT,
  deleteCustomLayoutPreset,
  loadOperatorLayout,
  loadSavedLayoutPresets,
  OperatorLayoutConfig,
  PanelColumnId,
  saveCustomLayoutPreset,
  SavedLayoutPreset,
  saveOperatorLayout,
  SlideViewMode,
} from "../lib/operatorLayout";

export const OperatorDeck: React.FC = () => {
  const [kjvReady, setKjvReady] = useState(false);
  // B53c: bump whenever a Bible translation finishes loading so background loads refresh the UI
  const [bibleStoreVersion, setBibleStoreVersion] = useState(0);
  const [translation, setTranslation] = useState("KJV");
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  // Connection health & idle-timeout protection (PRD P1 roadmap)
  const [healthTick, setHealthTick] = useState(0);
  const lastPipelineActivityAtRef = useRef<number | null>(null);
  const listenStartedAtRef = useRef<number>(Date.now());
  const idleStopInProgressRef = useRef(false);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [mainOutputOpen, setMainOutputOpen] = useState(false);
  const [stageDisplayOpen, setStageDisplayOpen] = useState(false);
  const [libraryPath, setLibraryPath] = useState<string | null>(null);
  const [firstLaunchInfo, setFirstLaunchInfo] = useState<LibraryInfo | null>(null);
  const [showFirstLaunchModal, setShowFirstLaunchModal] = useState(false);

  // Professional Dark/Light Console Appearance (OS preference on first launch, remembered per operator)
  const [uiThemePref, setUiThemePref] = useState<UiThemePreference>(() => loadUiThemePreference());
  const [resolvedUiTheme, setResolvedUiTheme] = useState<ResolvedUiTheme>(() =>
    applyUiThemeToDocument(loadUiThemePreference())
  );

  // Live API key validation states (Bug 9 — Pass B Armed only turns green after key validates)
  const [geminiValidation, setGeminiValidation] =
    useState<ApiKeyValidationResult>(IDLE_KEY_VALIDATION);
  const [deepgramValidation, setDeepgramValidation] =
    useState<ApiKeyValidationResult>(IDLE_KEY_VALIDATION);

  // Collections persisted to SQLite (Tauri) / localStorage (Browser)
  const [songs, setSongs] = useState<Song[]>(DEFAULT_SONGS);
  const [themes, setThemes] = useState<ThemeConfig[]>(DEFAULT_THEMES);
  const [activeThemeId, setActiveThemeId] = useState<string>(JEWEL_CITY_ROYAL_THEME.id);
  const [themeAssignments, setThemeAssignments] = useState<ThemeAssignments>(() =>
    loadThemeAssignments()
  );
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>(DEFAULT_SCHEDULES);
  const [activeScheduleId, setActiveScheduleId] = useState<string>(DEFAULT_SCHEDULES[0].id);

  // Preview selection (strict two-buffer Preview vs Live — PRD v1.3)
  const [selectedItemIndex, setSelectedItemIndex] = useState<number>(0);
  const [previewSlideIndex, setPreviewSlideIndex] = useState<number>(0);
  const [previewOverrideItem, setPreviewOverrideItem] = useState<ScheduleItem | null>(null);
  const [editingScheduleIndex, setEditingScheduleIndex] = useState<number | null>(null);
  const [isDraggingOverSchedule, setIsDraggingOverSchedule] = useState(false);
  const [isDraggingOverPreview, setIsDraggingOverPreview] = useState(false);

  // Flexible resizable/dockable layout & editable shortcut map (PRD v1.3)
  const [layout, setLayout] = useState<OperatorLayoutConfig>(() => loadOperatorLayout());
  const [savedLayouts, setSavedLayouts] = useState<SavedLayoutPreset[]>(() =>
    loadSavedLayoutPresets()
  );
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [newLayoutName, setNewLayoutName] = useState("");
  const [shortcutMap, setShortcutMap] = useState<ShortcutMap>(() => loadShortcutMap());
  const [quickFindFocusTrigger, setQuickFindFocusTrigger] = useState(0);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const leftColRef = useRef<HTMLElement | null>(null);
  const centerColRef = useRef<HTMLDivElement | null>(null);
  const rightColRef = useRef<HTMLDivElement | null>(null);

  // Live output state
  const [outputMode, setOutputMode] = useState<OutputMode>("logo");
  const [liveSlides, setLiveSlides] = useState<RenderedSlide[]>([]);
  const [liveSlideIndex, setLiveSlideIndex] = useState<number>(0);
  const [liveItemTitle, setLiveItemTitle] = useState<string>("Jewel City Church");
  const [liveItemId, setLiveItemId] = useState<string | null>(null);

  // Alerts, stage note, timer
  const [congregationAlert, setCongregationAlert] = useState<AlertBanner | null>(null);
  const [stageNote, setStageNote] = useState<StageNote | null>(null);
  const [stageTimer, setStageTimer] = useState<StageTimer | null>(null);
  const [countdownDisplay, setCountdownDisplay] = useState<CountdownDisplay>(() => {
    try {
      const raw = localStorage.getItem("jcl_v1_countdown_display");
      return raw === "full" || raw === "corner" ? raw : "hidden";
    } catch {
      return "hidden";
    }
  });
  const handleSetCountdownDisplay = (mode: CountdownDisplay) => {
    setCountdownDisplay(mode);
    try {
      localStorage.setItem("jcl_v1_countdown_display", mode);
    } catch {
      // storage unavailable
    }
  };

  // Module 1 Phase 2 Live Scripture Pipeline state
  const [pipelineSettings, setPipelineSettings] = useState<PipelineSettings>(() =>
    loadPipelineSettings()
  );
  const [isListening, setIsListening] = useState(false);
  const [pipelineStatusMsg, setPipelineStatusMsg] = useState(
    "Pipeline idle (click Listen to start live mixer capture)"
  );
  const [activeEngineLabel, setActiveEngineLabel] = useState("Idle");
  const [telemetry, setTelemetry] = useState<AudioSignalTelemetry>(IDLE_TELEMETRY);
  const [transcripts, setTranscripts] = useState<TranscriptSegment[]>([]);
  const [showTranscriptDiag, setShowTranscriptDiag] = useState(false);
  const [listenSeconds, setListenSeconds] = useState(0);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
  const [evaluationWindowText, setEvaluationWindowText] = useState("");
  const [workerDiagnostics, setWorkerDiagnostics] = useState<WorkerDiagnostics | null>(null);
  const [transcriptError, setTranscriptError] = useState<NativeTranscriptError | null>(null);
  const [whisperModels, setWhisperModels] = useState<WhisperModelStatus[]>([]);
  const [downloadingModelId, setDownloadingModelId] = useState<WhisperModelId | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<ModelDownloadProgress | null>(null);
  const [modelDownloadNote, setModelDownloadNote] = useState<string | null>(null);
  const latestWorkerSeqRef = useRef<number>(0);
  const [pendingDetection, setPendingDetection] = useState<{
    event: VerseDetectionEvent;
    latencyMs: number;
  } | null>(null);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>(() => loadLocalAuditLog());
  const runnerRef = useRef<PipelineRunner | null>(null);

  // Module 3 Phase 3 Agentic Layer state
  const [lyricFollowMode, setLyricFollowMode] = useState<LyricFollowMode>("confirm");
  const [lyricSuggestion, setLyricSuggestion] = useState<LyricFollowSuggestion | null>(null);
  const [voiceCommandsEnabled, setVoiceCommandsEnabled] = useState(false);
  const [voiceRequireWake, setVoiceRequireWake] = useState(true);
  const [voiceCommandLog, setVoiceCommandLog] = useState<
    { id: string; time: string; label: string; phrase: string }[]
  >([]);
  const [sessionTranscriptSegs, setSessionTranscriptSegs] = useState<TranscriptSegment[]>([]);
  const sessionTranscriptLines = useMemo(
    () => sessionTranscriptSegs.filter((seg) => seg.isFinal).map((seg) => seg.text.trim()),
    [sessionTranscriptSegs]
  );
  const [sessionProjectedRefs, setSessionProjectedRefs] = useState<string[]>([]);
  const [sermonArchives, setSermonArchives] = useState<SermonArchive[]>([]);
  const [presentations, setPresentations] = useState<SavedDeck[]>([]);
  // B37: the Presentation Library of custom-built decks (masters; schedule items link via deckId)
  const [customPresentations, setCustomPresentations] = useState<PresentationDeck[]>([]);
  const [editingDeck, setEditingDeck] = useState<PresentationDeck | null>(null);
  // B40: a song opened for editing from the Songs tab of the Library dock edits its master via the same rich editor used to create songs.
  const [editingSongMaster, setEditingSongMaster] = useState<Song | null>(null);
  const [transcriptHistoryVersion, setTranscriptHistoryVersion] = useState(0);
  const activeTranscriptSessionRef = useRef<{
    sessionId: string;
    startedAtMs: number;
    engine: string;
    segments: TranscriptHistorySegment[];
  } | null>(null);
  const lastVoiceCmdAtRef = useRef<number>(0);
  const lastLyricTurnAtRef = useRef<number>(0);

  // UI state
  const [dockTab, setDockTab] = useState<DockTab>("scripture");
  // B35: click a scripture item on the schedule -> Scripture tab traces to that exact reference
  const [scriptureFocusRequest, setScriptureFocusRequest] = useState<
    { ref: ScriptureRef; nonce: number } | null
  >(null);
  // B36: click a song item on the schedule -> Songs tab selects + scrolls to it
  const [songFocusRequest, setSongFocusRequest] = useState<
    { songId: string; nonce: number } | null
  >(null);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const newMenuRef = useRef<HTMLDivElement | null>(null);
  const [editorMode, setEditorMode] = useState<EasyWorshipEditorMode | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ewImportOpen, setEwImportOpen] = useState(false);
  const [remotePin, setRemotePin] = useState(() => loadRemotePin());

  // Apply console UI theme and listen to OS preference changes when set to "system"
  useEffect(() => {
    setResolvedUiTheme(applyUiThemeToDocument(uiThemePref));
    if (uiThemePref !== "system" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => setResolvedUiTheme(applyUiThemeToDocument("system"));
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [uiThemePref]);

  const handleChangeUiThemePref = useCallback((pref: UiThemePreference) => {
    setUiThemePref(pref);
    saveUiThemePreference(pref);
    setResolvedUiTheme(applyUiThemeToDocument(pref));
  }, []);

  // Load bundled offline Bibles (KJV + ASV + BBE + WEB) + persisted collections on boot
  useEffect(() => {
    void (async () => {
      try {
        // B53c: KJV loads first so the Scripture tab is usable right after launch even on a
        // slow or low-disk machine; the other bundled translations and cached packs fill in
        // in the background, and the semantic index build waits out the launch burst
        passB2SemanticIndex.deferIndexing(15000);
        await bibleStore.loadBundledTranslation("KJV");
        setKjvReady(true);
        void bibleStore.loadBundledTranslation("ASV");
        void bibleStore.loadBundledTranslation("BBE");
        void bibleStore.loadBundledTranslation("WEB");
        void bibleStore.loadCachedTranslations();
      } catch (err) {
        console.error("Failed to load bundled Bibles:", err);
      }
    })();

    void (async () => {
      const [
        loadedSongs,
        loadedThemes,
        loadedSchedules,
        loadedMedia,
        loadedArchives,
        loadedPresentations,
        loadedCustomPresentations,
        foundDisplays,
        libInfo,
        appKeys,
      ] = await Promise.all([
        loadCollection<Song>("songs", DEFAULT_SONGS),
        loadCollection<ThemeConfig>("themes", DEFAULT_THEMES),
        loadCollection<Schedule>("schedules", DEFAULT_SCHEDULES),
        loadMediaAssets(),
        loadCollection<SermonArchive>("sermon_archives", []),
        loadCollection<SavedDeck>("presentations", []),
        loadCollection<PresentationDeck>("custom_presentations", []),
        tauriListDisplays(),
        tauriLibraryGetInfo().catch(() => null),
        tauriGetAppApiKeys(),
      ]);

      const activeLibPath = libInfo?.libraryPath ?? null;
      setLibraryPath(activeLibPath);

      setSongs(loadedSongs);
      setThemes(loadedThemes);
      const defTheme = loadedThemes.find((t) => t.isDefault) ?? loadedThemes[0];
      if (defTheme) setActiveThemeId(defTheme.id);

      setSchedules(loadedSchedules);
      const savedSchedId = loadActiveScheduleId(loadedSchedules[0]?.id ?? DEFAULT_SCHEDULES[0].id);
      const matched = loadedSchedules.find((s) => s.id === savedSchedId) ?? loadedSchedules[0];
      if (matched) {
        setActiveScheduleId(matched.id);
        setSelectedItemIndex(Math.min(matched.activeItemIndex ?? 0, Math.max(0, matched.items.length - 1)));
      }
      setMedia(loadedMedia.map((m) => normalizeMediaAsset(m, activeLibPath)));
      setSermonArchives(loadedArchives);
      setDisplays(foundDisplays);
      setPresentations(loadedPresentations);
      setCustomPresentations(loadedCustomPresentations);

      // Hydrate API keys from local AppData config.json if saved there and validate on startup
      const currentSettings = loadPipelineSettings();
      const mergedGemini = appKeys?.geminiApiKey || currentSettings.geminiApiKey;
      const mergedDeepgram = appKeys?.deepgramApiKey || currentSettings.deepgramApiKey;
      if (appKeys?.apiBibleKey && !loadApiBibleKey()) {
        saveApiBibleKey(appKeys.apiBibleKey);
      }
      if (
        mergedGemini !== currentSettings.geminiApiKey ||
        mergedDeepgram !== currentSettings.deepgramApiKey
      ) {
        const synced = {
          ...currentSettings,
          geminiApiKey: mergedGemini,
          deepgramApiKey: mergedDeepgram,
        };
        setPipelineSettings(synced);
        savePipelineSettings(synced);
        runnerRef.current?.updateSettings(synced);
      }
      if (mergedGemini.trim()) {
        setGeminiValidation({
          status: "validating",
          message: "Validating...",
          checkedKey: mergedGemini.trim(),
          checkedAt: "",
        });
        void validateGeminiApiKey(mergedGemini).then(setGeminiValidation);
      }
      if (mergedDeepgram.trim()) {
        setDeepgramValidation({
          status: "validating",
          message: "Validating...",
          checkedKey: mergedDeepgram.trim(),
          checkedAt: "",
        });
        void validateDeepgramApiKey(mergedDeepgram).then(setDeepgramValidation);
      }

      if (libInfo?.firstRunPending) {
        setFirstLaunchInfo(libInfo);
        setShowFirstLaunchModal(true);
      }
    })();

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const hydrateCollectionsFromDb = useCallback(async () => {
    const [loadedSongs, loadedThemes, loadedSchedules, loadedMedia, loadedArchives, loadedPresentations,
        loadedCustomPresentations, libInfo] =
      await Promise.all([
        loadCollection<Song>("songs", DEFAULT_SONGS),
        loadCollection<ThemeConfig>("themes", DEFAULT_THEMES),
        loadCollection<Schedule>("schedules", DEFAULT_SCHEDULES),
        loadMediaAssets(),
        loadCollection<SermonArchive>("sermon_archives", []),
        loadCollection<SavedDeck>("presentations", []),
        loadCollection<PresentationDeck>("custom_presentations", []),
        tauriLibraryGetInfo().catch(() => null),
      ]);

    const activeLibPath = libInfo?.libraryPath ?? null;
    setLibraryPath(activeLibPath);
    setSongs(loadedSongs);
    setThemes(loadedThemes);
    const defTheme = loadedThemes.find((t) => t.isDefault) ?? loadedThemes[0];
    if (defTheme) setActiveThemeId(defTheme.id);

    setSchedules(loadedSchedules);
    const savedSchedId = loadActiveScheduleId(loadedSchedules[0]?.id ?? DEFAULT_SCHEDULES[0].id);
    const matched = loadedSchedules.find((s) => s.id === savedSchedId) ?? loadedSchedules[0];
    if (matched) {
      setActiveScheduleId(matched.id);
      setSelectedItemIndex(
        Math.min(matched.activeItemIndex ?? 0, Math.max(0, matched.items.length - 1))
      );
    }
    setMedia(loadedMedia.map((m) => normalizeMediaAsset(m, activeLibPath)));
    setSermonArchives(loadedArchives);
    setPresentations(loadedPresentations);
      setCustomPresentations(loadedCustomPresentations);
  }, []);

  const activeSchedule = useMemo(
    () => schedules.find((s) => s.id === activeScheduleId) ?? schedules[0],
    [schedules, activeScheduleId]
  );

  const selectedItem = previewOverrideItem ?? activeSchedule?.items[selectedItemIndex] ?? null;

  // Derive active projection output resolution from connected secondary display (Item 17)
  const outputResolution: OutputResolution = useMemo(() => {
    const secondary = displays.find((d) => !d.is_primary) ?? displays[0];
    if (secondary && secondary.width >= 640 && secondary.height >= 360) {
      return { width: secondary.width, height: secondary.height };
    }
    return DEFAULT_OUTPUT_RESOLUTION;
  }, [displays]);

  // Latest-value ref so the theme-sync effect below can preserve the operator's position
  const liveSlideIndexRef = useRef(liveSlideIndex);
  liveSlideIndexRef.current = liveSlideIndex;

  useEffect(
    () => bibleStore.onTranslationLoaded(() => setBibleStoreVersion((v) => v + 1)),
    []
  );

  const previewSlides = useMemo(() => {
    if (!selectedItem) return [];
    // Re-evaluate once KJV finishes loading and again as background translations land
    void kjvReady;
    void bibleStoreVersion;
    return renderScheduleItemSlides(
      selectedItem,
      songs,
      media,
      themes,
      themeAssignments,
      libraryPath,
      outputResolution
    );
  }, [selectedItem, songs, media, themes, themeAssignments, kjvReady, bibleStoreVersion, libraryPath, outputResolution]);

  // B32: a saved theme (or default-per-type change) must restyle the live output immediately,
  // not only after the operator re-presses Go Live. Rebuild the live item's slides in place,
  // keeping the operator on the same slide position. One-off pushes without a schedule item
  // (media assets) keep their snapshot.
  useEffect(() => {
    if (!liveItemId) return;
    // Cover both live sources: a schedule item and a quick-find / preview-override go-live
    // (scripture and song Go Live buttons create `preview-*` items that live outside schedules).
    const liveItem =
      schedules
        .flatMap((schedule) => schedule.items)
        .find((candidate) => candidate.id === liveItemId) ??
      (previewOverrideItem && previewOverrideItem.id === liveItemId ? previewOverrideItem : null);
    if (!liveItem) return;
    const slides = renderScheduleItemSlides(
      liveItem,
      songs,
      media,
      themes,
      themeAssignments,
      libraryPath,
      outputResolution
    );
    if (slides.length === 0) return;
    setLiveSlides(slides);
    setLiveSlideIndex((prev) => Math.min(prev, slides.length - 1));
  }, [
    themes,
    themeAssignments,
    songs,
    media,
    libraryPath,
    outputResolution,
    liveItemId,
    schedules,
    previewOverrideItem,
  ]);

  const previewSlide = previewSlides[previewSlideIndex] ?? previewSlides[0] ?? null;
  const liveSlide = liveSlides[liveSlideIndex] ?? null;
  const nextLiveSlide = liveSlides[liveSlideIndex + 1] ?? null;

  // Roadmap P1: live media transport. The output window reports playback state over
  // the bus; the console publishes play/pause/seek/loop commands back to it.
  // Roadmap P1: first-launch guided onboarding tour, restartable from the header compass button.
  const [tourOpen, setTourOpen] = useState(() => !isOnboardingDone());
  const closeTour = useCallback(() => {
    markOnboardingDone();
    setTourOpen(false);
  }, []);
  // Lower thirds & text overlays: name/title straps projectable over any live content.
  const [textOverlays, setTextOverlays] = useState<TextOverlay[]>(() => {
    try {
      const raw = localStorage.getItem("jcl_v1_text_overlays");
      return raw ? (JSON.parse(raw) as TextOverlay[]) : [];
    } catch {
      return [];
    }
  });
  const [activeTextOverlay, setActiveTextOverlay] = useState<TextOverlay | null>(null);
  const persistTextOverlays = useCallback((next: TextOverlay[]) => {
    setTextOverlays(next);
    try {
      localStorage.setItem("jcl_v1_text_overlays", JSON.stringify(next));
    } catch {
      // storage unavailable: straps stay in memory for this session
    }
  }, []);

  const [lowerThirdOpen, setLowerThirdOpen] = useState(false);
  // Anchor captured at click time so the popover can render with position:fixed;
  // the header's overflow-x-auto would otherwise clip an absolutely-positioned panel.
  const [lowerThirdAnchor, setLowerThirdAnchor] = useState({ left: 0, top: 48 });
  const [strapDraft, setStrapDraft] = useState<{ name: string; title: string; topic: string }>({
    name: "",
    title: "",
    topic: "",
  });


  const [liveMediaState, setLiveMediaState] = useState<MediaTransportState | null>(null);
  const publishMediaControl = useCallback((cmd: MediaTransportCommand) => {
    presentationBus.publish({ type: "MEDIA_CONTROL", payload: cmd });
  }, []);
  useEffect(
    () =>
      presentationBus.subscribe((event) => {
        if (event.type === "MEDIA_STATE") setLiveMediaState(event.payload);
      }),
    []
  );

  // Roadmap P1: song section auto-advance. A song section with an auto-advance
  // value moves to the next live slide after N seconds of being live.
  const currentLiveSlideId = liveSlides[liveSlideIndex]?.id;
  const currentAutoAdvanceSec = liveSlides[liveSlideIndex]?.autoAdvanceSec;
  const liveSlidesCount = liveSlides.length;
  useEffect(() => {
    if (outputMode !== "live") return;
    if (!currentAutoAdvanceSec || currentAutoAdvanceSec <= 0) return;
    const timer = window.setTimeout(() => {
      if (liveSlideIndex + 1 < liveSlidesCount) setLiveSlideIndex(liveSlideIndex + 1);
    }, currentAutoAdvanceSec * 1000);
    return () => window.clearTimeout(timer);
  }, [outputMode, liveSlideIndex, currentLiveSlideId, currentAutoAdvanceSec, liveSlidesCount]);

  const livePresentationState: LivePresentationState = useMemo(
    () => ({
      outputMode,
      liveItemTitle,
      liveSlide,
      nextSlide: nextLiveSlide,
      slideIndex: liveSlideIndex,
      totalSlides: liveSlides.length,
      congregationAlert,
      stageNote,
      timer: stageTimer,
      countdownDisplay,
      textOverlay: activeTextOverlay,
      updatedAt: new Date().toISOString(),
    }),
    [
      outputMode,
      liveItemTitle,
      liveSlide,
      nextLiveSlide,
      liveSlideIndex,
      liveSlides.length,
      congregationAlert,
      stageNote,
      stageTimer,
      countdownDisplay,
      activeTextOverlay,
    ]
  );

  // Sync every presentation change over the local WebSocket / BroadcastChannel event bus
  useEffect(() => {
    presentationBus.publish({ type: "STATE_SYNC", payload: livePresentationState });
  }, [livePresentationState]);

  // B38: most sites refuse to load inside an iframe, so while a non-YouTube web link is
  // live the Main Output webview itself navigates to the real page (set_output_web).
  // The deck keeps running while the output is on the external page, so it drives the
  // trip back when the live item changes to anything else.
  const webNavTargetRef = useRef<string | null>(null);
  useEffect(() => {
    const slide = livePresentationState.liveSlide;
    let target: string | null = null;
    if (slide && slide.mediaKind === "feed" && slide.mediaSrc && isSafeHttpUrl(slide.mediaSrc)) {
      if (parseFeedEmbed(slide.mediaSrc).kind === "iframe") target = slide.mediaSrc;
    }
    if (target !== webNavTargetRef.current) {
      webNavTargetRef.current = target;
      void tauriSetOutputWeb(target);
    }
  }, [livePresentationState]);

  // Respond to REQUEST_SYNC and PIN-verified REMOTE_COMMAND events from Phone Remote / Stage PC
  const remoteActionRef = useRef<(cmd: import("../types/domain").RemoteCommandPayload) => void>(() => {});
  useEffect(() => {
    remoteActionRef.current = (payload) => {
      if (!verifyRemoteCommandPin(payload, remotePin)) return;
      switch (payload.command) {
        case "next":
          stepLive(1);
          break;
        case "prev":
          stepLive(-1);
          break;
        case "black":
          setOutputMode("black");
          break;
        case "clear":
          setOutputMode("clear");
          break;
        case "logo":
          setOutputMode("logo");
          break;
        case "live":
          setOutputMode("live");
          break;
        case "cycle_translation":
          handleCycleTranslation(1);
          break;
        case "jump_scripture":
          if (payload.scriptureQuery) {
            const parsed = parseScriptureReference(payload.scriptureQuery);
            if (parsed) {
              handleGoLiveScripture({
                book: parsed.book,
                chapter: parsed.chapter,
                verseStart: parsed.verseStart,
                verseEnd: parsed.verseEnd,
                translation,
              });
            }
          }
          break;
      }
    };
  });

  useEffect(() => {
    return presentationBus.subscribe((event) => {
      if (event.type === "REQUEST_SYNC") {
        presentationBus.publish({ type: "STATE_SYNC", payload: livePresentationState });
      } else if (event.type === "REMOTE_COMMAND") {
        remoteActionRef.current(event.payload);
      }
    });
  }, [livePresentationState]);

  const persistSchedule = useCallback(
    (updated: Schedule) => {
      const next = schedules.map((s) => (s.id === updated.id ? updated : s));
      setSchedules(next);
      void saveCollectionItem("schedules", updated, next);
    },
    [schedules]
  );

  // B37: build a schedule item from a Presentation Library deck (the link stays via deckId)
  const deckToScheduleItem = useCallback((deck: PresentationDeck): ScheduleItem => {
    return {
      id: `item-${crypto.randomUUID()}`,
      kind: "slide",
      title: deck.name,
      subtitle: `Presentation (${deck.slides.length} slides)`,
      customSlides: deck.slides,
      deckId: deck.id,
      themeId: deck.themeId,
    };
  }, []);

  // B37 two-edit rule: saving a library MASTER updates the deck and every linked schedule
  // copy the operator has not personally edited (deckEdited stays false).
  const handleSaveDeckMaster = useCallback(
    (savedItem: ScheduleItem, deckId: string) => {
      const now = new Date().toISOString();
      const prev = customPresentations.find((d) => d.id === deckId);
      const deck: PresentationDeck = {
        id: deckId,
        name: savedItem.title,
        slides: savedItem.customSlides ?? [],
        themeId: savedItem.themeId ?? prev?.themeId,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
      };
      const nextDecks = prev
        ? customPresentations.map((d) => (d.id === deckId ? deck : d))
        : [deck, ...customPresentations];
      setCustomPresentations(nextDecks);
      void saveCollectionItem("custom_presentations", deck, nextDecks);
      const before = schedules;
      const nextSchedules = before.map((sch) => {
        if (!sch.items.some((it) => it.deckId === deckId)) return sch;
        const items = sch.items.map((it) =>
          it.deckId === deckId && !it.deckEdited
            ? {
                ...it,
                title: deck.name,
                subtitle: `Presentation (${deck.slides.length} slides)`,
                customSlides: deck.slides,
                themeId: deck.themeId,
              }
            : it
        );
        return { ...sch, items, updatedAt: now };
      });
      setSchedules(nextSchedules);
      nextSchedules.forEach((sch, i) => {
        if (nextSchedules[i] !== before[i]) {
          void saveCollectionItem("schedules", sch, nextSchedules);
        }
      });
    },
    [customPresentations, schedules]
  );

  // Push any slide array live
  const pushLive = useCallback(
    (slides: RenderedSlide[], index: number, title: string, itemId: string | null = null) => {
      if (slides.length === 0) return;
      const safeIdx = Math.max(0, Math.min(index, slides.length - 1));
      setLiveSlides(slides);
      setLiveSlideIndex(safeIdx);
      setLiveItemTitle(title);
      setLiveItemId(itemId);
      setLyricSuggestion(null);
      setOutputMode("live");
    },
    []
  );

  const handleGoLivePreview = useCallback(
    (slideIdx?: number) => {
      if (!selectedItem || previewSlides.length === 0) return;
      const idx = slideIdx ?? previewSlideIndex;
      pushLive(previewSlides, idx, selectedItem.title, selectedItem.id);
      if (activeSchedule) {
        persistSchedule({
          ...activeSchedule,
          activeItemIndex: selectedItemIndex,
          activeSlideIndex: idx,
          updatedAt: new Date().toISOString(),
        });
      }
    },
    [
      selectedItem,
      previewSlides,
      previewSlideIndex,
      pushLive,
      activeSchedule,
      persistSchedule,
      selectedItemIndex,
    ]
  );

  const handlePreviewScripture = useCallback((ref: ScriptureRef) => {
    const label = `${formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd)} (${ref.translation})`;
    setPreviewOverrideItem({
      id: `preview-scripture-${ref.book}-${ref.chapter}-${ref.verseStart}-${ref.verseEnd}-${ref.translation}`,
      kind: "scripture",
      title: label,
      scriptureRef: ref,
    });
    setPreviewSlideIndex(0);
  }, []);

  const handlePreviewSong = useCallback((song: Song) => {
    setPreviewOverrideItem({
      id: `preview-song-${song.id}`,
      kind: "song",
      title: song.title,
      subtitle: song.author,
      songId: song.id,
    });
    setPreviewSlideIndex(0);
  }, []);

  const handleGoLiveScripture = useCallback(
    (ref: ScriptureRef) => {
      const previewRef =
        previewOverrideItem?.kind === "scripture" ? previewOverrideItem.scriptureRef : null;
      const matchesPreview =
        previewRef &&
        previewRef.book === ref.book &&
        previewRef.chapter === ref.chapter &&
        previewRef.verseStart === ref.verseStart &&
        previewRef.verseEnd === ref.verseEnd &&
        previewRef.translation === ref.translation;

      const label = `${formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd)} (${ref.translation})`;
      setSessionProjectedRefs((prev) => (prev.includes(label) ? prev : [...prev, label]));

      if (previewOverrideItem && matchesPreview && previewSlides.length > 0) {
        const idx = Math.max(0, Math.min(previewSlideIndex, previewSlides.length - 1));
        pushLive(previewSlides, idx, previewOverrideItem.title, previewOverrideItem.id);
        return;
      }

      const nextPreviewItem: ScheduleItem = {
        id: `preview-scripture-${ref.book}-${ref.chapter}-${ref.verseStart}-${ref.verseEnd}-${ref.translation}`,
        kind: "scripture",
        title: label,
        scriptureRef: ref,
      };
      setPreviewOverrideItem(nextPreviewItem);
      setPreviewSlideIndex(0);

      const theme = resolveThemeForKind("scripture", themes, themeAssignments);
      const slides = buildScriptureSlides(ref, theme, { resolution: outputResolution });
      pushLive(slides, 0, label, nextPreviewItem.id);
    },
    [
      previewOverrideItem,
      previewSlides,
      previewSlideIndex,
      themes,
      themeAssignments,
      outputResolution,
      pushLive,
    ]
  );

  /**
   * One-keystroke translation switcher (PRD v1.1):
   * Switches active translation, updates previewed scripture if any, and immediately re-projects live scripture.
   */
  const handleSwitchTranslation = useCallback(
    (nextCode: string) => {
      const upper = nextCode.toUpperCase();
      setTranslation(upper);
      if (previewOverrideItem?.kind === "scripture" && previewOverrideItem.scriptureRef) {
        const nextRef = { ...previewOverrideItem.scriptureRef, translation: upper };
        handlePreviewScripture(nextRef);
      }
      const current = liveSlides[liveSlideIndex];
      if (current?.kind === "scripture" && current.scriptureRef && outputMode === "live") {
        handleGoLiveScripture({
          ...current.scriptureRef,
          translation: upper,
        });
      }
    },
    [
      previewOverrideItem,
      handlePreviewScripture,
      liveSlides,
      liveSlideIndex,
      outputMode,
      handleGoLiveScripture,
    ]
  );

  const handleCycleTranslation = useCallback(
    (delta: 1 | -1 = 1) => {
      const nextCode = bibleStore.cycleInstalledTranslation(translation, delta);
      if (nextCode !== translation) {
        handleSwitchTranslation(nextCode);
      }
    },
    [translation, handleSwitchTranslation]
  );

  // B39: download & switch to a translation the saved API.Bible key carries, straight from the toolbar.
  const [bibleDlCode, setBibleDlCode] = useState<string | null>(null);

  const handleActivateBible = useCallback(
    async (code: string) => {
      if (bibleDlCode) return;
      setBibleDlCode(code);
      try {
        await ensureTranslationInstalled(code);
        handleSwitchTranslation(code);
      } catch (err) {
        console.warn(`Could not activate ${code}:`, err);
      } finally {
        setBibleDlCode(null);
      }
    },
    [bibleDlCode, handleSwitchTranslation]
  );

  const handleGoLiveSong = useCallback(
    (song: Song) => {
      const matchesPreview =
        previewOverrideItem?.kind === "song" && previewOverrideItem.songId === song.id;
      if (previewOverrideItem && matchesPreview && previewSlides.length > 0) {
        const idx = Math.max(0, Math.min(previewSlideIndex, previewSlides.length - 1));
        pushLive(previewSlides, idx, previewOverrideItem.title, previewOverrideItem.id);
        return;
      }

      const nextPreviewItem: ScheduleItem = {
        id: `preview-song-${song.id}`,
        kind: "song",
        title: song.title,
        subtitle: song.author,
        songId: song.id,
      };
      setPreviewOverrideItem(nextPreviewItem);
      setPreviewSlideIndex(0);

      const theme = resolveThemeForKind("song", themes, themeAssignments);
      const slides = buildSongSlides(song, theme, { resolution: outputResolution });
      pushLive(slides, 0, song.title, nextPreviewItem.id);
    },
    [
      previewOverrideItem,
      previewSlides,
      previewSlideIndex,
      themes,
      themeAssignments,
      outputResolution,
      pushLive,
    ]
  );

  // B52: presentations preview or go live straight from the Presentation Library,
  // no schedule detour needed.
  const handlePreviewDeck = useCallback((item: ScheduleItem) => {
    setPreviewOverrideItem(item);
    setPreviewSlideIndex(0);
  }, []);

  const handleGoLiveDeck = useCallback(
    (item: ScheduleItem) => {
      const matchesPreview = previewOverrideItem?.id === item.id;
      if (previewOverrideItem && matchesPreview && previewSlides.length > 0) {
        const idx = Math.max(0, Math.min(previewSlideIndex, previewSlides.length - 1));
        pushLive(previewSlides, idx, previewOverrideItem.title, previewOverrideItem.id);
        return;
      }
      setPreviewOverrideItem(item);
      setPreviewSlideIndex(0);
      const slides = renderScheduleItemSlides(
        item,
        songs,
        media,
        themes,
        themeAssignments,
        libraryPath,
        outputResolution
      );
      pushLive(slides, 0, item.title, item.id);
    },
    [
      previewOverrideItem,
      previewSlides,
      previewSlideIndex,
      songs,
      media,
      themes,
      themeAssignments,
      libraryPath,
      outputResolution,
      pushLive,
    ]
  );

  const handlePreviewMedia = useCallback((asset: MediaAsset) => {
    setPreviewOverrideItem({
      id: `preview-media-${asset.id}`,
      kind: "media",
      title: asset.name,
      subtitle: asset.folder,
      mediaId: asset.id,
    });
    setPreviewSlideIndex(0);
  }, []);

  const handleGoLiveMedia = useCallback(
    (asset: MediaAsset) => {
      const theme = resolveThemeForKind("media", themes, themeAssignments);
      const slide: RenderedSlide = {
        id: `media-live-${asset.id}`,
        kind: "media",
        label: asset.name,
        body: "",
        mediaSrc: resolveMediaAssetUrl(asset, libraryPath),
        mediaKind: asset.kind,
        mediaPosterSrc: resolveMediaThumbUrl(asset, libraryPath) ?? undefined,
        theme,
      };
      pushLive([slide], 0, asset.name, null);
    },
    [themes, themeAssignments, libraryPath, pushLive]
  );

  const handleSaveAndValidateGeminiKey = useCallback(
    async (rawKey: string): Promise<ApiKeyValidationResult> => {
      const trimmed = rawKey.trim();
      const next: PipelineSettings = { ...pipelineSettings, geminiApiKey: trimmed };
      setPipelineSettings(next);
      savePipelineSettings(next);
      runnerRef.current?.updateSettings(next);
      void tauriSetAppApiKeys({
        geminiApiKey: trimmed,
        deepgramApiKey: next.deepgramApiKey,
        apiBibleKey: loadApiBibleKey(),
      }).catch(() => {});

      if (!trimmed) {
        setGeminiValidation(IDLE_KEY_VALIDATION);
        return IDLE_KEY_VALIDATION;
      }

      setGeminiValidation({
        status: "validating",
        message: "Validating...",
        checkedKey: trimmed,
        checkedAt: "",
      });
      const result = await validateGeminiApiKey(trimmed);
      setGeminiValidation(result);
      return result;
    },
    [pipelineSettings]
  );

  const handleSaveAndValidateDeepgramKey = useCallback(
    async (rawKey: string): Promise<ApiKeyValidationResult> => {
      const trimmed = rawKey.trim();
      const next: PipelineSettings = { ...pipelineSettings, deepgramApiKey: trimmed };
      setPipelineSettings(next);
      savePipelineSettings(next);
      runnerRef.current?.updateSettings(next);
      void tauriSetAppApiKeys({
        geminiApiKey: next.geminiApiKey,
        deepgramApiKey: trimmed,
        apiBibleKey: loadApiBibleKey(),
      }).catch(() => {});

      if (!trimmed) {
        setDeepgramValidation(IDLE_KEY_VALIDATION);
        return IDLE_KEY_VALIDATION;
      }

      setDeepgramValidation({
        status: "validating",
        message: "Validating...",
        checkedKey: trimmed,
        checkedAt: "",
      });
      const result = await validateDeepgramApiKey(trimmed);
      setDeepgramValidation(result);
      return result;
    },
    [pipelineSettings]
  );

  const handleRevalidateKeys = useCallback(() => {
    const gKey = pipelineSettings.geminiApiKey.trim();
    if (gKey) {
      setGeminiValidation({
        status: "validating",
        message: "Validating...",
        checkedKey: gKey,
        checkedAt: "",
      });
      void validateGeminiApiKey(gKey).then(setGeminiValidation);
    } else {
      setGeminiValidation(IDLE_KEY_VALIDATION);
    }

    const dKey = pipelineSettings.deepgramApiKey.trim();
    if (dKey) {
      setDeepgramValidation({
        status: "validating",
        message: "Validating...",
        checkedKey: dKey,
        checkedAt: "",
      });
      void validateDeepgramApiKey(dKey).then(setDeepgramValidation);
    } else {
      setDeepgramValidation(IDLE_KEY_VALIDATION);
    }
  }, [pipelineSettings.geminiApiKey, pipelineSettings.deepgramApiKey]);

  // Step slide or step verse when live on Scripture
  const stepLive = useCallback(
    (delta: -1 | 1) => {
      if (liveSlides.length === 0) return;
      const nextIdx = liveSlideIndex + delta;
      if (nextIdx >= 0 && nextIdx < liveSlides.length) {
        setLiveSlideIndex(nextIdx);
        setLyricSuggestion(null);
        setOutputMode("live");
        return;
      }
      // If at the edge of a live Scripture slide, seamlessly step to the next/previous Bible verse!
      const current = liveSlides[liveSlideIndex];
      if (current?.kind === "scripture" && current.scriptureRef) {
        const stepped = bibleStore.stepVerse(current.scriptureRef, delta);
        if (stepped) {
          handleGoLiveScripture(stepped);
        }
      }
    },
    [liveSlides, liveSlideIndex, handleGoLiveScripture]
  );

  const updateActiveScheduleDetectedVerses = useCallback(
    (updater: (prev: DetectedVerseHistoryItem[]) => DetectedVerseHistoryItem[]) => {
      setSchedules((prevSchedules) => {
        const targetId = activeScheduleId || prevSchedules[0]?.id;
        const idx = prevSchedules.findIndex((s) => s.id === targetId);
        if (idx === -1) return prevSchedules;
        const target = prevSchedules[idx];
        const nextVerses = updater(target.detectedVerses ?? []);
        const updatedSchedule: Schedule = {
          ...target,
          detectedVerses: nextVerses,
          updatedAt: new Date().toISOString(),
        };
        const nextSchedules = prevSchedules.map((s, i) => (i === idx ? updatedSchedule : s));
        void saveCollectionItem("schedules", updatedSchedule, nextSchedules);
        return nextSchedules;
      });
    },
    [activeScheduleId]
  );

  // Live session timer (00:00) & bottom-anchored transcript auto-scroll (Pewbeam-style)
  useEffect(() => {
    if (!isListening) {
      setListenSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setListenSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isListening]);

  useEffect(() => {
    const el = transcriptScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcripts]);

  // Handle Module 1 Pipeline detection (Pass A, Pass B2, or Pass B)
  const handlePipelineDetection = useCallback(
    (ev: VerseDetectionEvent, latencyMs: number) => {
      // Pewbeam-style Book + Chapter auto-queue: when the preacher cites a chapter without a verse
      // (e.g. "Genesis 8"), queue verse 1 into the Service Schedule without hijacking the Live screen.
      if (ev.chapterOnly) {
        const queuedRef: ScriptureRef = {
          book: ev.book,
          chapter: ev.chapter,
          verseStart: ev.verseStart,
          verseEnd: ev.verseEnd,
          translation,
        };
        const title = `${formatReferenceLabel(
          queuedRef.book,
          queuedRef.chapter,
          queuedRef.verseStart,
          queuedRef.verseEnd
        )} (${queuedRef.translation})`;
        setSchedules((prevSchedules) => {
          const targetId = activeScheduleId || prevSchedules[0]?.id;
          const idx = prevSchedules.findIndex((s) => s.id === targetId);
          if (idx === -1) return prevSchedules;
          const target = prevSchedules[idx];
          const alreadyQueued = target.items.some(
            (it) =>
              it.kind === "scripture" &&
              it.scriptureRef?.book === queuedRef.book &&
              it.scriptureRef?.chapter === queuedRef.chapter &&
              it.scriptureRef?.verseStart === queuedRef.verseStart
          );
          if (alreadyQueued) return prevSchedules;
          const updatedSchedule: Schedule = {
            ...target,
            items: [
              ...target.items,
              {
                id: `item-${crypto.randomUUID()}`,
                kind: "scripture",
                title,
                scriptureRef: queuedRef,
              },
            ],
            updatedAt: new Date().toISOString(),
          };
          const nextSchedules = prevSchedules.map((s, i) => (i === idx ? updatedSchedule : s));
          void saveCollectionItem("schedules", updatedSchedule, nextSchedules);
          return nextSchedules;
        });
        updateActiveScheduleDetectedVerses((prev) =>
          recordDetectedVerse(prev, { event: ev, translation, status: "pending" })
        );
        return;
      }

      if (
        pipelineSettings.confirmMode === "auto_project" &&
        ev.confidence >= pipelineSettings.autoProjectThreshold
      ) {
        handleGoLiveScripture({
          book: ev.book,
          chapter: ev.chapter,
          verseStart: ev.verseStart,
          verseEnd: ev.verseEnd,
          translation,
        });
        updateActiveScheduleDetectedVerses((prev) =>
          recordDetectedVerse(prev, { event: ev, translation, status: "live" })
        );
        const entry: AuditLogEntry = {
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          transcriptSnippet: ev.transcriptSnippet,
          reference: ev.referenceLabel,
          pass: ev.pass,
          confidence: ev.confidence,
          action: "auto_projected",
          latencyMs,
        };
        setAuditLog((prev) => {
          const updated = [entry, ...prev];
          void saveAuditEntry(entry, updated);
          return updated;
        });
      } else {
        updateActiveScheduleDetectedVerses((prev) =>
          recordDetectedVerse(prev, { event: ev, translation, status: "pending" })
        );
        setPendingDetection({ event: ev, latencyMs });
      }
    },
    [
      pipelineSettings.confirmMode,
      pipelineSettings.autoProjectThreshold,
      handleGoLiveScripture,
      translation,
      activeScheduleId,
      updateActiveScheduleDetectedVerses,
    ]
  );

  const detectionHandlerRef = useRef(handlePipelineDetection);
  useEffect(() => {
    detectionHandlerRef.current = handlePipelineDetection;
  }, [handlePipelineDetection]);

  // Unified Module 3 transcript consumer: Lyric Following + Toggleable Voice Commands + Sermon Recorder
  const handleModule3Transcript = useCallback(
    (seg: TranscriptSegment) => {
      // Never pollute sermon archive transcripts or trigger live booth actions from Simulator tests
      if (seg.engine === "Simulator") return;

      if (seg.text.trim()) {
        // Stable-id streaming: an utterance's segments share one id, so update in place
        // instead of stacking a fresh line for every partial.
        setSessionTranscriptSegs((prev) => {
          const idx = prev.findIndex((p) => p.id === seg.id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = seg;
            return copy;
          }
          return [...prev, seg];
        });
      }

      // 1. Toggleable Voice Commands (with 2.5s safety debounce)
      if (voiceCommandsEnabled && seg.isFinal) {
        const now = Date.now();
        if (now - lastVoiceCmdAtRef.current >= 2500) {
          const match = parseVoiceCommand(seg.text, voiceRequireWake);
          if (match) {
            lastVoiceCmdAtRef.current = now;
            setVoiceCommandLog((prev) => [
              {
                id: crypto.randomUUID(),
                time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
                label: match.label,
                phrase: match.matchedPhrase,
              },
              ...prev.slice(0, 19),
            ]);
            switch (match.action.type) {
              case "next":
                stepLive(1);
                break;
              case "prev":
                stepLive(-1);
                break;
              case "clear":
                setOutputMode("clear");
                break;
              case "black":
                setOutputMode("black");
                break;
              case "logo":
                setOutputMode("logo");
                break;
              case "live":
                setOutputMode("live");
                break;
              case "switch_translation":
                if (match.action.code) {
                  // Only switch if the requested translation is actually installed; never silently cycle to a random Bible
                  if (bibleStore.isInstalled(match.action.code)) {
                    handleSwitchTranslation(match.action.code);
                  } else {
                    setPipelineStatusMsg(
                      `Voice command ignored: ${match.action.code} is not installed.`
                    );
                  }
                } else {
                  handleCycleTranslation(1);
                }
                break;
            }
            return;
          }
        }
      }

      // 2. Lyric Following (only on finalized segments when live on a Song)
      if (
        seg.isFinal &&
        lyricFollowMode !== "off" &&
        outputMode === "live" &&
        liveSlides[liveSlideIndex]?.kind === "song"
      ) {
        const suggestion = matchSungLyricSlide(seg.text, liveSlides, liveSlideIndex);
        if (suggestion && suggestion.targetSlideIndex < liveSlides.length) {
          if (lyricFollowMode === "auto") {
            const now = Date.now();
            if (now - lastLyricTurnAtRef.current >= 4000) {
              lastLyricTurnAtRef.current = now;
              setLiveSlideIndex(suggestion.targetSlideIndex);
              setLyricSuggestion(null);
            }
          } else {
            setLyricSuggestion(suggestion);
          }
        }
      }
    },
    [
      voiceCommandsEnabled,
      voiceRequireWake,
      lyricFollowMode,
      outputMode,
      liveSlides,
      liveSlideIndex,
      stepLive,
      handleSwitchTranslation,
      handleCycleTranslation,
    ]
  );

  const module3TranscriptRef = useRef(handleModule3Transcript);
  useEffect(() => {
    module3TranscriptRef.current = handleModule3Transcript;
  }, [handleModule3Transcript]);

  // Item 15: Persist every Listen session's raw segmented transcript to daily JSON file (append-only per service day)
  const flushActiveTranscriptSession = useCallback(async (finalize = false) => {
    const active = activeTranscriptSessionRef.current;
    if (!active) return;
    if (active.segments.length === 0) {
      if (finalize) activeTranscriptSessionRef.current = null;
      return;
    }
    const record = buildTranscriptSessionRecord({
      id: active.sessionId,
      startedAtMs: active.startedAtMs,
      endedAtMs: Date.now(),
      engine: active.engine,
      segments: active.segments,
    });
    if (finalize) {
      activeTranscriptSessionRef.current = null;
    }
    await persistTranscriptSession(record);
    setTranscriptHistoryVersion((v) => v + 1);
  }, []);

  const recordTranscriptHistorySegment = useCallback(
    (seg: TranscriptSegment) => {
      if (!seg.isFinal || seg.engine === "Simulator") return;
      const clean = seg.text.trim();
      if (!clean) return;
      const now = seg.timestampMs || Date.now();
      if (!activeTranscriptSessionRef.current) {
        activeTranscriptSessionRef.current = {
          sessionId: `session-${crypto.randomUUID()}`,
          startedAtMs: now,
          engine: seg.engine,
          segments: [],
        };
      }
      const active = activeTranscriptSessionRef.current;
      active.engine = seg.engine || active.engine;
      if (active.segments.some((s) => s.id === seg.id)) return;
      active.segments.push({
        id: seg.id,
        text: clean,
        timestampMs: now,
        offsetMs: Math.max(0, now - active.startedAtMs),
        engine: seg.engine,
      });
      void flushActiveTranscriptSession(false);
    },
    [flushActiveTranscriptSession]
  );

  const recordTranscriptHistoryRef = useRef(recordTranscriptHistorySegment);
  useEffect(() => {
    recordTranscriptHistoryRef.current = recordTranscriptHistorySegment;
  }, [recordTranscriptHistorySegment]);

  // Idle-timeout protection (PRD P1): auto-stop Listen after 30 minutes of zero
  // pipeline signal so a silently hung worker can never tie up the hall PC.
  const autoStopIdleListen = useCallback(async () => {
    if (idleStopInProgressRef.current) return;
    const runner = runnerRef.current;
    if (!runner || !runner.isRunning()) return;
    idleStopInProgressRef.current = true;
    try {
      await runner.stop();
      await flushActiveTranscriptSession(true);
      lastPipelineActivityAtRef.current = null;
      setIsListening(false);
      setActiveEngineLabel("Idle");
      setPipelineStatusMsg(
        "Listen auto-stopped after 30 minutes of no audio signal (hall-PC protection). Click Listen to resume."
      );
    } finally {
      idleStopInProgressRef.current = false;
    }
  }, [flushActiveTranscriptSession]);

  useEffect(() => {
    if (!isListening) return;
    const timer = window.setInterval(() => {
      setHealthTick((t) => t + 1);
      if (
        shouldAutoStopListening(
          lastPipelineActivityAtRef.current,
          listenStartedAtRef.current,
          Date.now()
        )
      ) {
        void autoStopIdleListen();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isListening, autoStopIdleListen]);

  const connectionStatus: ConnectionHealthStatus = useMemo(() => {
    void healthTick;
    return classifyConnection({
      browserOnline: isOnline,
      onlineEngineActive: isListening && pipelineSettings.sttMode !== "offline_whisper",
      lastOnlineEngineEventAtMs: lastPipelineActivityAtRef.current,
      now: Date.now(),
    });
  }, [isOnline, isListening, pipelineSettings.sttMode, healthTick]);

  const lastTelemetryEmitAtRef = useRef<number>(0);
  const quietSinceAtRef = useRef<number | null>(null);
  const clipHoldUntilRef = useRef<number>(0);

  // Initialize Module 1 PipelineRunner once and stop cleanly on unmount
  useEffect(() => {
    const runner = new PipelineRunner(pipelineSettings, {
      onTelemetry: (t) => {
        const now = performance.now();
        // Smooth 10 Hz UI meter updates (instead of 50-100 Hz WASAPI bursts) + 2.5s quiet hysteresis
        // so normal pauses between spoken words never cause the setup panel to flicker.
        if (t.status === "idle" || t.status === "disconnected") {
          quietSinceAtRef.current = null;
          clipHoldUntilRef.current = 0;
          lastTelemetryEmitAtRef.current = now;
          setTelemetry(t);
          return;
        }
        if (t.status === "clipping") {
          clipHoldUntilRef.current = now + 1200;
          quietSinceAtRef.current = null;
        } else if (t.status === "below_gate" || t.status === "low") {
          if (quietSinceAtRef.current === null) quietSinceAtRef.current = now;
        } else {
          quietSinceAtRef.current = null;
        }
        if (now - lastTelemetryEmitAtRef.current < 100) return;
        lastTelemetryEmitAtRef.current = now;

        let stabilizedStatus = t.status;
        if (now < clipHoldUntilRef.current) {
          stabilizedStatus = "clipping";
        } else if (
          (t.status === "below_gate" || t.status === "low") &&
          quietSinceAtRef.current !== null &&
          now - quietSinceAtRef.current < 2500
        ) {
          // Hold steady during brief natural pauses between words
          stabilizedStatus = "good";
        }
        setTelemetry(stabilizedStatus === t.status ? t : { ...t, status: stabilizedStatus });
        lastPipelineActivityAtRef.current = Date.now();
      },
      onTranscript: (seg) => {
        lastPipelineActivityAtRef.current = Date.now();
        setTranscripts((prev) => {
          const existingIdx = prev.findIndex((p) => p.id === seg.id);
          if (existingIdx >= 0) {
            const copy = [...prev];
            copy[existingIdx] = seg;
            return copy;
          }
          return [seg, ...prev].slice(0, 40);
        });
        recordTranscriptHistoryRef.current(seg);
        module3TranscriptRef.current(seg);
      },
      onDetection: ({ detection, latencyMs }) => {
        lastPipelineActivityAtRef.current = Date.now();
        detectionHandlerRef.current(detection, latencyMs);
      },
      onStatus: (msg, running, label) => {
        setPipelineStatusMsg(msg);
        setIsListening(running);
        setActiveEngineLabel(label);
      },
      onDiagnostics: (diag) => {
        lastPipelineActivityAtRef.current = Date.now();
        // Dec 7 hardening #3: Reject stale diagnostics from an older worker instance ID
        // so two workers can NEVER mix their counters into one readout.
        const seqMatch = diag.workerInstanceId?.match(/^w(\d+)-/);
        if (seqMatch) {
          const seq = Number(seqMatch[1]);
          if (seq < latestWorkerSeqRef.current) return;
          latestWorkerSeqRef.current = seq;
        }
        setWorkerDiagnostics(diag);
        if (!diag.lastError) {
          setTranscriptError(null);
        }
      },
      onTranscriptError: (err) => {
        setTranscriptError(err);
      },
      onWindowChange: (winText) => {
        setEvaluationWindowText(winText);
      },
    });
    runnerRef.current = runner;
    return () => {
      void runner.stop();
      runnerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Probe active Cargo features, installed Whisper models, and exact model path on boot & model switch (Bug 13.2)
  const refreshWhisperModelCatalog = useCallback(async (selectedModel: WhisperModelId) => {
    const [models, diag] = await Promise.all([
      tauriWhisperListModels().catch(() => []),
      tauriWhisperDiagnosticsProbe(selectedModel).catch(() => null),
    ]);
    if (models.length > 0) setWhisperModels(models);
    if (diag) {
      setWorkerDiagnostics((prev) => {
        // Keep live active worker counters if the worker is actively running THIS exact model
        if (prev && prev.workerActive && prev.activeWorkerModelId === diag.activeWorkerModelId && prev.modelId === diag.modelId) {
          return {
            ...prev,
            modelExists: diag.modelExists,
            modelPath: diag.modelPath,
            modelSizeBytes: diag.modelSizeBytes,
            modelExpectedBytes: diag.modelExpectedBytes,
            modelIntegrityOk: diag.modelIntegrityOk,
          };
        }
        return diag;
      });
    }
  }, []);

  useEffect(() => {
    void refreshWhisperModelCatalog(pipelineSettings.whisperModel);
  }, [pipelineSettings.whisperModel, libraryPath, refreshWhisperModelCatalog]);

  // Listen to live MB download progress emitted by Rust curl download (Bug 13.2)
  // and live display open/close state emitted by Rust displays.rs (B19/B20)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenDownload: (() => void) | null = null;
    let unlistenDisplay: (() => void) | null = null;
    void listen<ModelDownloadProgress>("pipeline://model_download_progress", (ev) => {
      setDownloadProgress(ev.payload);
    }).then((fn) => {
      unlistenDownload = fn;
    });
    void listen<{ label: string; open: boolean }>("display://state", (ev) => {
      if (ev.payload.label === "main-output") setMainOutputOpen(ev.payload.open);
      if (ev.payload.label === "stage-display") setStageDisplayOpen(ev.payload.open);
    }).then((fn) => {
      unlistenDisplay = fn;
    });
    return () => {
      if (unlistenDownload) unlistenDownload();
      if (unlistenDisplay) unlistenDisplay();
    };
  }, []);

  // B21: Guarantee clean drag cancellation on global dragend or Escape key
  useEffect(() => {
    const cancelDrag = () => {
      clearActiveDragPayload();
      setDragIndex(null);
      setIsDraggingOverSchedule(false);
      setIsDraggingOverPreview(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (getActiveDragPayload() || dragIndex !== null)) {
        cancelDrag();
      }
    };
    window.addEventListener("dragend", cancelDrag);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("dragend", cancelDrag);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dragIndex]);

  // Close EasyWorship "+ New" dropdown on outside click
  useEffect(() => {
    if (!newMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(ev.target as Node)) {
        setNewMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [newMenuOpen]);

  const handleDownloadWhisperModel = useCallback(
    async (explicitModelId?: WhisperModelId) => {
      if (downloadingModelId !== null) return;
      const targetModel: WhisperModelId = explicitModelId ?? pipelineSettings.whisperModel;
      setDownloadingModelId(targetModel);
      setDownloadProgress({
        modelId: targetModel,
        filename: `ggml-${targetModel}.bin`,
        downloadedBytes: 0,
        totalBytes: 1,
        downloadedMb: 0,
        totalMb: whisperModels.find((m) => m.id === targetModel)?.sizeMb ?? 0,
        percent: 0,
        status: "downloading",
      });
      setModelDownloadNote(`Downloading ${targetModel} (ggml-${targetModel}.bin)...`);
      try {
        const info = await tauriWhisperDownloadModel(targetModel);
        const updatedSettings: PipelineSettings = {
          ...pipelineSettings,
          whisperModel: targetModel,
        };
        setPipelineSettings(updatedSettings);
        savePipelineSettings(updatedSettings);
        runnerRef.current?.updateSettings(updatedSettings);

        await refreshWhisperModelCatalog(targetModel);
        setTranscriptError(null);
        setModelDownloadNote(`Downloaded ${info.filename} (${info.sizeMb} MB) and selected ${targetModel}.`);
        if (runnerRef.current?.isRunning()) {
          await runnerRef.current.start(updatedSettings);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to download Whisper ${targetModel}`;
        setModelDownloadNote(null);
        setTranscriptError({
          stage: "model_download",
          message: msg,
          modelId: targetModel,
          modelPath: workerDiagnostics?.modelPath ?? "",
          timestampMs: Date.now(),
        });
      } finally {
        setDownloadingModelId(null);
        setDownloadProgress(null);
      }
    },
    [
      downloadingModelId,
      pipelineSettings,
      whisperModels,
      refreshWhisperModelCatalog,
      workerDiagnostics?.modelPath,
    ]
  );

  const handleUpdatePipelineSettings = useCallback(
    (next: PipelineSettings) => {
      // Bug 13.2 refinement: block Whisper model switching while a download is actively running
      if (downloadingModelId !== null && next.whisperModel !== pipelineSettings.whisperModel) {
        return;
      }

      const modelChanged = next.whisperModel !== pipelineSettings.whisperModel;
      const sttModeChanged = next.sttMode !== pipelineSettings.sttMode;
      const deviceChanged = next.selectedAudioDeviceId !== pipelineSettings.selectedAudioDeviceId;
      setPipelineSettings(next);
      savePipelineSettings(next);
      runnerRef.current?.updateSettings(next);

      if (sttModeChanged && next.sttMode !== "offline_whisper") {
        // Clear stale Whisper worker state when switching to Gemini Audio or Deepgram
        setWorkerDiagnostics((prev) =>
          prev ? { ...prev, workerActive: false, activeWorkerModelId: null, loadState: "idle" } : prev
        );
      }

      if (runnerRef.current?.isRunning() && (sttModeChanged || deviceChanged || (modelChanged && next.sttMode === "offline_whisper"))) {
        if (next.sttMode === "offline_whisper") {
          const targetInfo = whisperModels.find((m) => m.id === next.whisperModel);
          if (targetInfo?.installed) {
            void runnerRef.current.start(next);
          } else {
            void runnerRef.current.stop().then(() => refreshWhisperModelCatalog(next.whisperModel));
          }
        } else {
          // Immediately restart runner on the newly selected online engine (Gemini Audio / Deepgram) or device
          void runnerRef.current.start(next);
        }
      } else if (modelChanged && next.sttMode === "offline_whisper") {
        void refreshWhisperModelCatalog(next.whisperModel);
      }
    },
    [
      downloadingModelId,
      pipelineSettings.whisperModel,
      pipelineSettings.sttMode,
      pipelineSettings.selectedAudioDeviceId,
      whisperModels,
      refreshWhisperModelCatalog,
    ]
  );

  const handleToggleListening = useCallback(async () => {
    const runner = runnerRef.current;
    if (!runner) return;
    if (runner.isRunning()) {
      await runner.stop();
      await flushActiveTranscriptSession(true);
    } else {
      const engineLabel =
        pipelineSettings.sttMode === "offline_whisper"
          ? `Whisper ${pipelineSettings.whisperModel}`
          : pipelineSettings.sttMode === "online_deepgram"
          ? "Deepgram Nova-3"
          : "Gemini Audio";
      activeTranscriptSessionRef.current = {
        sessionId: `session-${crypto.randomUUID()}`,
        startedAtMs: Date.now(),
        engine: engineLabel,
        segments: [],
      };
      listenStartedAtRef.current = Date.now();
      lastPipelineActivityAtRef.current = null;
      await runner.start(pipelineSettings);
    }
  }, [pipelineSettings, flushActiveTranscriptSession]);

  const handleSimulateTranscript = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const seg: TranscriptSegment = {
      id: crypto.randomUUID(),
      text: clean,
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Simulator",
    };
    setTranscripts((prev) => [seg, ...prev].slice(0, 40));
    module3TranscriptRef.current(seg);
    void runnerRef.current?.evaluateTranscript(seg, { isolated: true });
  }, []);

  const handleClearEvaluationWindow = useCallback(() => {
    runnerRef.current?.clearEvaluationWindow();
    setEvaluationWindowText("");
  }, []);

  const resolvePendingDetection = useCallback(
    (action: "accepted" | "dismissed") => {
      if (!pendingDetection) return;
      const { event, latencyMs } = pendingDetection;
      if (action === "accepted") {
        handleGoLiveScripture({
          book: event.book,
          chapter: event.chapter,
          verseStart: event.verseStart,
          verseEnd: event.verseEnd,
          translation,
        });
      }
      updateActiveScheduleDetectedVerses((prev) =>
        recordDetectedVerse(prev, {
          event,
          translation,
          status: action === "accepted" ? "live" : "dismissed",
        })
      );
      const entry: AuditLogEntry = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        transcriptSnippet: event.transcriptSnippet,
        reference: event.referenceLabel,
        pass: event.pass,
        confidence: event.confidence,
        action,
        latencyMs,
      };
      setAuditLog((prev) => {
        const updated = [entry, ...prev];
        void saveAuditEntry(entry, updated);
        return updated;
      });
      setPendingDetection(null);
    },
    [pendingDetection, handleGoLiveScripture, translation, updateActiveScheduleDetectedVerses]
  );

  // Editable Keyboard-first Booth Shortcuts (PRD v1.3)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (matchesShortcut(e, shortcutMap.quickJump)) {
        e.preventDefault();
        setQuickJumpOpen((v) => !v);
        return;
      }

      if (inInput || quickJumpOpen || editorMode !== null || editingScheduleIndex !== null || settingsOpen) {
        return;
      }

      // Shift+T (or custom binding): focus EasyWorship Scripture Quick-Find bar
      if (matchesShortcut(e, shortcutMap.scriptureQuickFind)) {
        e.preventDefault();
        setDockTab("scripture");
        setQuickFindFocusTrigger((n) => n + 1);
        return;
      }

      // Operator-Confirm toast quick keys (Y / N)
      if (pendingDetection) {
        if (matchesShortcut(e, shortcutMap.approveDetection)) {
          e.preventDefault();
          resolvePendingDetection("accepted");
          return;
        }
        if (matchesShortcut(e, shortcutMap.dismissDetection)) {
          e.preventDefault();
          resolvePendingDetection("dismissed");
          return;
        }
      }

      if (
        e.key === "ArrowRight" ||
        e.key === "ArrowDown" ||
        matchesShortcut(e, shortcutMap.nextSlide)
      ) {
        e.preventDefault();
        stepLive(1);
      } else if (
        e.key === "ArrowLeft" ||
        e.key === "ArrowUp" ||
        matchesShortcut(e, shortcutMap.prevSlide)
      ) {
        e.preventDefault();
        stepLive(-1);
      } else if (matchesShortcut(e, shortcutMap.goLive)) {
        e.preventDefault();
        handleGoLivePreview();
      } else if (
        matchesShortcut(e, shortcutMap.blackScreen) ||
        (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "b")
      ) {
        e.preventDefault();
        setOutputMode((m) => (m === "black" ? "live" : "black"));
      } else if (
        matchesShortcut(e, shortcutMap.clearText) ||
        (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "c")
      ) {
        e.preventDefault();
        setOutputMode((m) => (m === "clear" ? "live" : "clear"));
      } else if (
        matchesShortcut(e, shortcutMap.logoScreen) ||
        (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "l")
      ) {
        e.preventDefault();
        setOutputMode((m) => (m === "logo" ? "live" : "logo"));
      } else if (matchesShortcut(e, shortcutMap.switchTranslation)) {
        e.preventDefault();
        handleCycleTranslation(1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (congregationAlert) {
          setCongregationAlert(null);
        } else {
          setOutputMode("clear");
        }
      } else if (matchesShortcut(e, shortcutMap.mainOutput)) {
        e.preventDefault();
        void tauriOpenDisplay("output", displays.length > 1 ? 1 : 0, displays.length > 1);
      } else if (matchesShortcut(e, shortcutMap.stageOutput)) {
        e.preventDefault();
        void tauriOpenDisplay("stage", displays.length > 2 ? 2 : 0, displays.length > 2);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    shortcutMap,
    quickJumpOpen,
    editorMode,
    editingScheduleIndex,
    settingsOpen,
    pendingDetection,
    resolvePendingDetection,
    stepLive,
    handleGoLivePreview,
    congregationAlert,
    displays.length,
    handleCycleTranslation,
  ]);

  // Universal Drag-and-Drop helpers (Library -> Schedule / Library -> Preview / Reorder)
  const buildScheduleItemFromLibraryDrag = (payload: DragItemPayload): ScheduleItem | null => {
    if (payload.source !== "library") return null;
    if (payload.kind === "song") {
      const song = songs.find((s) => s.id === payload.songId);
      if (!song) return null;
      return {
        id: `item-${crypto.randomUUID()}`,
        kind: "song",
        title: song.title,
        subtitle: song.author,
        songId: song.id,
      };
    }
    if (payload.kind === "scripture") {
      const r = payload.scriptureRef;
      return {
        id: `item-${crypto.randomUUID()}`,
        kind: "scripture",
        title: `${formatReferenceLabel(r.book, r.chapter, r.verseStart, r.verseEnd)} (${r.translation})`,
        scriptureRef: r,
      };
    }
    if (payload.kind === "media") {
      const asset = media.find((m) => m.id === payload.mediaId);
      if (!asset) return null;
      return {
        id: `item-${crypto.randomUUID()}`,
        kind: "media",
        title: asset.name,
        subtitle: asset.folder,
        mediaId: asset.id,
      };
    }
    return null;
  };

  const parseDragEvent = (e: React.DragEvent): DragItemPayload | null => {
    try {
      const raw =
        e.dataTransfer.getData("application/x-jcl-drag") ||
        e.dataTransfer.getData("text/plain");
      if (raw && raw.startsWith("{")) {
        const parsed = JSON.parse(raw) as DragItemPayload;
        if (parsed && (parsed.source === "library" || parsed.source === "schedule")) {
          return parsed;
        }
      }
    } catch {
      // fall through to in-memory drag session
    }
    return getActiveDragPayload();
  };

  const handleDropOnSchedule = (e: React.DragEvent, targetIndex?: number) => {
    e.preventDefault();
    setIsDraggingOverSchedule(false);
    const payload = parseDragEvent(e);
    clearActiveDragPayload();
    if (!payload) {
      if (dragIndex !== null && targetIndex !== undefined && dragIndex !== targetIndex) {
        moveScheduleItem(dragIndex, targetIndex);
      }
      setDragIndex(null);
      return;
    }

    if (payload.source === "schedule") {
      if (targetIndex !== undefined && payload.index !== targetIndex) {
        moveScheduleItem(payload.index, targetIndex);
      }
      setDragIndex(null);
      return;
    }

    const newItem = buildScheduleItemFromLibraryDrag(payload);
    if (!newItem || !activeSchedule) return;
    const copy = [...activeSchedule.items];
    const insertAt = targetIndex !== undefined ? targetIndex : copy.length;
    copy.splice(insertAt, 0, newItem);
    persistSchedule({
      ...activeSchedule,
      items: copy,
      updatedAt: new Date().toISOString(),
    });
    setPreviewOverrideItem(null);
    setSelectedItemIndex(insertAt);
    setPreviewSlideIndex(0);
  };

  const handleDropOnPreview = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOverPreview(false);
    const payload = parseDragEvent(e);
    clearActiveDragPayload();
    if (!payload) {
      if (dragIndex !== null && activeSchedule?.items[dragIndex]) {
        setPreviewOverrideItem(null);
        setSelectedItemIndex(dragIndex);
        setPreviewSlideIndex(0);
      }
      setDragIndex(null);
      return;
    }
    if (payload.source === "schedule") {
      setPreviewOverrideItem(null);
      setSelectedItemIndex(payload.index);
      setPreviewSlideIndex(0);
      setDragIndex(null);
      return;
    }
    const previewItem = buildScheduleItemFromLibraryDrag(payload);
    if (previewItem) {
      setPreviewOverrideItem(previewItem);
      setPreviewSlideIndex(0);
    }
  };

  // Smooth layout resize handlers (persisted automatically)
  const updateLayout = (next: OperatorLayoutConfig) => {
    const clamped = clampLayout(next);
    setLayout(clamped);
    saveOperatorLayout(clamped);
  };

  const startHorizontalResize = (side: "left" | "right", startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    const container = workspaceRowRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pctFromLeft = ((ev.clientX - rect.left) / rect.width) * 100;
      if (side === "left") {
        updateLayout({ ...layout, leftWidthPct: pctFromLeft });
      } else {
        updateLayout({ ...layout, rightWidthPct: 100 - pctFromLeft });
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startVerticalResize = (startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    const container = centerColRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pctFromTop = ((ev.clientY - rect.top) / rect.height) * 100;
      const slidePct = layout.libraryPosition === "bottom" ? pctFromTop : 100 - pctFromTop;
      updateLayout({ ...layout, slideGridHeightPct: slidePct });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startLeftVerticalResize = (startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    const container = leftColRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pctFromTop = ((ev.clientY - rect.top) / rect.height) * 100;
      updateLayout({ ...layout, leftScheduleHeightPct: pctFromTop });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startRightVerticalResize = (startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    const container = rightColRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pctFromTop = ((ev.clientY - rect.top) / rect.height) * 100;
      updateLayout({ ...layout, rightLiveHeightPct: pctFromTop });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // Schedule mutations
  const appendItemToSchedule = (item: ScheduleItem) => {
    if (!activeSchedule) return;
    const updated: Schedule = {
      ...activeSchedule,
      items: [...activeSchedule.items, item],
      updatedAt: new Date().toISOString(),
    };
    persistSchedule(updated);
    setSelectedItemIndex(updated.items.length - 1);
    setPreviewSlideIndex(0);
  };

  // B23 WEB tab: saved YouTube / web links that project as embedded feeds.
  const [webLinks, setWebLinks] = useState<WebLink[]>(() => loadWebLinks());
  const persistWebLinks = useCallback((next: WebLink[]) => {
    setWebLinks(next);
    saveWebLinks(next);
  }, []);
  const handleSaveWebLink = useCallback(
    (link: WebLink) => persistWebLinks([...webLinks, link]),
    [webLinks, persistWebLinks]
  );
  const handleAddWebToSchedule = useCallback(
    (link: { name: string; url: string }) => {
      appendItemToSchedule({
        id: `item-${crypto.randomUUID()}`,
        kind: "media",
        title: link.name,
        webUrl: link.url,
      });
    },
    [appendItemToSchedule]
  );

  const removeScheduleItem = (index: number) => {
    if (!activeSchedule) return;
    const nextItems = activeSchedule.items.filter((_, idx) => idx !== index);
    persistSchedule({
      ...activeSchedule,
      items: nextItems,
      updatedAt: new Date().toISOString(),
    });
    setSelectedItemIndex(Math.max(0, Math.min(selectedItemIndex, nextItems.length - 1)));
    setPreviewSlideIndex(0);
  };

  const moveScheduleItem = (from: number, to: number) => {
    if (!activeSchedule || from === to || to < 0 || to >= activeSchedule.items.length) return;
    const copy = [...activeSchedule.items];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    persistSchedule({
      ...activeSchedule,
      items: copy,
      updatedAt: new Date().toISOString(),
    });
    setSelectedItemIndex(to);
  };

  const handleCreateNewSchedule = (created: Schedule) => {
    const next = [created, ...schedules];
    setSchedules(next);
    setActiveScheduleId(created.id);
    saveActiveScheduleId(created.id);
    setPreviewOverrideItem(null);
    setSelectedItemIndex(0);
    setPreviewSlideIndex(0);
    void saveCollectionItem("schedules", created, next);
  };

  const itemIcon = (kind: ScheduleItem["kind"]) => {
    switch (kind) {
      case "song":
        return <Music className="h-3.5 w-3.5 text-sky-400" />;
      case "scripture":
        return <BookOpen className="h-3.5 w-3.5 text-blue-400" />;
      case "media":
        return <ImageIcon className="h-3.5 w-3.5 text-purple-400" />;
      default:
        return <Layers className="h-3.5 w-3.5 text-emerald-400" />;
    }
  };

  return (
    <div className="app-chrome flex h-screen w-screen flex-col bg-neutral-950 text-neutral-100 overflow-hidden">
      {/* === TOP BOOTH HEADER (wrap-safe at 1366x768 and half-screen) === */}
      <header className="flex min-h-12 shrink-0 flex-nowrap items-center justify-between overflow-x-auto border-b border-neutral-800 bg-neutral-900 px-3 py-1 gap-x-2 [scrollbar-width:none] [&::-webkit-scrollbar]:h-px">
        {/* Brand + Active Service Selector */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <JewelDiamondLogo className="h-7 w-7 shrink-0" />
            <div className="leading-tight">
              <div className="text-xs font-bold tracking-wider text-neutral-100">
                JEWEL CITY PRESENTER
              </div>
              <div className="text-[10px] text-neutral-400">Booth Console</div>
            </div>
          </div>

          <div className="h-5 w-px bg-neutral-800" />

          <div className="relative z-30 flex items-center gap-1.5 min-w-0">
            <select
              value={activeScheduleId}
              onChange={(e) => {
                setActiveScheduleId(e.target.value);
                saveActiveScheduleId(e.target.value);
                setSelectedItemIndex(0);
                setPreviewSlideIndex(0);
              }}
              className="min-w-0 max-w-[160px] xl:max-w-[230px] truncate rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs font-medium text-neutral-100 focus:border-blue-500 focus:outline-none"
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Center Quick Jump + Output Mode Controls */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1">
          <button
            type="button"
            onClick={() => setQuickJumpOpen(true)}
            className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-xs text-neutral-300 hover:border-blue-500/50 hover:text-white"
          >
            <Search className="h-3.5 w-3.5 text-blue-400" />
            <span className="hidden md:inline">Quick Jump</span>
            <kbd className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-400">
              Ctrl+K
            </kbd>
          </button>

          <div className="h-5 w-px bg-neutral-800 mx-1" />

          <button
            type="button"
            onClick={() => setOutputMode("live")}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
              outputMode === "live"
                ? "bg-emerald-600 text-white shadow-sm shadow-emerald-600/40"
                : "bg-neutral-900 text-neutral-400 hover:bg-neutral-800"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            LIVE
          </button>
          <button
            type="button"
            onClick={() => setOutputMode((m) => (m === "black" ? "live" : "black"))}
            title="Toggle Black Screen (F1 or B)"
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              outputMode === "black"
                ? "bg-neutral-100 text-black"
                : "bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
            }`}
          >
            Black <span className="text-[10px] opacity-60">F1</span>
          </button>
          <button
            type="button"
            onClick={() => setOutputMode((m) => (m === "clear" ? "live" : "clear"))}
            title="Clear Text / Keep Background (F2 or C)"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              outputMode === "clear"
                ? "bg-amber-500 text-black"
                : "bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
            }`}
          >
            <EyeOff className="h-3 w-3" />
            Clear <span className="text-[10px] opacity-60">F2</span>
          </button>
          <button
            type="button"
            onClick={() => setOutputMode((m) => (m === "logo" ? "live" : "logo"))}
            title="Show Jewel City Logo (F3 or L)"
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              outputMode === "logo"
                ? "bg-blue-600 text-white"
                : "bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
            }`}
          >
            Logo <span className="text-[10px] opacity-70">F3</span>
          </button>
        </div>

        {/* Right: Live Listening + Multi-Monitor Window Launchers + Offline Badge */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            title="Guided tour: walk through every panel"
            className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs text-neutral-300 hover:bg-neutral-800"
          >
            <Compass className="h-3.5 w-3.5" />
          </button>

<div className="relative">
                    <button
            type="button"
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setLowerThirdAnchor({ left: r.left, top: r.bottom + 8 });
              setLowerThirdOpen((v) => !v);
            }}
            title="Lower Thirds: project a name/title or topic strap over any live content"
            className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs ${lowerThirdOpen ? "border-amber-500/60 bg-amber-900/30 text-amber-200" : "border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"}`}
          >
            <Tag className="h-3.5 w-3.5" />
          </button>
          {lowerThirdOpen && (
            <div
              className="fixed z-50 w-80 max-w-[calc(100vw-1rem)] rounded-xl border border-neutral-700 bg-neutral-950 shadow-2xl shadow-black/60 p-3 space-y-2"
              style={{
                left: Math.max(8, Math.min(lowerThirdAnchor.left, window.innerWidth - 336)),
                top: lowerThirdAnchor.top,
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-200">Lower Thirds & Text Overlays</span>
                {activeTextOverlay && (
                  <button
                    type="button"
                    onClick={() => setActiveTextOverlay(null)}
                    className="rounded bg-red-900/60 px-2 py-0.5 text-[10px] font-semibold text-red-200 hover:bg-red-800"
                  >
                    Hide strap
                  </button>
                )}
              </div>
              {activeTextOverlay && (
                <p className="rounded-lg bg-amber-950/40 px-2 py-1 text-[10px] text-amber-200/90">
                  Live over output: <strong>{activeTextOverlay.name}</strong>
                  {activeTextOverlay.title ? ` — ${activeTextOverlay.title}` : ""}
                </p>
              )}
              <div className="space-y-1.5">
                <input
                  value={strapDraft.name}
                  onChange={(e) => setStrapDraft((d) => ({ ...d, name: e.target.value }))}
                  placeholder="Name (e.g. Pastor Shehu Makama)"
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] text-white placeholder:text-neutral-600 focus:border-amber-500 focus:outline-none"
                />
                <input
                  value={strapDraft.title}
                  onChange={(e) => setStrapDraft((d) => ({ ...d, title: e.target.value }))}
                  placeholder="Title (e.g. Lead Pastor) — optional"
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] text-white placeholder:text-neutral-600 focus:border-amber-500 focus:outline-none"
                />
                <input
                  value={strapDraft.topic}
                  onChange={(e) => setStrapDraft((d) => ({ ...d, topic: e.target.value }))}
                  placeholder="Topic strap (e.g. The Substance of Reality) — optional"
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] text-white placeholder:text-neutral-600 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!strapDraft.name.trim()) return;
                    const strap: TextOverlay = {
                      id: `strap-${crypto.randomUUID()}`,
                      name: strapDraft.name.trim(),
                      title: strapDraft.title.trim() || undefined,
                      topic: strapDraft.topic.trim() || undefined,
                    };
                    persistTextOverlays([...textOverlays, strap]);
                    setStrapDraft({ name: "", title: "", topic: "" });
                  }}
                  className="w-full rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-500"
                >
                  Save strap
                </button>
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {textOverlays.length === 0 && (
                  <p className="text-[10px] text-neutral-500">Saved straps appear here for one-click projection.</p>
                )}
                {textOverlays.map((strap) => (
                  <div
                    key={strap.id}
                    className="flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900/70 px-2 py-1.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium text-neutral-200">{strap.name}</p>
                      {(strap.title || strap.topic) && (
                        <p className="truncate text-[10px] text-neutral-500">{[strap.title, strap.topic].filter(Boolean).join(" · ")}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTextOverlay(strap)}
                      className="shrink-0 rounded bg-amber-600/90 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-500"
                    >
                      Show
                    </button>
                    <button
                      type="button"
                      onClick={() => persistTextOverlays(textOverlays.filter((t) => t.id !== strap.id))}
                      title="Delete strap"
                      className="shrink-0 rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-neutral-500">Straps project over whatever is live — slides, media or web — without touching the schedule flow.</p>
            </div>
          )}
        </div>

          <button
            type="button"
            onClick={() => void handleToggleListening()}
            title="Start/Stop Live Sermon Scripture Detection"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
              isListening
                ? "bg-red-600 text-white animate-pulse shadow-sm shadow-red-600/40"
                : "border border-blue-500/40 bg-neutral-900 text-blue-300 hover:bg-neutral-800"
            }`}
          >
            {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{isListening ? "Listening" : "Listen"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (mainOutputOpen) {
                void tauriCloseDisplay("output").then(() => setMainOutputOpen(false));
              } else {
                void tauriOpenDisplay("output", displays.length > 1 ? 1 : 0, displays.length > 1).then(
                  (ok) => {
                    if (ok) setMainOutputOpen(true);
                  }
                );
              }
            }}
            title={
              mainOutputOpen
                ? "Main Output is OPEN — click to Close Main Output (X / Alt+F4 / Esc also closes)"
                : "Open Main Output Window (F5)"
            }
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              mainOutputOpen
                ? "border-emerald-500/60 bg-emerald-950/50 text-emerald-200 hover:bg-red-950/60 hover:border-red-500/60 hover:text-red-200"
                : "border-blue-500/40 bg-blue-950/40 text-neutral-100 hover:bg-blue-600/30"
            }`}
          >
            <Monitor className={`h-3.5 w-3.5 ${mainOutputOpen ? "text-emerald-400" : "text-blue-400"}`} />
            <span className="hidden lg:inline">
              {mainOutputOpen ? "Close Output" : "Main Screen"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (stageDisplayOpen) {
                void tauriCloseDisplay("stage").then(() => setStageDisplayOpen(false));
              } else {
                void tauriOpenDisplay("stage", displays.length > 2 ? 2 : 0, displays.length > 2).then(
                  (ok) => {
                    if (ok) setStageDisplayOpen(true);
                  }
                );
              }
            }}
            title={
              stageDisplayOpen
                ? "Stage Display is OPEN — click to Close Stage Display"
                : "Open Stage Display Window (F6)"
            }
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              stageDisplayOpen
                ? "border-emerald-500/60 bg-emerald-950/50 text-emerald-200 hover:bg-red-950/60 hover:border-red-500/60 hover:text-red-200"
                : "border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-blue-500/40"
            }`}
          >
            <Tv className={`h-3.5 w-3.5 ${stageDisplayOpen ? "text-emerald-400" : "text-neutral-300"}`} />
            <span className="hidden lg:inline">{stageDisplayOpen ? "Close Stage" : "Stage"}</span>
          </button>

          <button
            type="button"
            onClick={() => setLayoutMenuOpen((v) => !v)}
            title="Rearrange, Save, or Reset Panel Layout"
            className={`rounded-lg border p-1.5 transition ${
              layoutMenuOpen
                ? "border-blue-500 bg-blue-950/50 text-blue-300"
                : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-blue-500/50 hover:text-white"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() =>
              handleChangeUiThemePref(resolvedUiTheme === "dark" ? "light" : "dark")
            }
            title={`Switch console to ${resolvedUiTheme === "dark" ? "Light" : "Dark"} mode`}
            className="rounded-lg border border-neutral-800 bg-neutral-900 p-1.5 text-neutral-300 hover:border-blue-500/60 hover:text-white"
          >
            {resolvedUiTheme === "dark" ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Booth Settings, Shortcuts, Phone Remote, Backup & Operator Card"
            className="rounded-lg border border-neutral-800 bg-neutral-900 p-1.5 text-neutral-300 hover:border-blue-500/50 hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          {connectionStatus !== "online" && (
            <div
              title={
                connectionStatus === "offline"
                  ? "Offline Mode — Core presentation & Pass A Scripture Detection fully operational"
                  : "Online, but the active online engine has not responded for over a minute — check the uplink or switch to Offline Whisper"
              }
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                connectionStatus === "degraded"
                  ? "bg-red-950/90 text-red-300 border border-red-700/60"
                  : "bg-amber-950/90 text-amber-300 border border-amber-700/60"
              }`}
            >
              <WifiOff className="h-3 w-3" />
              {connectionStatusLabel(connectionStatus)}
            </div>
          )}
        </div>
      </header>

      {/* === LAYOUT DOCK POPOVER (REARRANGE / SAVE / RESET IN ONE CLICK — PRD v1.3) === */}
      {layoutMenuOpen && (
        <div className="fixed right-4 top-13 z-40 w-80 rounded-xl border border-blue-500/50 bg-neutral-900 p-3 shadow-2xl text-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-blue-300">Flexible Panel Layout</span>
            <button
              type="button"
              onClick={() => {
                updateLayout({ ...DEFAULT_OPERATOR_LAYOUT });
              }}
              className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-200 hover:bg-neutral-700"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Default
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const flipped: [PanelColumnId, PanelColumnId, PanelColumnId] =
                  layout.columnOrder[0] === "schedule"
                    ? ["monitors", "workspace", "schedule"]
                    : ["schedule", "workspace", "monitors"];
                updateLayout({ ...layout, columnOrder: flipped });
              }}
              className="rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-[11px] text-neutral-200 hover:border-blue-500/50"
            >
              Swap Schedule ↔ Monitors
            </button>
            <button
              type="button"
              onClick={() =>
                updateLayout({
                  ...layout,
                  libraryPosition: layout.libraryPosition === "bottom" ? "top" : "bottom",
                })
              }
              className="rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-[11px] text-neutral-200 hover:border-blue-500/50"
            >
              Library: {layout.libraryPosition === "bottom" ? "Bottom ↑" : "Top ↓"}
            </button>
            <div className="col-span-2 rounded-lg border border-neutral-800 bg-neutral-950/70 px-2.5 py-1.5 text-[10px] text-neutral-400">
              Preview: <strong className="text-blue-300 uppercase">{layout.previewViewMode}</strong> • Live:{" "}
              <strong className="text-emerald-400 uppercase">{layout.liveViewMode}</strong> • Right Split:{" "}
              <strong className="text-neutral-200">{layout.rightLiveHeightPct}% / {100 - layout.rightLiveHeightPct}%</strong>
            </div>
          </div>

          {/* Save custom operator layout */}
          <div className="flex gap-1.5 border-t border-neutral-800 pt-2">
            <input
              value={newLayoutName}
              onChange={(e) => setNewLayoutName(e.target.value)}
              placeholder="Save layout name (e.g. Sunday Booth)"
              className="flex-1 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-white"
            />
            <button
              type="button"
              onClick={() => {
                const next = saveCustomLayoutPreset(newLayoutName, layout);
                setSavedLayouts(next);
                setNewLayoutName("");
              }}
              className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              Save
            </button>
          </div>

          <div className="space-y-1 max-h-36 overflow-y-auto">
            {[...BUILTIN_LAYOUT_PRESETS, ...savedLayouts].map((preset) => {
              const isCustom = savedLayouts.some((s) => s.id === preset.id);
              return (
                <div
                  key={preset.id}
                  className="flex items-center justify-between rounded bg-neutral-950 px-2 py-1 border border-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => {
                      updateLayout(preset.config);
                      setLayoutMenuOpen(false);
                    }}
                    className="flex-1 truncate text-left text-[11px] text-neutral-200 hover:text-blue-300"
                  >
                    {preset.name}
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => setSavedLayouts(deleteCustomLayoutPreset(preset.id))}
                      className="text-neutral-500 hover:text-red-400 ml-2"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="text-[10px] text-neutral-500">
            Tip: Drag the vertical/horizontal dividers between panels to resize freely.
          </div>
        </div>
      )}

      {/* === MAIN FLEXIBLE RESIZABLE & DOCKABLE 3-PANEL BOOTH WORKSPACE (PRD v1.3) === */}
      <div ref={workspaceRowRef} className="flex flex-1 overflow-hidden">
        {layout.columnOrder.map((colId, colIdx) => {
          const widthStyle: React.CSSProperties =
            colIdx === 0
              ? { width: `${layout.leftWidthPct}%`, flexShrink: 0 }
              : colIdx === 2
              ? { width: `${layout.rightWidthPct}%`, flexShrink: 0 }
              : { flex: 1, minWidth: 0 };

          const splitterAfter =
            colIdx === 0 ? (
              <div
                key={`split-left`}
                onMouseDown={(e) => startHorizontalResize("left", e)}
                title="Drag to resize column"
                className="w-1 shrink-0 cursor-col-resize bg-neutral-800 hover:bg-blue-600/70 transition"
              />
            ) : colIdx === 1 ? (
              <div
                key={`split-right`}
                onMouseDown={(e) => startHorizontalResize("right", e)}
                title="Drag to resize column"
                className="w-1 shrink-0 cursor-col-resize bg-neutral-800 hover:bg-blue-600/70 transition"
              />
            ) : null;

          if (colId === "schedule") {
            const previewDetectedRefKey =
              previewOverrideItem?.kind === "scripture" && previewOverrideItem.scriptureRef
                ? makeVerseRefKey(
                    previewOverrideItem.scriptureRef.book,
                    previewOverrideItem.scriptureRef.chapter,
                    previewOverrideItem.scriptureRef.verseStart,
                    previewOverrideItem.scriptureRef.verseEnd
                  )
                : null;

            return (
              <React.Fragment key="col-schedule">
                <aside
                  ref={leftColRef}
                  style={widthStyle}
                  className="flex flex-col bg-neutral-950 overflow-hidden min-w-0"
                >
                  {/* TOP: SERVICE SCHEDULE (Drag target for libraries & Detected Verses) */}
                  <div
                    style={{ height: `${layout.leftScheduleHeightPct}%` }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = dragIndex !== null ? "move" : "copy";
                      if (!isDraggingOverSchedule) setIsDraggingOverSchedule(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsDraggingOverSchedule(false);
                      }
                    }}
                    onDrop={(e) => handleDropOnSchedule(e)}
                    className={`flex shrink-0 flex-col overflow-hidden transition ${
                      isDraggingOverSchedule ? "ring-2 ring-inset ring-blue-500/70 bg-blue-950/20" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 border-b border-neutral-800 px-3 py-2 shrink-0">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold uppercase tracking-wider text-blue-300">
                          Service Schedule
                        </div>
                        <div className="truncate text-[10px] text-neutral-500">
                          {activeSchedule?.items.length ?? 0} items • drag or reorder
                        </div>
                      </div>
                      <div ref={newMenuRef} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => setNewMenuOpen((v) => !v)}
                          aria-haspopup="menu"
                          aria-expanded={newMenuOpen}
                          className="flex shrink-0 items-center gap-1 rounded-md border border-blue-500/50 bg-blue-950/40 px-2 py-1 text-[11px] font-semibold text-blue-200 hover:bg-blue-600 hover:text-white transition"
                        >
                          <Plus className="h-3 w-3" />
                          New
                          <ChevronDown className="h-3 w-3 opacity-80" />
                        </button>
                        {newMenuOpen && (
                          <div
                            role="menu"
                            className="absolute right-0 top-full z-40 mt-1 w-44 overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 py-1 shadow-2xl"
                          >
                            {(
                              [
                                {
                                  mode: "song" as const,
                                  label: "New Song",
                                  icon: <Music className="h-3.5 w-3.5 text-sky-400" />,
                                },
                                {
                                  mode: "scripture" as const,
                                  label: "New Scripture",
                                  icon: <BookOpen className="h-3.5 w-3.5 text-blue-400" />,
                                },
                                {
                                  mode: "slide" as const,
                                  label: "New Slide",
                                  icon: <Layers className="h-3.5 w-3.5 text-emerald-400" />,
                                },
                                {
                                  mode: "media" as const,
                                  label: "New Media",
                                  icon: <ImageIcon className="h-3.5 w-3.5 text-purple-400" />,
                                },
                                {
                                  mode: "presentation" as const,
                                  label: "New Presentation",
                                  icon: <Presentation className="h-3.5 w-3.5 text-amber-400" />,
                                },
                                {
                                  mode: "schedule" as const,
                                  label: "New Schedule",
                                  icon: <CalendarPlus className="h-3.5 w-3.5 text-neutral-300" />,
                                },
                              ] as const
                            ).map((entry) => (
                              <button
                                key={entry.mode}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setNewMenuOpen(false);
                                  setEditingScheduleIndex(null);
                                  setEditorMode(entry.mode);
                                }}
                                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-blue-600/25 hover:text-white transition"
                              >
                                {entry.icon}
                                <span>{entry.label}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-1.5 space-y-1 min-h-0">
                    {activeSchedule?.items.map((item, idx) => {
                      const isSelected = !previewOverrideItem && idx === selectedItemIndex;
                      const isLive = item.id === liveItemId && outputMode === "live";
                      const hasOverrides = Boolean(
                        item.customScriptureText ||
                          item.textColorOverride ||
                          item.themeId ||
                          item.styleOverride ||
                          item.customSongSections
                      );
                      return (
                        <div
                          key={item.id}
                          draggable
                          onDragStart={(e) => {
                            setDragIndex(idx);
                            const schedPayload: DragItemPayload = { source: "schedule", index: idx };
                            setActiveDragPayload(schedPayload);
                            const payload = JSON.stringify(schedPayload);
                            e.dataTransfer.setData("application/x-jcl-drag", payload);
                            e.dataTransfer.setData("text/plain", payload);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => {
                            clearActiveDragPayload();
                            setDragIndex(null);
                            setIsDraggingOverSchedule(false);
                            setIsDraggingOverPreview(false);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = dragIndex !== null ? "move" : "copy";
                          }}
                          onDrop={(e) => {
                            e.stopPropagation();
                            handleDropOnSchedule(e, idx);
                          }}
                          onClick={() => {
                            setPreviewOverrideItem(null);
                            setSelectedItemIndex(idx);
                            setPreviewSlideIndex(0);
                            if (item.scriptureRef) {
                              setDockTab("scripture");
                              setScriptureFocusRequest({ ref: item.scriptureRef, nonce: Date.now() });
                            }
                            if (item.songId) {
                              setDockTab("songs");
                              setSongFocusRequest({ songId: item.songId, nonce: Date.now() });
                            }
                          }}
                          onDoubleClick={() => {
                            setPreviewOverrideItem(null);
                            setSelectedItemIndex(idx);
                            setPreviewSlideIndex(0);
                            if (item.scriptureRef) {
                              setDockTab("scripture");
                              setScriptureFocusRequest({ ref: item.scriptureRef, nonce: Date.now() });
                            }
                            if (item.songId) {
                              setDockTab("songs");
                              setSongFocusRequest({ songId: item.songId, nonce: Date.now() });
                            }
                            const slides = renderScheduleItemSlides(
                              item,
                              songs,
                              media,
                              themes,
                              themeAssignments,
                              libraryPath,
                              outputResolution
                            );
                            pushLive(slides, 0, item.title, item.id);
                          }}
                          className={`group flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-2 transition ${
                            isLive
                              ? "border-emerald-500/60 bg-emerald-950/30"
                              : isSelected
                              ? "border-blue-500/60 bg-blue-950/30"
                              : "border-transparent bg-neutral-900/50 hover:border-neutral-800 hover:bg-neutral-900"
                          }`}
                        >
                          <GripVertical className="h-3.5 w-3.5 shrink-0 text-neutral-600 group-hover:text-neutral-400" />
                          <div className="shrink-0">{itemIcon(item.kind)}</div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-neutral-100">
                                {item.title}
                              </span>
                              {item.textColorOverride && (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full border border-white/40"
                                  style={{ backgroundColor: item.textColorOverride }}
                                  title={`Custom text colour: ${item.textColorOverride}`}
                                />
                              )}
                              {hasOverrides && !item.textColorOverride && (
                                <span
                                  className="rounded bg-blue-950/40 px-1 text-[9px] text-blue-300"
                                  title="Edited on schedule item"
                                >
                                  ED
                                </span>
                              )}
                              {isLive && (
                                <span className="rounded bg-emerald-600 px-1 py-0.2 text-[9px] font-bold text-white">
                                  LIVE
                                </span>
                              )}
                            </div>
                            {item.subtitle && (
                              <div className="truncate text-[10px] text-neutral-500">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              title="Edit item wording, verse range & text colour"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingScheduleIndex(idx);
                              }}
                              className="rounded p-0.5 text-blue-400 hover:bg-neutral-800"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                moveScheduleItem(idx, idx - 1);
                              }}
                              className="rounded p-0.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
                            >
                              <ChevronUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                moveScheduleItem(idx, idx + 1);
                              }}
                              className="rounded p-0.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
                            >
                              <ChevronDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeScheduleItem(idx);
                              }}
                              className="rounded p-0.5 text-neutral-500 hover:bg-red-950 hover:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                  </div>

                  {/* RESIZABLE HORIZONTAL SPLITTER BETWEEN SCHEDULE AND DETECTED VERSES */}
                  <div
                    onMouseDown={startLeftVerticalResize}
                    title="Drag to resize Service Schedule & Detected Verses panels"
                    className="h-1 shrink-0 cursor-row-resize bg-neutral-800 hover:bg-blue-600/70 transition"
                  />

                  {/* BOTTOM: DOCKED DETECTED VERSES HISTORY */}
                  <div className="flex-1 overflow-hidden min-h-0">
                    <DetectedVersesPanel
                      items={activeSchedule?.detectedVerses ?? []}
                      previewRefKey={previewDetectedRefKey}
                      onPreviewVerse={handlePreviewScripture}
                      onGoLiveVerse={(ref, refKey) => {
                        handleGoLiveScripture(ref);
                        updateActiveScheduleDetectedVerses((prev) =>
                          markDetectedVerseLive(prev, refKey)
                        );
                      }}
                      onAddVerseToSchedule={(ref) =>
                        appendItemToSchedule({
                          id: `item-${crypto.randomUUID()}`,
                          kind: "scripture",
                          title: `${formatReferenceLabel(
                            ref.book,
                            ref.chapter,
                            ref.verseStart,
                            ref.verseEnd
                          )} (${ref.translation})`,
                          scriptureRef: ref,
                        })
                      }
                      onClearHistory={() => updateActiveScheduleDetectedVerses(() => [])}
                    />
                  </div>
                </aside>
                {splitterAfter}
              </React.Fragment>
            );
          }

          if (colId === "workspace") {
            const viewModeOptions: { id: SlideViewMode; title: string; icon: React.ReactNode }[] = [
              { id: "single", title: "Single Slide View", icon: <Square className="h-3 w-3" /> },
              { id: "grid", title: "Grid Thumbnail View", icon: <LayoutGrid className="h-3 w-3" /> },
              { id: "list", title: "Compact List View", icon: <List className="h-3 w-3" /> },
            ];

            const slideGridSection = (
              <section
                style={{ height: `${layout.slideGridHeightPct}%` }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = dragIndex !== null ? "move" : "copy";
                  if (!isDraggingOverPreview) setIsDraggingOverPreview(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsDraggingOverPreview(false);
                  }
                }}
                onDrop={handleDropOnPreview}
                className={`flex flex-col overflow-hidden bg-neutral-950/80 shrink-0 transition ${
                  isDraggingOverPreview ? "ring-2 ring-inset ring-blue-500 bg-blue-950/50/20" : ""
                }`}
              >
                <div className="flex flex-wrap items-center justify-between border-b border-neutral-800 px-3 py-1.5 gap-1.5 min-w-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 truncate text-xs font-semibold text-neutral-100">
                      <span className="rounded bg-blue-950/40 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-blue-300">
                        Preview {isDraggingOverPreview ? "• Drop Here" : ""}
                      </span>
                      <span className="truncate">
                        {selectedItem ? selectedItem.title : "Select or Drop an Item"}
                      </span>
                      {previewOverrideItem && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewOverrideItem(null);
                            setPreviewSlideIndex(0);
                          }}
                          className="shrink-0 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] text-neutral-300 hover:border-blue-500/50 hover:text-white"
                          title="Return Preview to active schedule item"
                        >
                          Back to Schedule
                        </button>
                      )}
                    </div>
                    <div className="text-[10px] text-neutral-500">
                      {previewSlides.length > 0
                        ? `Slide ${Math.min(previewSlideIndex + 1, previewSlides.length)} / ${previewSlides.length} • Double-click or press ${shortcutMap.goLive} for Live`
                        : "Select a song, scripture, or schedule item to preview"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* EasyWorship-style View Mode Switcher (Single / Grid / List) */}
                    <div className="flex items-center rounded-lg border border-neutral-800 bg-neutral-900 p-0.5">
                      {viewModeOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          title={`Preview: ${opt.title}`}
                          onClick={() => updateLayout({ ...layout, previewViewMode: opt.id })}
                          className={`rounded px-1.5 py-1 transition ${
                            layout.previewViewMode === opt.id
                              ? "bg-blue-600 text-white"
                              : "text-neutral-400 hover:text-white"
                          }`}
                        >
                          {opt.icon}
                        </button>
                      ))}
                    </div>

                    {!previewOverrideItem && selectedItem && (
                      <button
                        type="button"
                        onClick={() => setEditingScheduleIndex(selectedItemIndex)}
                        className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs text-neutral-200 hover:border-blue-500/50"
                      >
                        <Pencil className="h-3 w-3 text-blue-400" />
                        Edit
                      </button>
                    )}
                    {selectedItem && previewSlides.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleGoLivePreview()}
                        className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-bold text-white hover:bg-blue-500"
                      >
                        Go Live ({shortcutMap.goLive})
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-3">
                  {previewSlides.length === 0 ? (
                    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-neutral-800 text-xs text-neutral-500">
                      Select a scripture, song, or schedule item — or drop one here to Preview.
                    </div>
                  ) : layout.previewViewMode === "single" ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2">
                      <div
                        onDoubleClick={() => handleGoLivePreview(previewSlideIndex)}
                        title="Double-click to Go Live"
                        className="w-full max-w-[540px] cursor-pointer overflow-hidden rounded-xl border-2 border-blue-500/60 shadow-xl"
                      >
                        <SlideCanvas
                          slide={previewSlide}
                          mode="live"
                          scale="monitor"
                          showTransport={
                            previewSlide?.kind === "media" &&
                            (previewSlide.mediaKind === "video" || previewSlide.mediaKind === "audio")
                          }
                        />
                      </div>
                      {previewSlides.length > 1 && (
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSlideIndex((i) => Math.max(0, i - 1))
                            }
                            disabled={previewSlideIndex <= 0}
                            className="flex items-center gap-1 rounded-md border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-neutral-200 hover:bg-neutral-800 disabled:opacity-40"
                          >
                            <ArrowLeft className="h-3 w-3" />
                            Prev
                          </button>
                          <span className="font-mono text-[11px] text-blue-300">
                            {previewSlideIndex + 1} / {previewSlides.length} •{" "}
                            {previewSlide?.label}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSlideIndex((i) =>
                                Math.min(previewSlides.length - 1, i + 1)
                              )
                            }
                            disabled={previewSlideIndex >= previewSlides.length - 1}
                            className="flex items-center gap-1 rounded-md border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-neutral-200 hover:bg-neutral-800 disabled:opacity-40"
                          >
                            Next
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : layout.previewViewMode === "list" ? (
                    <div className="space-y-1">
                      {previewSlides.map((slide, idx) => {
                        const isPreviewed = idx === previewSlideIndex;
                        const isThisSlideLive =
                          liveSlide?.id === slide.id && outputMode === "live";
                        return (
                          <button
                            key={slide.id}
                            type="button"
                            onClick={() => setPreviewSlideIndex(idx)}
                            onDoubleClick={() => {
                              setPreviewSlideIndex(idx);
                              handleGoLivePreview(idx);
                            }}
                            className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs transition ${
                              isThisSlideLive
                                ? "border-emerald-500/70 bg-emerald-950/30"
                                : isPreviewed
                                ? "border-blue-500/70 bg-blue-950/40"
                                : "border-neutral-800/80 bg-neutral-900/50 hover:border-neutral-700"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-5 shrink-0 font-mono text-[11px] font-bold text-blue-400">
                                {idx + 1}
                              </span>
                              <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200">
                                {slide.label}
                              </span>
                              <span className="truncate text-neutral-300">
                                {slide.body
                                  ? slide.body.replace(/\s+/g, " ")
                                  : slide.kind === "media"
                                  ? `[Media: ${slide.label}]`
                                  : ""}
                              </span>
                            </div>
                            {isThisSlideLive && (
                              <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                LIVE
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {previewSlides.map((slide, idx) => {
                        const isPreviewed = idx === previewSlideIndex;
                        const isThisSlideLive =
                          liveSlide?.id === slide.id && outputMode === "live";
                        return (
                          <button
                            key={slide.id}
                            type="button"
                            onClick={() => setPreviewSlideIndex(idx)}
                            onDoubleClick={() => {
                              setPreviewSlideIndex(idx);
                              handleGoLivePreview(idx);
                            }}
                            className={`group flex flex-col overflow-hidden rounded-lg border text-left transition ${
                              isThisSlideLive
                                ? "border-emerald-500 ring-2 ring-emerald-500/40"
                                : isPreviewed
                                ? "border-blue-500 ring-2 ring-blue-500/30"
                                : "border-neutral-800 hover:border-neutral-600"
                            }`}
                          >
                            <SlideCanvas slide={slide} mode="live" scale="thumbnail" />
                            <div className="flex items-center justify-between bg-neutral-900 px-2 py-1 text-[10px]">
                              <span className="truncate font-medium text-neutral-200">
                                {idx + 1}. {slide.label}
                              </span>
                              {isThisSlideLive && (
                                <span className="font-bold text-emerald-400">LIVE</span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            );

            const librarySection = (
              <section className="flex-1 overflow-hidden min-h-0">
                <LibraryDock
                  activeTab={dockTab}
                  onTabChange={setDockTab}
                  scriptureFocusRequest={scriptureFocusRequest}
                  songFocusRequest={songFocusRequest}
                  kjvReady={kjvReady}
                  translation={translation}
                  onTranslationChange={handleSwitchTranslation}
                  songs={songs}
                  media={media}
                  libraryPath={libraryPath}
                  themes={themes}
                  activeThemeId={activeThemeId}
                  themeAssignments={themeAssignments}
                  onUpdateThemeAssignments={(next) => {
                    setThemeAssignments(next);
                    saveThemeAssignments(next);
                  }}
                  quickFindFocusTrigger={quickFindFocusTrigger}
                  congregationAlert={congregationAlert}
                  stageNote={stageNote}
                  stageTimer={stageTimer}
                  countdownDisplay={countdownDisplay}
                  auditLog={auditLog}
                  pipelineSettings={pipelineSettings}
                  onUpdatePipelineSettings={handleUpdatePipelineSettings}
                  geminiValidation={geminiValidation}
                  deepgramValidation={deepgramValidation}
                  onSaveAndValidateGeminiKey={handleSaveAndValidateGeminiKey}
                  onSaveAndValidateDeepgramKey={handleSaveAndValidateDeepgramKey}
                  pipelineStatusMsg={pipelineStatusMsg}
                  activeEngineLabel={activeEngineLabel}
                  telemetry={telemetry}
                  onSimulateTranscript={handleSimulateTranscript}
                  evaluationWindowText={evaluationWindowText}
                  onClearEvaluationWindow={handleClearEvaluationWindow}
                  whisperModels={whisperModels}
                  downloadingModelId={downloadingModelId}
                  whisperDownloadProgress={downloadProgress}
                  onDownloadWhisperModel={handleDownloadWhisperModel}
                  isListening={isListening}
                  previewSongId={
                    previewOverrideItem?.kind === "song" ? previewOverrideItem.songId : undefined
                  }
                  onPreviewScripture={handlePreviewScripture}
                  onGoLiveScripture={handleGoLiveScripture}
                  onAddScriptureToSchedule={(ref) =>
                    appendItemToSchedule({
                      id: `item-${crypto.randomUUID()}`,
                      kind: "scripture",
                      title: `${formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd)} (${ref.translation})`,
                      scriptureRef: ref,
                    })
                  }
                  onPreviewSong={handlePreviewSong}
                  onGoLiveSong={handleGoLiveSong}
                  onAddSongToSchedule={(song) =>
                    appendItemToSchedule({
                      id: `item-${crypto.randomUUID()}`,
                      kind: "song",
                      title: song.title,
                      subtitle: song.author,
                      songId: song.id,
                    })
                  }
                  onOpenSongEditor={(song) => {
                    if (song) {
                      // Edit: open the same rich editor the New menu uses, pointed at the song's master.
                      setEditingScheduleIndex(null);
                      setEditingDeck(null);
                      setEditingSongMaster(song);
                    } else {
                      // New: identical to the schedule New menu's New Song.
                      setEditingSongMaster(null);
                      setEditingScheduleIndex(null);
                      setEditorMode("song");
                    }
                  }}
                  onDeleteSong={(id) => {
                    const next = songs.filter((s) => s.id !== id);
                    setSongs(next);
                    void deleteCollectionItem("songs", id, next);
                  }}
                  onAddMedia={(asset) => {
                    const normalized = normalizeMediaAsset(asset, libraryPath);
                    setMedia((prev) => {
                      const next = [normalized, ...prev];
                      void saveCollectionItem("media_assets", normalized, next);
                      return next;
                    });
                  }}
                  onUpdateMediaAsset={(updated) => {
                    const normalized = normalizeMediaAsset(updated, libraryPath);
                    const next = media.map((m) => (m.id === normalized.id ? normalized : m));
                    setMedia(next);
                    void saveCollectionItem("media_assets", normalized, next);
                  }}
                  onReplaceAllMedia={(assets) => {
                    const normalized = assets.map((a) => normalizeMediaAsset(a, libraryPath));
                    setMedia(normalized);
                  }}
                  onDeleteMedia={(id) => {
                    const next = media.filter((m) => m.id !== id);
                    setMedia(next);
                    void deleteCollectionItem("media_assets", id, next);
                  }}
                  onPreviewMedia={handlePreviewMedia}
                  onGoLiveMedia={handleGoLiveMedia}
                  onAddMediaToSchedule={(asset) =>
                    appendItemToSchedule({
                      id: `item-${crypto.randomUUID()}`,
                      kind: "media",
                      title: asset.name,
                      subtitle: asset.folder,
                      mediaId: asset.id,
                    })
                  }
                  webLinks={webLinks}
                  onSaveWebLink={handleSaveWebLink}
                  onDeleteWebLink={(id) => persistWebLinks(webLinks.filter((l) => l.id !== id))}
                  onAddWebToSchedule={handleAddWebToSchedule}
                  onOpenWebInBrowser={(url) => {
                    void import("@tauri-apps/plugin-opener")
                      .then(({ openUrl }) => openUrl(url))
                      .catch(() => window.open(url, "_blank"));
                  }}
                  onSelectDefaultTheme={(id) => {
                    const next = themes.map((t) => ({ ...t, isDefault: t.id === id }));
                    setThemes(next);
                    setActiveThemeId(id);
                    const chosen = next.find((t) => t.id === id);
                    if (chosen) void saveCollectionItem("themes", chosen, next);
                  }}
                  onUpdateTheme={(updated) => {
                    const next = themes.map((t) => (t.id === updated.id ? updated : t));
                    setThemes(next);
                    void saveCollectionItem("themes", updated, next);
                  }}
                  onSetCongregationAlert={setCongregationAlert}
                  onSetStageNote={setStageNote}
                  onSetStageTimer={setStageTimer}
                  onSetCountdownDisplay={handleSetCountdownDisplay}
                  activeServiceType={activeSchedule?.serviceType ?? "Sunday 8:30 AM"}
                  lyricFollowMode={lyricFollowMode}
                  onLyricFollowModeChange={(m) => {
                    setLyricFollowMode(m);
                    if (m === "off") setLyricSuggestion(null);
                  }}
                  voiceCommandsEnabled={voiceCommandsEnabled}
                  onVoiceCommandsEnabledChange={setVoiceCommandsEnabled}
                  voiceRequireWake={voiceRequireWake}
                  onVoiceRequireWakeChange={setVoiceRequireWake}
                  voiceCommandLog={voiceCommandLog}
                  sessionTranscriptText={sessionTranscriptLines.join("\n")}
                  sessionProjectedRefs={sessionProjectedRefs}
                  sessionDetectedVerses={activeSchedule?.detectedVerses ?? []}
                  sermonArchives={sermonArchives}
                  onSaveArchive={(archive) => {
                    setSermonArchives((prev) => {
                      const exists = prev.some((a) => a.id === archive.id);
                      const next = exists
                        ? prev.map((a) => (a.id === archive.id ? archive : a))
                        : [archive, ...prev];
                      void saveCollectionItem("sermon_archives", archive, next);
                      return next;
                    });
                  }}
                  onDeleteArchive={(id) => {
                    setSermonArchives((prev) => {
                      const next = prev.filter((a) => a.id !== id);
                      void deleteCollectionItem("sermon_archives", id, next);
                      return next;
                    });
                  }}
                  presentations={presentations}
                  customPresentations={customPresentations}
                  onAddDeckToSchedule={(deck) => appendItemToSchedule(deckToScheduleItem(deck))}
                  onEditDeckMaster={(deck) => {
                    setEditingScheduleIndex(null);
                    setEditorMode("presentation");
                    setEditingDeck(deck);
                  }}
                  onPreviewDeck={handlePreviewDeck}
                  onGoLiveDeck={handleGoLiveDeck}
                  onDeleteCustomDeck={(id) => {
                    setCustomPresentations((prev) => {
                      const next = prev.filter((d) => d.id !== id);
                      void deleteCollectionItem("custom_presentations", id, next);
                      return next;
                    });
                  }}
                  onSavePresentation={(deck) => {
                    setPresentations((prev) => {
                      const next = prev.some((d) => d.id === deck.id)
                        ? prev.map((d) => (d.id === deck.id ? deck : d))
                        : [deck, ...prev];
                      void saveCollectionItem("presentations", deck, next);
                      return next;
                    });
                  }}
                  onDeletePresentation={(id) => {
                    setPresentations((prev) => {
                      const next = prev.filter((d) => d.id !== id);
                      void deleteCollectionItem("presentations", id, next);
                      return next;
                    });
                  }}
                  onAddItemsToSchedule={(newItems) => {
                    if (!activeSchedule || newItems.length === 0) return;
                    const updated: Schedule = {
                      ...activeSchedule,
                      items: [...activeSchedule.items, ...newItems],
                      updatedAt: new Date().toISOString(),
                    };
                    persistSchedule(updated);
                    setPreviewOverrideItem(null);
                    setSelectedItemIndex(activeSchedule.items.length);
                    setPreviewSlideIndex(0);
                  }}
                  transcriptHistoryVersion={transcriptHistoryVersion}
                />
              </section>
            );

            const vSplitter = (
              <div
                onMouseDown={startVerticalResize}
                title="Drag to resize Slide Grid & Library Dock"
                className="h-1 shrink-0 cursor-row-resize bg-neutral-800 hover:bg-blue-600/70 transition"
              />
            );

            return (
              <React.Fragment key="col-workspace">
                <main ref={centerColRef} style={widthStyle} className="flex flex-col overflow-hidden">
                  {layout.libraryPosition === "bottom" ? (
                    <>
                      {slideGridSection}
                      {vSplitter}
                      {librarySection}
                    </>
                  ) : (
                    <>
                      {librarySection}
                      {vSplitter}
                      {slideGridSection}
                    </>
                  )}
                </main>
                {splitterAfter}
              </React.Fragment>
            );
          }

          // colId === "monitors": Right column stacked split — LIVE OUTPUT (top) + LIVE TRANSCRIPTION (bottom)
          const liveViewOptions: { id: SlideViewMode; title: string; icon: React.ReactNode }[] = [
            { id: "single", title: "Single Slide View", icon: <Square className="h-3 w-3" /> },
            { id: "grid", title: "Grid Thumbnail View", icon: <LayoutGrid className="h-3 w-3" /> },
            { id: "list", title: "Compact List View", icon: <List className="h-3 w-3" /> },
          ];

          return (
            <React.Fragment key="col-monitors">
              <aside
                ref={rightColRef}
                style={widthStyle}
                className="flex flex-col bg-neutral-950 overflow-hidden"
              >
                {/* TOP PANEL: LIVE OUTPUT (Mirror of Screens — NO Duplicate Preview) */}
                <section
                  style={{ height: `${layout.rightLiveHeightPct}%` }}
                  className="flex flex-col overflow-hidden p-3 gap-2 shrink-0"
                >
                  <div className="flex items-center justify-between gap-2 shrink-0">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          outputMode === "live" ? "bg-emerald-400 animate-pulse" : "bg-neutral-600"
                        }`}
                      />
                      Live Output ({outputMode.toUpperCase()})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-neutral-400">
                        {liveSlides.length > 0
                          ? `${liveSlideIndex + 1} / ${liveSlides.length}`
                          : "Standby"}
                      </span>
                      <div className="flex items-center rounded-md border border-neutral-800 bg-neutral-900 p-0.5">
                        {liveViewOptions.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            title={`Live Output: ${opt.title}`}
                            onClick={() => updateLayout({ ...layout, liveViewMode: opt.id })}
                            className={`rounded px-1.5 py-0.5 transition ${
                              layout.liveViewMode === opt.id
                                ? "bg-emerald-500 text-neutral-950"
                                : "text-neutral-400 hover:text-white"
                            }`}
                          >
                            {opt.icon}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* LIVE OUTPUT Body: Single / Grid / List */}
                  <div className="flex-1 min-h-0 overflow-y-auto">
                    {layout.liveViewMode === "single" || liveSlides.length === 0 ? (
                      <div>
                        <div className="overflow-hidden rounded-xl border-2 border-emerald-500/50 shadow-lg">
                          <SlideCanvas
                            slide={liveSlide}
                            mode={outputMode}
                            alert={congregationAlert}
                            scale="monitor"
                          />
                        </div>
                        {outputMode === "live" &&
                          (liveSlide?.mediaKind === "video" || liveSlide?.mediaKind === "audio") && (
                            <div className="mt-1.5 flex items-center gap-2 px-1">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400">
                                Output
                              </span>
                              <MediaTransport
                                variant="bar"
                                state={liveMediaState}
                                onTogglePlay={() => publishMediaControl({ action: "toggle" })}
                                onSeek={(t) => publishMediaControl({ action: "seek", timeSec: t })}
                                onToggleLoop={() =>
                                  publishMediaControl({
                                    action: "setLoop",
                                    loop: !(liveMediaState?.loop ?? true),
                                  })
                                }
                                onRestart={() => publishMediaControl({ action: "restart" })}
                              />
                            </div>
                          )}
                      </div>
                    ) : layout.liveViewMode === "grid" ? (
                      <div className="grid grid-cols-2 gap-1.5">
                        {liveSlides.map((slide, idx) => {
                          const isActive = idx === liveSlideIndex && outputMode === "live";
                          return (
                            <button
                              key={slide.id}
                              type="button"
                              onClick={() => {
                                setLiveSlideIndex(idx);
                                setOutputMode("live");
                              }}
                              className={`flex flex-col overflow-hidden rounded-lg border text-left transition ${
                                isActive
                                  ? "border-emerald-400 ring-2 ring-emerald-500/40"
                                  : "border-neutral-800 hover:border-neutral-600"
                              }`}
                            >
                              <SlideCanvas slide={slide} mode="live" scale="thumbnail" />
                              <div className="flex items-center justify-between bg-neutral-900 px-1.5 py-0.5 text-[9px]">
                                <span className="truncate text-neutral-200">
                                  {idx + 1}. {slide.label}
                                </span>
                                {isActive && (
                                  <span className="font-bold text-emerald-400">ON</span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {liveSlides.map((slide, idx) => {
                          const isActive = idx === liveSlideIndex && outputMode === "live";
                          return (
                            <button
                              key={slide.id}
                              type="button"
                              onClick={() => {
                                setLiveSlideIndex(idx);
                                setOutputMode("live");
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                                isActive
                                  ? "border-emerald-500/70 bg-emerald-950/35 text-white"
                                  : "border-neutral-800 bg-neutral-900/50 text-neutral-300 hover:border-neutral-700"
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="w-4 shrink-0 font-mono text-[10px] font-bold text-emerald-400">
                                  {idx + 1}
                                </span>
                                <span className="shrink-0 rounded bg-neutral-800 px-1 py-0.2 text-[9px] text-neutral-300">
                                  {slide.label}
                                </span>
                                <span className="truncate">
                                  {slide.body
                                    ? slide.body.replace(/\s+/g, " ")
                                    : `[Media: ${slide.label}]`}
                                </span>
                              </div>
                              {isActive && (
                                <span className="shrink-0 rounded bg-emerald-600 px-1 text-[8px] font-bold text-white">
                                  LIVE
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Step Prev/Next + Quick Bible Translation Pills */}
                  <div className="shrink-0 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => stepLive(-1)}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        {liveSlide?.kind === "scripture" && liveSlideIndex === 0
                          ? "Prev Verse"
                          : "Prev"}
                      </button>
                      <button
                        type="button"
                        onClick={() => stepLive(1)}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-blue-600 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
                      >
                        {liveSlide?.kind === "scripture" && liveSlideIndex >= liveSlides.length - 1
                          ? "Next Verse"
                          : "Next"}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {kjvReady && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 mr-1">
                          Bible ({shortcutMap.switchTranslation}):
                        </span>
                        {bibleStore.listInstalledTranslations().map((t) => (
                          <button
                            key={t.code}
                            type="button"
                            onClick={() => handleSwitchTranslation(t.code)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                              translation === t.code
                                ? "bg-blue-600 text-white"
                                : "bg-neutral-900 text-neutral-400 border border-neutral-800 hover:text-white"
                            }`}
                          >
                            {t.code}
                          </button>
                        ))}
                        {getBibleSelectOptions(Boolean(loadApiBibleKey().trim()))
                          .filter((o) => o.status === "ready_to_download")
                          .map((o) => (
                            <button
                              key={o.code}
                              type="button"
                              title={`Download & cache ${o.name} offline, then switch`}
                              onClick={() => void handleActivateBible(o.code)}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                                bibleDlCode === o.code
                                  ? "bg-amber-600 text-white"
                                  : "bg-neutral-900 text-amber-300 border border-amber-700/60 hover:text-white"
                              }`}
                            >
                              {bibleDlCode === o.code ? "…" : `${o.code} ↓`}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* RESIZABLE HORIZONTAL SPLITTER (Remembered per operator in OperatorLayoutConfig) */}
                <div
                  onMouseDown={startRightVerticalResize}
                  title="Drag to resize Live Output & Live Transcription panels"
                  className="h-1 shrink-0 cursor-row-resize bg-neutral-800 hover:bg-blue-600/70 transition"
                />

                {/* BOTTOM PANEL: ALWAYS-VISIBLE LIVE TRANSCRIPTION CONSOLE */}
                {(() => {
                  const liveSignalHealth = describeSignalHealth(telemetry);
                  const selectedModelInfo = whisperModels.find(
                    (m) => m.id === pipelineSettings.whisperModel
                  );
                  const installedModels = whisperModels.filter((m) => m.installed);
                  const selectedModelMissing =
                    isTauriRuntime() &&
                    pipelineSettings.sttMode === "offline_whisper" &&
                    workerDiagnostics?.localWhisperCompiled &&
                    (selectedModelInfo
                      ? !selectedModelInfo.installed
                      : !workerDiagnostics.modelExists);
                  const selectedModelCorrupt =
                    isTauriRuntime() &&
                    pipelineSettings.sttMode === "offline_whisper" &&
                    workerDiagnostics?.localWhisperCompiled &&
                    !selectedModelMissing &&
                    ((selectedModelInfo?.installed && selectedModelInfo.integrityOk === false) ||
                      (workerDiagnostics.modelExists &&
                        workerDiagnostics.modelIntegrityOk === false));
                  const activeWorkerModel =
                    workerDiagnostics?.workerActive && workerDiagnostics.activeWorkerModelId
                      ? workerDiagnostics.activeWorkerModelId
                      : null;
                  const loadElapsedSec = Math.round((workerDiagnostics?.loadElapsedMs ?? 0) / 1000);
                  const workerLoadBadge = (() => {
                    if (!workerDiagnostics) return { label: "IDLE", tone: "text-blue-300" };
                    if (workerDiagnostics.modelLoaded && activeWorkerModel) {
                      return { label: "LIVE", tone: "text-emerald-400" };
                    }
                    if (
                      workerDiagnostics.loadState === "stuck" ||
                      (workerDiagnostics.loadState === "loading" &&
                        (workerDiagnostics.loadElapsedMs ?? 0) >= 60_000)
                    ) {
                      return {
                        label: `STUCK${loadElapsedSec > 0 ? ` ${loadElapsedSec}s` : ""}`,
                        tone: "text-red-400",
                      };
                    }
                    if (workerDiagnostics.loadState === "failed") {
                      return { label: "FAILED", tone: "text-red-400" };
                    }
                    if (activeWorkerModel || workerDiagnostics.loadState === "loading") {
                      return {
                        label: `LOADING${loadElapsedSec > 0 ? ` ${loadElapsedSec}s` : ""}`,
                        tone: "text-amber-300",
                      };
                    }
                    return { label: "IDLE", tone: "text-blue-300" };
                  })();

                  return (
                <section className="flex flex-1 min-h-0 flex-col gap-2 overflow-hidden p-3 bg-neutral-950/90">
                  <div className="flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-blue-300">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            isListening
                              ? telemetry.speechActive
                                ? "bg-emerald-400 animate-pulse"
                                : "bg-blue-400 animate-pulse"
                              : "bg-neutral-600"
                          }`}
                        />
                        <span className="truncate">Live Transcript</span>
                        {/* Compact Pewbeam-style 4-bar live audio signal meter (zero layout shift) */}
                        <div
                          title={
                            isListening
                              ? liveSignalHealth.hint ??
                                `Audio level ${telemetry.rmsDb.toFixed(0)} dBFS • gate ${(
                                  telemetry.vadThresholdDb ?? -48
                                ).toFixed(0)} dB`
                              : "Audio meter idle"
                          }
                          className="flex items-end gap-[2px] h-3.5 w-5 shrink-0"
                        >
                          {[-52, -40, -28, -16].map((thresholdDb, barIdx) => {
                            const active = isListening && telemetry.rmsDb >= thresholdDb;
                            const barColor = !active
                              ? "bg-neutral-800"
                              : telemetry.status === "clipping" && barIdx === 3
                              ? "bg-red-400"
                              : telemetry.status === "below_gate" || telemetry.status === "low"
                              ? "bg-amber-400"
                              : "bg-emerald-400";
                            const barHeights = ["h-1", "h-2", "h-2.5", "h-3.5"];
                            return (
                              <span
                                key={thresholdDb}
                                className={`w-[3px] rounded-sm transition-colors duration-100 ${barHeights[barIdx]} ${barColor}`}
                              />
                            );
                          })}
                        </div>
                        {isListening && (
                          <span className="shrink-0 rounded bg-neutral-900 border border-neutral-800 px-1.5 py-0.2 font-mono text-[9.5px] text-neutral-300 tabular-nums">
                            {String(Math.floor(listenSeconds / 60)).padStart(2, "0")}:
                            {String(listenSeconds % 60).padStart(2, "0")}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[10px] text-neutral-400">
                        {pipelineSettings.sttMode === "offline_whisper"
                          ? activeWorkerModel
                            ? `Offline Whisper (${activeWorkerModel})`
                            : `Offline Whisper (${pipelineSettings.whisperModel}) • Idle`
                          : isOnline
                          ? `${activeEngineLabel !== "Idle" ? activeEngineLabel : pipelineSettings.sttMode === "online_deepgram" ? "Deepgram Nova-3" : "Gemini Audio"} • Online`
                          : "Offline Failover"}
                        {pipelineSettings.passB2Enabled ? " • Pass B2 Local" : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {/* Pewbeam-style unmistakable 1-click Online / Offline STT mode switch */}
                      <div
                        className="flex items-center rounded-md border border-neutral-800 bg-neutral-900 p-0.5 text-[9.5px] font-semibold"
                        title="Switch between fast cloud Online transcription (Gemini / Deepgram, 0% CPU) and local Offline Whisper"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const nextOnlineMode = pipelineSettings.deepgramApiKey.trim()
                              ? "online_deepgram"
                              : "online_gemini";
                            if (pipelineSettings.sttMode !== nextOnlineMode) {
                              handleUpdatePipelineSettings({
                                ...pipelineSettings,
                                sttMode: nextOnlineMode,
                              });
                            }
                          }}
                          className={`rounded px-1.5 py-0.5 transition ${
                            pipelineSettings.sttMode !== "offline_whisper"
                              ? "bg-blue-600 text-white shadow-sm"
                              : "text-neutral-400 hover:text-neutral-200"
                          }`}
                        >
                          Online
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (pipelineSettings.sttMode !== "offline_whisper") {
                              handleUpdatePipelineSettings({
                                ...pipelineSettings,
                                sttMode: "offline_whisper",
                              });
                            }
                          }}
                          className={`rounded px-1.5 py-0.5 transition ${
                            pipelineSettings.sttMode === "offline_whisper"
                              ? "bg-blue-600 text-white shadow-sm"
                              : "text-neutral-400 hover:text-neutral-200"
                          }`}
                        >
                          Offline
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowTranscriptDiag((v) => !v)}
                        title="Toggle technical STT worker diagnostics"
                        className={`rounded-md border px-1.5 py-1 text-[9.5px] font-mono transition ${
                          showTranscriptDiag
                            ? "border-blue-500/60 bg-blue-950/60 text-blue-300"
                            : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200"
                        }`}
                      >
                        Diag
                      </button>
                      <button
                        type="button"
                        onClick={() => setDockTab("pipeline")}
                        title="Open AI Pipeline configuration tab"
                        className="rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[10px] text-neutral-300 hover:border-blue-500/50 hover:text-white"
                      >
                        Config
                      </button>
                    </div>
                  </div>

                  {/* INCOMING SCRIPTURE DETECTION CARD (One-key Y Approve / N Dismiss) */}
                  {pendingDetection && (
                    <div className="shrink-0 rounded-lg border-2 border-blue-500 bg-blue-950/60 p-2.5 shadow-xl space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-blue-400">
                          <Sparkles className="h-3 w-3" />
                          {pendingDetection.event.pass === "pass_b2_semantic"
                            ? `Offline Semantic (Pass B2${
                                pendingDetection.event.matchedTranslation
                                  ? ` • ${pendingDetection.event.matchedTranslation}`
                                  : ""
                              })`
                            : pendingDetection.event.pass === "pass_b_gemini"
                            ? "Uncited (Pass B)"
                            : "Detected (Pass A)"}
                        </span>
                        <span className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-mono text-blue-300">
                          {Math.round(pendingDetection.event.confidence * 100)}% •{" "}
                          {pendingDetection.latencyMs}ms
                        </span>
                      </div>
                      <div className="text-xs font-bold text-neutral-100">
                        {pendingDetection.event.referenceLabel} ({translation})
                      </div>
                      <div className="line-clamp-2 text-[11px] text-neutral-300">
                        {bibleStore
                          .getVerseRange({
                            book: pendingDetection.event.book,
                            chapter: pendingDetection.event.chapter,
                            verseStart: pendingDetection.event.verseStart,
                            verseEnd: pendingDetection.event.verseEnd,
                            translation,
                          })
                          .map((v) => v.text)
                          .join(" ")}
                      </div>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => resolvePendingDetection("accepted")}
                          className="flex flex-1 items-center justify-center gap-1 rounded-md bg-blue-600 py-1 text-[11px] font-bold text-white"
                        >
                          <Check className="h-3 w-3" />
                          Approve ({shortcutMap.approveDetection})
                        </button>
                        <button
                          type="button"
                          onClick={() => resolvePendingDetection("dismissed")}
                          className="flex items-center justify-center gap-1 rounded-md bg-neutral-900/90 px-2.5 py-1 text-[11px] text-neutral-300 hover:bg-neutral-800"
                        >
                          <X className="h-3 w-3" />
                          Dismiss ({shortcutMap.dismissDetection})
                        </button>
                      </div>
                    </div>
                  )}

                  {/* LYRIC FOLLOWING SUGGESTION CARD (Module 3) */}
                  {lyricSuggestion && (
                    <div className="shrink-0 rounded-lg border border-sky-500/60 bg-sky-950/50 p-2 shadow-lg space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-sky-300">
                          <Music className="h-3 w-3" />
                          Lyric Follow
                        </span>
                        <span className="font-mono text-sky-200">
                          {Math.round(lyricSuggestion.confidence * 100)}%
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold text-white">
                        Slide {lyricSuggestion.targetSlideIndex + 1}:{" "}
                        {lyricSuggestion.targetSlideLabel}
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (liveSlides.length > 0) {
                              const safeTarget = Math.max(
                                0,
                                Math.min(lyricSuggestion.targetSlideIndex, liveSlides.length - 1)
                              );
                              if (liveSlides[safeTarget]?.kind === "song") {
                                setLiveSlideIndex(safeTarget);
                              }
                            }
                            setLyricSuggestion(null);
                          }}
                          className="flex-1 rounded bg-sky-500 py-0.5 text-[10px] font-bold text-slate-950"
                        >
                          Advance Slide
                        </button>
                        <button
                          type="button"
                          onClick={() => setLyricSuggestion(null)}
                          className="rounded bg-neutral-900 px-2 py-0.5 text-[10px] text-neutral-300"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  {/* BUG 12 & 13: PERSISTENT WORKER BANNERS (Missing Cargo feature, Missing Model + 1-Click Download, Loud Errors) */}
                  {isTauriRuntime() &&
                    pipelineSettings.sttMode === "offline_whisper" &&
                    workerDiagnostics &&
                    !workerDiagnostics.localWhisperCompiled && (
                      <div className="shrink-0 rounded-lg border border-red-500/60 bg-red-950/60 px-2.5 py-2 text-[11px] text-red-100 space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-red-300">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Offline Whisper NOT Compiled in This Build
                        </div>
                        <div className="text-[10px] text-red-200/90 leading-snug">
                          Active Cargo features:{" "}
                          <code className="rounded bg-black/40 px-1 py-0.5 font-mono">
                            {workerDiagnostics.activeCargoFeatures}
                          </code>
                          . Rebuild with <code className="font-mono">--features local-whisper</code>{" "}
                          or switch to Deepgram / Gemini in Config.
                        </div>
                      </div>
                    )}

                  {selectedModelMissing && (
                      <div className="shrink-0 rounded-lg border border-amber-500/60 bg-amber-950/50 px-2.5 py-2 text-[11px] text-amber-100 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-bold text-amber-300">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            Model Not Downloaded: {pipelineSettings.whisperModel}
                          </span>
                          <button
                            type="button"
                            disabled={downloadingModelId !== null}
                            onClick={() =>
                              void handleDownloadWhisperModel(pipelineSettings.whisperModel)
                            }
                            className="flex shrink-0 items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-neutral-950 hover:bg-amber-400 disabled:opacity-50"
                          >
                            <Download className="h-3 w-3" />
                            {downloadingModelId === pipelineSettings.whisperModel
                              ? "Downloading..."
                              : `Download ${pipelineSettings.whisperModel}${
                                  selectedModelInfo ? ` (${selectedModelInfo.sizeMb} MB)` : ""
                                }`}
                          </button>
                        </div>
                        {downloadProgress &&
                          downloadProgress.status === "downloading" &&
                          downloadProgress.modelId === pipelineSettings.whisperModel && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between font-mono text-[9.5px] text-amber-200">
                                <span>Fetching {downloadProgress.filename}</span>
                                <span>
                                  {downloadProgress.downloadedMb.toFixed(1)} /{" "}
                                  {downloadProgress.totalMb.toFixed(0)} MB (
                                  {Math.round(downloadProgress.percent)}%)
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                                <div
                                  className="h-full bg-amber-400 transition-all duration-150"
                                  style={{
                                    width: `${Math.min(100, Math.round(downloadProgress.percent))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        <div
                          className="truncate font-mono text-[9px] text-amber-200/80"
                          title={selectedModelInfo?.path || workerDiagnostics?.modelPath}
                        >
                          Expected: {selectedModelInfo?.path || workerDiagnostics?.modelPath}
                        </div>
                        {installedModels.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[9.5px] text-amber-200/80">
                              Or switch to installed:
                            </span>
                            {installedModels.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                disabled={downloadingModelId !== null}
                                onClick={() =>
                                  handleUpdatePipelineSettings({
                                    ...pipelineSettings,
                                    whisperModel: m.id as WhisperModelId,
                                  })
                                }
                                className="rounded border border-amber-500/50 bg-neutral-900 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200 hover:bg-amber-500 hover:text-neutral-950 disabled:opacity-50"
                              >
                                Use {m.id}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                  {selectedModelCorrupt && (
                    <div className="shrink-0 rounded-lg border border-red-500/70 bg-red-950/60 px-2.5 py-2 text-[11px] text-red-100 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-bold text-red-300">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Model Incomplete / Corrupt: {pipelineSettings.whisperModel}
                        </span>
                        <button
                          type="button"
                          disabled={downloadingModelId !== null}
                          onClick={() =>
                            void handleDownloadWhisperModel(pipelineSettings.whisperModel)
                          }
                          className="flex shrink-0 items-center gap-1 rounded-md bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-red-400 disabled:opacity-50"
                        >
                          <Download className="h-3 w-3" />
                          {downloadingModelId === pipelineSettings.whisperModel
                            ? "Re-downloading..."
                            : `Re-download ${pipelineSettings.whisperModel}`}
                        </button>
                      </div>
                      <div className="font-mono text-[9.5px] text-red-200/90">
                        File on disk is{" "}
                        {(
                          selectedModelInfo?.actualBytes ??
                          workerDiagnostics?.modelSizeBytes ??
                          0
                        ).toLocaleString()}{" "}
                        bytes (expected{" "}
                        {(
                          selectedModelInfo?.expectedBytes ??
                          workerDiagnostics?.modelExpectedBytes ??
                          0
                        ).toLocaleString()}{" "}
                        bytes). Re-download before starting Listen.
                      </div>
                    </div>
                  )}

                  {modelDownloadNote && (
                    <div className="shrink-0 rounded-md border border-emerald-500/40 bg-emerald-950/40 px-2 py-1 text-[10px] text-emerald-200 flex items-center justify-between gap-2">
                      <span className="truncate">{modelDownloadNote}</span>
                      <button
                        type="button"
                        onClick={() => setModelDownloadNote(null)}
                        className="text-emerald-300 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}

                  {(transcriptError || workerDiagnostics?.lastError) && (
                    <div className="shrink-0 rounded-lg border border-red-500/70 bg-red-950/70 px-2.5 py-1.5 text-[10px] text-red-100 space-y-0.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-red-300">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          STT Worker Error
                          {transcriptError?.stage ? ` (${transcriptError.stage})` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => setTranscriptError(null)}
                          className="text-red-300 hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="break-words text-red-100/95 leading-snug">
                        {transcriptError?.message || workerDiagnostics?.lastError}
                      </div>
                    </div>
                  )}

                  {isListening &&
                    pipelineSettings.sttMode === "offline_whisper" &&
                    workerDiagnostics &&
                    !workerDiagnostics.modelLoaded &&
                    workerDiagnostics.loadState === "loading" && (
                      <div className="shrink-0 rounded-lg border border-amber-500/60 bg-amber-950/50 px-2.5 py-1.5 text-[10.5px] text-amber-100 flex items-center justify-between gap-2">
                        <span className="font-semibold text-amber-300">
                          Loading Whisper {pipelineSettings.whisperModel} ({loadElapsedSec}s)… wait
                          until <span className="text-emerald-300">LIVE</span> before speaking.
                        </span>
                      </div>
                    )}

                  {workerDiagnostics?.calibrationWarning && (
                    <div className="shrink-0 rounded-lg border border-amber-500/70 bg-amber-950/60 px-2.5 py-1.5 text-[10px] text-amber-100 flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300 mt-0.5" />
                      <span className="leading-snug">{workerDiagnostics.calibrationWarning}</span>
                    </div>
                  )}

                  {/* COLLAPSIBLE TECHNICAL DIAGNOSTICS STRIP (hidden by default for clean Pewbeam-style transcript view; click Diag or auto-shows on error) */}
                  {(showTranscriptDiag ||
                    workerDiagnostics?.loadState === "stuck" ||
                    workerDiagnostics?.loadState === "failed") && (
                  <div
                    title={
                      workerDiagnostics
                        ? `Features: ${workerDiagnostics.activeCargoFeatures}\nWorker Instance: ${
                            workerDiagnostics.workerInstanceId ?? "none"
                          }\nActive Worker: ${
                            activeWorkerModel ?? "IDLE"
                          } | Selected Dropdown: ${pipelineSettings.whisperModel}\nModel Path: ${
                            workerDiagnostics.modelPath
                          }\nAdaptive VAD: floor ${workerDiagnostics.noiseFloorDb.toFixed(
                            1
                          )} dBFS | gate ${workerDiagnostics.vadThresholdDb.toFixed(1)} dBFS (${
                            workerDiagnostics.vadCalibrated ? "calibrated" : "calibrating"
                          })\nRaw Chunks Total: ${workerDiagnostics.chunksRawTotal} | Gated Total: ${
                            workerDiagnostics.chunksGatedTotal
                          } | Silence Dropped: ${
                            workerDiagnostics.utterancesDroppedSilence ?? 0
                          } | PCM Send Failures: ${workerDiagnostics.pcmSendFailures}\nBus Topic: ${
                            workerDiagnostics.transcriptTopic
                          }\nLog: ${workerDiagnostics.logPath || "n/a"}`
                        : pipelineStatusMsg
                    }
                    className="shrink-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-neutral-800 bg-neutral-900/90 px-2 py-1 font-mono text-[9.5px] text-neutral-300"
                  >
                    <span className="text-neutral-400">
                      Feat:{" "}
                      <strong
                        className={
                          workerDiagnostics?.localWhisperCompiled
                            ? "text-emerald-400"
                            : "text-amber-300"
                        }
                      >
                        {workerDiagnostics?.activeCargoFeatures ??
                          (isTauriRuntime() ? "probing..." : "browser")}
                      </strong>
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span>
                      Worker:{" "}
                      <strong
                        className={
                          selectedModelMissing || selectedModelCorrupt
                            ? "text-red-400"
                            : workerLoadBadge.tone
                        }
                      >
                        {activeWorkerModel
                          ? `${workerDiagnostics?.workerInstanceId ? `${workerDiagnostics.workerInstanceId} ` : ""}${activeWorkerModel} (${workerLoadBadge.label})`
                          : workerDiagnostics?.loadState === "failed" ||
                            workerDiagnostics?.loadState === "stuck"
                          ? `${workerDiagnostics?.workerInstanceId ? `${workerDiagnostics.workerInstanceId} ` : ""}${pipelineSettings.whisperModel} (${workerLoadBadge.label})`
                          : `IDLE (sel: ${pipelineSettings.whisperModel})`}
                      </strong>
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span>
                      In raw:{" "}
                      <strong className="text-neutral-100">
                        {workerDiagnostics
                          ? `${(workerDiagnostics.chunksRawPerSec ?? workerDiagnostics.chunksPerSec).toFixed(1)}/s`
                          : "0.0/s"}
                      </strong>
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span>
                      In gated:{" "}
                      <strong
                        className={
                          (workerDiagnostics?.chunksGatedPerSec ?? 0) > 0
                            ? "text-emerald-400"
                            : "text-neutral-300"
                        }
                      >
                        {workerDiagnostics
                          ? `${(workerDiagnostics.chunksGatedPerSec ?? 0).toFixed(1)}/s`
                          : "0.0/s"}
                      </strong>
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span>
                      Gate:{" "}
                      <strong className="text-neutral-200">
                        {(workerDiagnostics?.vadThresholdDb ?? telemetry.vadThresholdDb ?? -48).toFixed(0)}dB
                      </strong>
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span>
                      Inf:{" "}
                      <strong className="text-neutral-100">
                        {workerDiagnostics?.inferenceAttempts ?? 0}
                      </strong>
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span>
                      Out:{" "}
                      <strong className="text-blue-300">
                        {workerDiagnostics
                          ? Math.max(workerDiagnostics.transcriptsEmitted, transcripts.length)
                          : transcripts.length}
                      </strong>
                    </span>
                    {(workerDiagnostics?.pcmSendFailures ?? telemetry.pcmSendFailures ?? 0) > 0 && (
                      <>
                        <span className="text-neutral-600">•</span>
                        <span className="font-bold text-red-400">
                          Drop: {workerDiagnostics?.pcmSendFailures ?? telemetry.pcmSendFailures}
                        </span>
                      </>
                    )}
                  </div>
                  )}

                  {/* PEWBEAM-STYLE BOTTOM-ANCHORED LIVE TRANSCRIPT FEED */}
                  <div className="relative flex-1 min-h-0 overflow-hidden rounded-lg border border-neutral-800/80 bg-black/70">
                    {/* Subtle top fade so older lines melt upward cleanly */}
                    {transcripts.length > 2 && (
                      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-black/90 to-transparent" />
                    )}
                    <div
                      ref={transcriptScrollRef}
                      className="h-full overflow-y-auto px-3 py-2.5"
                    >
                      {transcripts.length === 0 ? (
                        <div className="flex h-full flex-col items-center justify-center gap-2 text-center px-3">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-neutral-800 bg-neutral-900/90 text-neutral-400">
                            <Mic
                              className={`h-4 w-4 ${
                                isListening ? "text-emerald-400 animate-pulse" : "text-neutral-500"
                              }`}
                            />
                          </div>
                          <div className="text-[11px] text-neutral-400 leading-relaxed max-w-[260px]">
                            {isListening
                              ? pipelineSettings.sttMode === "offline_whisper"
                                ? `Offline Whisper (${pipelineSettings.whisperModel}) listening… speak clearly or click Online above for instant 0%-CPU cloud streaming.`
                                : `${activeEngineLabel !== "Idle" ? activeEngineLabel : "Online STT"} listening… live transcription will stream here as you speak.`
                              : "Click below to start live transcription and follow along in real time."}
                          </div>
                        </div>
                      ) : (
                        <div className="flex min-h-full flex-col justify-end space-y-2">
                          {[...transcripts]
                            .slice(0, 40)
                            .reverse()
                            .map((seg, idx, arr) => {
                              const isLatest = idx === arr.length - 1;
                              if (isLatest) {
                                return (
                                  <div
                                    key={seg.id}
                                    className="rounded-lg border border-blue-500/45 bg-neutral-900/95 px-2.5 py-2 text-[12px] font-medium leading-relaxed text-white shadow-sm"
                                  >
                                    <span>{seg.text}</span>
                                    {isListening && (
                                      <span
                                        aria-label="Live listening indicator"
                                        className="ml-1.5 inline-block h-2 w-2 rounded-full bg-red-500 align-middle animate-pulse"
                                      />
                                    )}
                                  </div>
                                );
                              }
                              return (
                                <div
                                  key={seg.id}
                                  className="px-1 text-[11.5px] leading-relaxed text-neutral-400"
                                >
                                  {seg.text}
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* PEWBEAM-STYLE BOTTOM START / STOP TRANSCRIBING BUTTON */}
                  <button
                    type="button"
                    onClick={() => void handleToggleListening()}
                    className={`shrink-0 flex w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                      isListening
                        ? "border border-red-500/50 bg-red-950/60 text-red-300 hover:bg-red-900/70 hover:text-white"
                        : "bg-blue-600 text-white hover:bg-blue-500 shadow-sm"
                    }`}
                  >
                    {isListening ? (
                      <>
                        <span className="h-2 w-2 rounded-sm bg-red-400" />
                        Stop transcribing
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Start transcribing
                      </>
                    )}
                  </button>
                </section>
                  );
                })()}
              </aside>
              {splitterAfter}
            </React.Fragment>
          );
        })}
      </div>

      {/* UNIFIED EASYWORSHIP WYSIWYG EDITOR MODAL (New Dropdown + Non-Destructive Schedule Item Editing) */}
      <EasyWorshipEditorModal
        open={
          editorMode !== null || editingScheduleIndex !== null || editingDeck !== null || editingSongMaster !== null
        }
        mode={editorMode ?? "slide"}
        editingItem={
          editingSongMaster
            ? {
                // B49 fix: a fresh random id on every OperatorDeck render refired the editor
                // modal's init effect and wiped unsaved work (+Verse/+Chorus adds vanished).
                // Stable id per song master instead.
                id: `item-song-master-${editingSongMaster.id}`,
                kind: "song" as const,
                title: editingSongMaster.title,
                subtitle: editingSongMaster.author || undefined,
                songId: editingSongMaster.id,
                // B53b fix-list item 6: the master's themeId no longer rides along. The
                // SONGS theme assignment governs projection unless the operator picks a
                // theme here, so theme-editor margin changes reach every projected song.
                // B53: the master's auto-fit and style override ride along so the editor
                // shows exactly what is saved on the library master.
                autoFit: editingSongMaster.autoFit,
                styleOverride: editingSongMaster.styleOverride,
              }
            : editingDeck
            ? {
                id: editingDeck.id,
                kind: "slide" as const,
                title: editingDeck.name,
                subtitle: `Presentation (${editingDeck.slides.length} slides)`,
                customSlides: editingDeck.slides,
                deckId: editingDeck.id,
                themeId: editingDeck.themeId,
              }
            : editingScheduleIndex !== null && activeSchedule
              ? activeSchedule.items[editingScheduleIndex] ?? null
              : null
        }
        editScope={
          editingDeck || editingSongMaster ? "library" : editingScheduleIndex !== null ? "schedule" : undefined
        }
        songs={songs}
        media={media}
        themes={themes}
        themeAssignments={themeAssignments}
        libraryPath={libraryPath}
        defaultTranslation={translation}
        activeSchedule={activeSchedule ?? null}
        onClose={() => {
          setEditorMode(null);
          setEditingScheduleIndex(null);
          setEditingDeck(null);
          setEditingSongMaster(null);
        }}
        onSaveScheduleItem={(savedItem, isEditingExisting, libraryOnly, syncToLibrary) => {
          // B40: a song edit launched from the Songs tab saves only its library master
          // (onSaveSongToLibrary); the schedule is never touched from here.
          if (editingSongMaster) {
            setEditingSongMaster(null);
            return;
          }
          // B37 two-edit rule: an edit launched from the Presentation Library saves the MASTER
          // and syncs linked schedule copies; an edit launched on the schedule stays local.
          if (editingDeck) {
            handleSaveDeckMaster(savedItem, editingDeck.id);
            setEditingDeck(null);
            return;
          }
          // B52: a schedule presentation edit with the library-sync checkbox checked publishes
          // to the deck master (and its other unedited schedule copies).
          if (editingScheduleIndex !== null && syncToLibrary && savedItem.deckId) {
            handleSaveDeckMaster(savedItem, savedItem.deckId);
          }
          // B37: a brand-new presentation lands in BOTH the Presentation Library (master) and the schedule
          if (
            !isEditingExisting &&
            editorMode === "presentation" &&
            (savedItem.customSlides?.length ?? 0) > 0
          ) {
            const now = new Date().toISOString();
            const deck: PresentationDeck = {
              id: savedItem.id,
              name: savedItem.title,
              slides: savedItem.customSlides ?? [],
              themeId: savedItem.themeId,
              createdAt: now,
              updatedAt: now,
            };
            const deckExists = customPresentations.some((d) => d.id === deck.id);
            const nextDecks = deckExists
              ? customPresentations.map((d) => (d.id === deck.id ? deck : d))
              : [deck, ...customPresentations];
            setCustomPresentations(nextDecks);
            void saveCollectionItem("custom_presentations", deck, nextDecks);
            savedItem = { ...savedItem, deckId: deck.id };
          }
          if (isEditingExisting && savedItem.deckId) {
            // Temporary schedule edit: detach this copy so master edits never overwrite it
            savedItem = { ...savedItem, deckEdited: true };
          }
          // B38: libraryOnly saves the deck to the Presentation Library without touching the schedule
          if (libraryOnly) {
            setPreviewOverrideItem(null);
            return;
          }
          if (isEditingExisting && activeSchedule && editingScheduleIndex !== null) {
            const nextItems = activeSchedule.items.map((it, idx) =>
              idx === editingScheduleIndex ? savedItem : it
            );
            persistSchedule({
              ...activeSchedule,
              items: nextItems,
              updatedAt: new Date().toISOString(),
            });
          } else {
            setPreviewOverrideItem(null);
            appendItemToSchedule(savedItem);
          }
        }}
        onSaveSongToLibrary={(song) => {
          const exists = songs.some((s) => s.id === song.id);
          const next = exists
            ? songs.map((s) => (s.id === song.id ? song : s))
            : [song, ...songs];
          setSongs(next);
          void saveCollectionItem("songs", song, next);
        }}
        onAddMediaAssets={(assets) => {
          if (assets.length === 0) return;
          const normalized = assets.map((a) => normalizeMediaAsset(a, libraryPath));
          const next = [...normalized, ...media];
          setMedia(next);
          normalized.forEach((a) => void saveCollectionItem("media_assets", a, next));
        }}
        onCreateSchedule={handleCreateNewSchedule}
      />

      {/* SETTINGS, SHORTCUTS, PHONE REMOTE, BACKUP & SUNDAY CHECKLIST MODAL */}
      <SettingsAndShipModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        songs={songs}
        schedules={schedules}
        themes={themes}
        sermonArchives={sermonArchives}
        auditLog={auditLog}
        shortcutMap={shortcutMap}
        onUpdateShortcutMap={(next) => {
          setShortcutMap(next);
          saveShortcutMap(next);
        }}
        pipelineSettings={pipelineSettings}
        onUpdatePipelineSettings={handleUpdatePipelineSettings}
        geminiValidation={geminiValidation}
        deepgramValidation={deepgramValidation}
        onSaveAndValidateGeminiKey={handleSaveAndValidateGeminiKey}
        onSaveAndValidateDeepgramKey={handleSaveAndValidateDeepgramKey}
        onRevalidateKeys={handleRevalidateKeys}
        uiThemePref={uiThemePref}
        onChangeUiThemePref={handleChangeUiThemePref}
        agenticSection={
          <AgenticPanel
            geminiApiKey={pipelineSettings.geminiApiKey}
            translation={translation}
            activeServiceType={activeSchedule?.serviceType ?? "Sunday 8:30 AM"}
            lyricFollowMode={lyricFollowMode}
            onLyricFollowModeChange={(m) => {
              setLyricFollowMode(m);
              if (m === "off") setLyricSuggestion(null);
            }}
            voiceCommandsEnabled={voiceCommandsEnabled}
            onVoiceCommandsEnabledChange={setVoiceCommandsEnabled}
            voiceRequireWake={voiceRequireWake}
            onVoiceRequireWakeChange={setVoiceRequireWake}
            voiceCommandLog={voiceCommandLog}
            sessionTranscriptText={sessionTranscriptLines.join("\n")}
            sessionProjectedRefs={sessionProjectedRefs}
            sessionDetectedVerses={activeSchedule?.detectedVerses ?? []}
            sermonArchives={sermonArchives}
            onSaveArchive={(archive) => {
              setSermonArchives((prev) => {
                const exists = prev.some((a) => a.id === archive.id);
                const next = exists
                  ? prev.map((a) => (a.id === archive.id ? archive : a))
                  : [archive, ...prev];
                void saveCollectionItem("sermon_archives", archive, next);
                return next;
              });
            }}
            onDeleteArchive={(id) => {
              setSermonArchives((prev) => {
                const next = prev.filter((a) => a.id !== id);
                void deleteCollectionItem("sermon_archives", id, next);
                return next;
              });
            }}
            onAddItemsToSchedule={(newItems) => {
              if (!activeSchedule || newItems.length === 0) return;
              const updated: Schedule = {
                ...activeSchedule,
                items: [...activeSchedule.items, ...newItems],
                updatedAt: new Date().toISOString(),
              };
              persistSchedule(updated);
              setPreviewOverrideItem(null);
              setSelectedItemIndex(activeSchedule.items.length);
              setPreviewSlideIndex(0);
            }}
          />
        }
        onRemotePinChange={setRemotePin}
        onOpenEasyWorshipImport={() => setEwImportOpen(true)}
        onLibraryMoved={() => {
          void hydrateCollectionsFromDb();
        }}
        onRestoreBackup={(bundle: ChurchBackupBundle) => {
          setSongs(bundle.songs);
          setSchedules(bundle.schedules);
          setThemes(bundle.themes);
          setSermonArchives(bundle.sermonArchives);
          setAuditLog(bundle.auditLog);
          bundle.songs.forEach((s) => void saveCollectionItem("songs", s, bundle.songs));
          bundle.schedules.forEach((sc) =>
            void saveCollectionItem("schedules", sc, bundle.schedules)
          );
          bundle.themes.forEach((t) => void saveCollectionItem("themes", t, bundle.themes));
          bundle.sermonArchives.forEach((a) =>
            void saveCollectionItem("sermon_archives", a, bundle.sermonArchives)
          );
          if (bundle.schedules[0]) {
            setActiveScheduleId(bundle.schedules[0].id);
            saveActiveScheduleId(bundle.schedules[0].id);
          }
        }}
      />

      {/* EASYWORSHIP 7 MIGRATION IMPORTER MODAL (PRD v1.4) */}
      <EasyWorshipImportModal
        open={ewImportOpen}
        onClose={() => setEwImportOpen(false)}
        existingSongs={songs}
        onCommitImport={(importedSongs, importedMedia) => {
          if (importedSongs.length > 0) {
            const mergedSongs = [...importedSongs, ...songs];
            setSongs(mergedSongs);
            importedSongs.forEach((s) => void saveCollectionItem("songs", s, mergedSongs));
          }
          if (importedMedia.length > 0) {
            const mergedMedia = [...importedMedia, ...media];
            setMedia(mergedMedia);
            importedMedia.forEach((m) => void saveCollectionItem("media_assets", m, mergedMedia));
          }
        }}
      />

      {/* FIRST-LAUNCH DATA LIBRARY PICKER (PRD v1.5) */}
      <OnboardingTour open={tourOpen} onClose={closeTour} />
      <FirstLaunchLibraryModal
        open={showFirstLaunchModal}
        initialInfo={firstLaunchInfo}
        onComplete={() => {
          setShowFirstLaunchModal(false);
          setFirstLaunchInfo(null);
          void hydrateCollectionsFromDb();
        }}
      />

      {/* QUICK JUMP MODAL (Ctrl+K) */}
      <QuickJumpModal
        open={quickJumpOpen}
        onClose={() => setQuickJumpOpen(false)}
        songs={songs}
        translation={translation}
        kjvReady={kjvReady}
        onGoLiveScripture={handleGoLiveScripture}
        onGoLiveSong={handleGoLiveSong}
      />
    </div>
  );
};
