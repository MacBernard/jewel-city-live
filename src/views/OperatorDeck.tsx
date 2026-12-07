import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Mic,
  MicOff,
  Monitor,
  Music,
  Plus,
  Radio,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Tv,
  WifiOff,
  X,
} from "lucide-react";
import {
  AlertBanner,
  AuditLogEntry,
  DisplayInfo,
  LivePresentationState,
  LyricFollowSuggestion,
  MediaAsset,
  OutputMode,
  RenderedSlide,
  Schedule,
  ScheduleItem,
  ScriptureRef,
  SermonArchive,
  Song,
  StageNote,
  StageTimer,
  ThemeConfig,
  VerseDetectionEvent,
} from "../types/domain";
import { bibleStore } from "../lib/bibleStore";
import { formatReferenceLabel, parseScriptureReference } from "../lib/bibleParser";
import { presentationBus } from "../lib/eventBus";
import {
  buildScriptureSlides,
  buildSongSlides,
  renderScheduleItemSlides,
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
  tauriListDisplays,
  tauriOpenDisplay,
} from "../lib/tauriBridge";
import { SlideCanvas } from "../components/SlideCanvas";
import { QuickJumpModal } from "../components/QuickJumpModal";
import { DockTab, LibraryDock } from "../components/LibraryDock";
import { AudioSignalTelemetry, IDLE_TELEMETRY } from "../lib/pipeline/audioCapture";
import {
  loadPipelineSettings,
  PipelineSettings,
  savePipelineSettings,
} from "../lib/pipeline/pipelineSettings";
import { PipelineRunner } from "../lib/pipeline/pipelineRunner";
import { TranscriptSegment } from "../lib/pipeline/transcriptionEngines";
import { LyricFollowMode } from "../components/AgenticPanel";
import { matchSungLyricSlide } from "../lib/agentic/lyricFollower";
import { parseVoiceCommand } from "../lib/agentic/voiceCommands";
import { SettingsAndShipModal } from "../components/SettingsAndShipModal";
import {
  ChurchBackupBundle,
  loadRemotePin,
  verifyRemoteCommandPin,
} from "../lib/backupAndRemote";

export const OperatorDeck: React.FC = () => {
  const [kjvReady, setKjvReady] = useState(false);
  const [translation, setTranslation] = useState("KJV");
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);

  // Collections persisted to SQLite (Tauri) / localStorage (Browser)
  const [songs, setSongs] = useState<Song[]>(DEFAULT_SONGS);
  const [themes, setThemes] = useState<ThemeConfig[]>(DEFAULT_THEMES);
  const [activeThemeId, setActiveThemeId] = useState<string>(JEWEL_CITY_ROYAL_THEME.id);
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>(DEFAULT_SCHEDULES);
  const [activeScheduleId, setActiveScheduleId] = useState<string>(DEFAULT_SCHEDULES[0].id);

  // Preview selection
  const [selectedItemIndex, setSelectedItemIndex] = useState<number>(0);
  const [previewSlideIndex, setPreviewSlideIndex] = useState<number>(0);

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
  const [sessionTranscriptLines, setSessionTranscriptLines] = useState<string[]>([]);
  const [sessionProjectedRefs, setSessionProjectedRefs] = useState<string[]>([]);
  const [sermonArchives, setSermonArchives] = useState<SermonArchive[]>([]);
  const lastVoiceCmdAtRef = useRef<number>(0);
  const lastLyricTurnAtRef = useRef<number>(0);

  // UI state
  const [dockTab, setDockTab] = useState<DockTab>("scripture");
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [showNewSlideModal, setShowNewSlideModal] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [remotePin, setRemotePin] = useState(() => loadRemotePin());
  const [newSlideHeading, setNewSlideHeading] = useState("");
  const [newSlideBody, setNewSlideBody] = useState("");
  const [newSlideFooter, setNewSlideFooter] = useState("Jewel City Church Gombe");

  // Load bundled offline Bibles (KJV + ASV + BBE + WEB) + persisted collections on boot
  useEffect(() => {
    void (async () => {
      try {
        await bibleStore.ensureBundledLoaded();
        setKjvReady(true);
      } catch (err) {
        console.error("Failed to load bundled Bibles:", err);
      }
    })();

    void (async () => {
      const [loadedSongs, loadedThemes, loadedSchedules, loadedMedia, loadedArchives, foundDisplays] =
        await Promise.all([
          loadCollection<Song>("songs", DEFAULT_SONGS),
          loadCollection<ThemeConfig>("themes", DEFAULT_THEMES),
          loadCollection<Schedule>("schedules", DEFAULT_SCHEDULES),
          loadMediaAssets(),
          loadCollection<SermonArchive>("sermon_archives", []),
          tauriListDisplays(),
        ]);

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
      setMedia(loadedMedia);
      setSermonArchives(loadedArchives);
      setDisplays(foundDisplays);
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

  const activeTheme = useMemo(
    () => themes.find((t) => t.id === activeThemeId) ?? JEWEL_CITY_ROYAL_THEME,
    [themes, activeThemeId]
  );

  const activeSchedule = useMemo(
    () => schedules.find((s) => s.id === activeScheduleId) ?? schedules[0],
    [schedules, activeScheduleId]
  );

  const selectedItem = activeSchedule?.items[selectedItemIndex] ?? null;

  const previewSlides = useMemo(() => {
    if (!selectedItem) return [];
    // Re-evaluate once KJV finishes loading
    void kjvReady;
    return renderScheduleItemSlides(selectedItem, songs, media, themes, activeTheme);
  }, [selectedItem, songs, media, themes, activeTheme, kjvReady]);

  const previewSlide = previewSlides[previewSlideIndex] ?? previewSlides[0] ?? null;
  const liveSlide = liveSlides[liveSlideIndex] ?? null;
  const nextLiveSlide = liveSlides[liveSlideIndex + 1] ?? null;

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
    ]
  );

  // Sync every presentation change over the local WebSocket / BroadcastChannel event bus
  useEffect(() => {
    presentationBus.publish({ type: "STATE_SYNC", payload: livePresentationState });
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

  // Push any slide array live
  const pushLive = useCallback(
    (slides: RenderedSlide[], index: number, title: string, itemId: string | null = null) => {
      if (slides.length === 0) return;
      const safeIdx = Math.max(0, Math.min(index, slides.length - 1));
      setLiveSlides(slides);
      setLiveSlideIndex(safeIdx);
      setLiveItemTitle(title);
      setLiveItemId(itemId);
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

  const handleGoLiveScripture = useCallback(
    (ref: ScriptureRef) => {
      const slides = buildScriptureSlides(ref, activeTheme);
      const label = `${formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd)} (${ref.translation})`;
      setSessionProjectedRefs((prev) => (prev.includes(label) ? prev : [...prev, label]));
      pushLive(slides, 0, label, null);
    },
    [activeTheme, pushLive]
  );

  /**
   * One-keystroke translation switcher (PRD v1.1):
   * Switches active translation and immediately re-projects the current live scripture in place.
   */
  const handleSwitchTranslation = useCallback(
    (nextCode: string) => {
      const upper = nextCode.toUpperCase();
      setTranslation(upper);
      const current = liveSlides[liveSlideIndex];
      if (current?.kind === "scripture" && current.scriptureRef && outputMode === "live") {
        handleGoLiveScripture({
          ...current.scriptureRef,
          translation: upper,
        });
      }
    },
    [liveSlides, liveSlideIndex, outputMode, handleGoLiveScripture]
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

  const handleGoLiveSong = useCallback(
    (song: Song) => {
      const slides = buildSongSlides(song, activeTheme);
      pushLive(slides, 0, song.title, null);
    },
    [activeTheme, pushLive]
  );

  const handleGoLiveMedia = useCallback(
    (asset: MediaAsset) => {
      const slide: RenderedSlide = {
        id: `media-live-${asset.id}`,
        kind: "media",
        label: asset.name,
        body: "",
        mediaSrc: asset.src,
        mediaKind: asset.kind,
        theme: activeTheme,
      };
      pushLive([slide], 0, asset.name, null);
    },
    [activeTheme, pushLive]
  );

  // Step slide or step verse when live on Scripture
  const stepLive = useCallback(
    (delta: -1 | 1) => {
      if (liveSlides.length === 0) return;
      const nextIdx = liveSlideIndex + delta;
      if (nextIdx >= 0 && nextIdx < liveSlides.length) {
        setLiveSlideIndex(nextIdx);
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

  // Handle Module 1 Pipeline detection (Pass A or Pass B)
  const handlePipelineDetection = useCallback(
    (ev: VerseDetectionEvent, latencyMs: number) => {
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
        setPendingDetection({ event: ev, latencyMs });
      }
    },
    [pipelineSettings.confirmMode, pipelineSettings.autoProjectThreshold, handleGoLiveScripture, translation]
  );

  const detectionHandlerRef = useRef(handlePipelineDetection);
  useEffect(() => {
    detectionHandlerRef.current = handlePipelineDetection;
  }, [handlePipelineDetection]);

  // Unified Module 3 transcript consumer: Lyric Following + Toggleable Voice Commands + Sermon Recorder
  const handleModule3Transcript = useCallback(
    (seg: TranscriptSegment) => {
      if (seg.isFinal && seg.text.trim()) {
        setSessionTranscriptLines((prev) => [...prev, seg.text.trim()]);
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
                if (match.action.code && bibleStore.isInstalled(match.action.code)) {
                  handleSwitchTranslation(match.action.code);
                } else {
                  handleCycleTranslation(1);
                }
                break;
            }
            return;
          }
        }
      }

      // 2. Lyric Following (only when live on a Song)
      if (
        lyricFollowMode !== "off" &&
        outputMode === "live" &&
        liveSlides[liveSlideIndex]?.kind === "song"
      ) {
        const suggestion = matchSungLyricSlide(seg.text, liveSlides, liveSlideIndex);
        if (suggestion) {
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

  // Initialize Module 1 PipelineRunner once and stop cleanly on unmount
  useEffect(() => {
    const runner = new PipelineRunner(pipelineSettings, {
      onTelemetry: (t) => setTelemetry(t),
      onTranscript: (seg) => {
        setTranscripts((prev) => [seg, ...prev].slice(0, 40));
        module3TranscriptRef.current(seg);
      },
      onDetection: ({ detection, latencyMs }) => {
        detectionHandlerRef.current(detection, latencyMs);
      },
      onStatus: (msg, running, label) => {
        setPipelineStatusMsg(msg);
        setIsListening(running);
        setActiveEngineLabel(label);
      },
    });
    runnerRef.current = runner;
    return () => {
      void runner.stop();
      runnerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpdatePipelineSettings = useCallback((next: PipelineSettings) => {
    setPipelineSettings(next);
    savePipelineSettings(next);
    runnerRef.current?.updateSettings(next);
  }, []);

  const handleToggleListening = useCallback(async () => {
    const runner = runnerRef.current;
    if (!runner) return;
    if (runner.isRunning()) {
      await runner.stop();
    } else {
      await runner.start(pipelineSettings);
    }
  }, [pipelineSettings]);

  const handleSimulateTranscript = useCallback((text: string) => {
    const seg: TranscriptSegment = {
      id: crypto.randomUUID(),
      text,
      isFinal: true,
      timestampMs: Date.now(),
      engine: "Simulator",
    };
    setTranscripts((prev) => [seg, ...prev].slice(0, 40));
    module3TranscriptRef.current(seg);
    void runnerRef.current?.evaluateTranscript(seg);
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
    [pendingDetection, handleGoLiveScripture, translation]
  );

  // Keyboard-first Booth Shortcuts (Spec 02 §1.7)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickJumpOpen((v) => !v);
        return;
      }

      if (inInput || quickJumpOpen || showNewSlideModal) return;

      // Operator-Confirm toast quick keys (Y / N)
      if (pendingDetection) {
        if (e.key.toLowerCase() === "y") {
          e.preventDefault();
          resolvePendingDetection("accepted");
          return;
        }
        if (e.key.toLowerCase() === "n") {
          e.preventDefault();
          resolvePendingDetection("dismissed");
          return;
        }
      }

      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " ") {
        e.preventDefault();
        stepLive(1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        stepLive(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        handleGoLivePreview();
      } else if (e.key === "F1" || e.key.toLowerCase() === "b") {
        e.preventDefault();
        setOutputMode((m) => (m === "black" ? "live" : "black"));
      } else if (e.key === "F2" || e.key.toLowerCase() === "c") {
        e.preventDefault();
        setOutputMode((m) => (m === "clear" ? "live" : "clear"));
      } else if (e.key === "F3" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        setOutputMode((m) => (m === "logo" ? "live" : "logo"));
      } else if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        handleCycleTranslation(e.shiftKey ? -1 : 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (congregationAlert) {
          setCongregationAlert(null);
        } else {
          setOutputMode("clear");
        }
      } else if (e.key === "F5") {
        e.preventDefault();
        void tauriOpenDisplay("output", displays.length > 1 ? 1 : 0, displays.length > 1);
      } else if (e.key === "F6") {
        e.preventDefault();
        void tauriOpenDisplay("stage", displays.length > 2 ? 2 : 0, displays.length > 2);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    quickJumpOpen,
    showNewSlideModal,
    pendingDetection,
    resolvePendingDetection,
    stepLive,
    handleGoLivePreview,
    congregationAlert,
    displays.length,
    handleCycleTranslation,
  ]);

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

  const duplicateCurrentSchedule = () => {
    if (!activeSchedule) return;
    const copy: Schedule = {
      ...activeSchedule,
      id: `sched-${crypto.randomUUID()}`,
      name: `${activeSchedule.name} (Copy)`,
      isTemplate: false,
      updatedAt: new Date().toISOString(),
    };
    const next = [copy, ...schedules];
    setSchedules(next);
    setActiveScheduleId(copy.id);
    saveActiveScheduleId(copy.id);
    void saveCollectionItem("schedules", copy, next);
  };

  const handleAddCustomSlide = () => {
    if (!newSlideBody.trim()) return;
    appendItemToSchedule({
      id: `item-${crypto.randomUUID()}`,
      kind: "slide",
      title: newSlideHeading.trim() || "Custom Slide",
      customSlides: [
        {
          id: `s-${crypto.randomUUID()}`,
          heading: newSlideHeading.trim() || undefined,
          body: newSlideBody.trim(),
          footer: newSlideFooter.trim() || undefined,
        },
      ],
    });
    setNewSlideHeading("");
    setNewSlideBody("");
    setShowNewSlideModal(false);
  };

  const itemIcon = (kind: ScheduleItem["kind"]) => {
    switch (kind) {
      case "song":
        return <Music className="h-3.5 w-3.5 text-sky-400" />;
      case "scripture":
        return <BookOpen className="h-3.5 w-3.5 text-[#D4AF37]" />;
      case "media":
        return <ImageIcon className="h-3.5 w-3.5 text-purple-400" />;
      default:
        return <Layers className="h-3.5 w-3.5 text-emerald-400" />;
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col bg-neutral-950 text-neutral-100 overflow-hidden">
      {/* === TOP BOOTH HEADER === */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-neutral-800 bg-[#12060A] px-3 gap-2">
        {/* Brand + Active Service Selector */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4AF37]/60 bg-[#4A0E1E]">
              <Sparkles className="h-4 w-4 text-[#D4AF37]" />
            </div>
            <div className="leading-tight">
              <div className="text-xs font-bold tracking-wider text-[#FBF7F0]">
                JEWEL CITY LIVE
              </div>
              <div className="text-[10px] text-[#D4AF37]/80">Gombe Booth Console</div>
            </div>
          </div>

          <div className="h-5 w-px bg-neutral-800" />

          <div className="flex items-center gap-1.5 min-w-0">
            <select
              value={activeScheduleId}
              onChange={(e) => {
                setActiveScheduleId(e.target.value);
                saveActiveScheduleId(e.target.value);
                setSelectedItemIndex(0);
                setPreviewSlideIndex(0);
              }}
              className="max-w-[230px] truncate rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-neutral-100 focus:border-[#D4AF37]/60 focus:outline-none"
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={duplicateCurrentSchedule}
              title="Duplicate current service template"
              className="rounded-lg border border-neutral-800 bg-neutral-900 p-1.5 text-neutral-400 hover:border-[#D4AF37]/40 hover:text-white"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center Quick Jump + Output Mode Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setQuickJumpOpen(true)}
            className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-xs text-neutral-300 hover:border-[#D4AF37]/50 hover:text-white"
          >
            <Search className="h-3.5 w-3.5 text-[#D4AF37]" />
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
                ? "bg-[#D4AF37] text-[#24060F]"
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
            onClick={() => void handleToggleListening()}
            title="Start/Stop Live Sermon Scripture Detection"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
              isListening
                ? "bg-red-600 text-white animate-pulse shadow-sm shadow-red-600/40"
                : "border border-[#D4AF37]/40 bg-neutral-900 text-[#F0D78C] hover:bg-neutral-800"
            }`}
          >
            {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{isListening ? "Listening" : "Listen"}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void tauriOpenDisplay("output", displays.length > 1 ? 1 : 0, displays.length > 1)
            }
            title="Open Fullscreen Main Output Window (F5)"
            className="flex items-center gap-1 rounded-lg border border-[#D4AF37]/40 bg-[#4A0E1E]/60 px-2.5 py-1 text-xs font-medium text-[#FBF7F0] hover:bg-[#4A0E1E]"
          >
            <Monitor className="h-3.5 w-3.5 text-[#D4AF37]" />
            <span className="hidden lg:inline">Main Screen</span>
          </button>
          <button
            type="button"
            onClick={() =>
              void tauriOpenDisplay("stage", displays.length > 2 ? 2 : 0, displays.length > 2)
            }
            title="Open Stage Display Window (F6)"
            className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-neutral-200 hover:border-[#D4AF37]/40"
          >
            <Tv className="h-3.5 w-3.5 text-neutral-300" />
            <span className="hidden lg:inline">Stage</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Booth Settings, Phone Remote, Church Backup & Operator Card"
            className="rounded-lg border border-neutral-800 bg-neutral-900 p-1.5 text-neutral-300 hover:border-[#D4AF37]/50 hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <div
            title={
              isOnline
                ? "Online (Offline-First KJV & SQLite active)"
                : "Offline Mode — Core presentation & Pass A Scripture Detection fully operational"
            }
            className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              isOnline
                ? "bg-emerald-950/80 text-emerald-300 border border-emerald-800/50"
                : "bg-amber-950/90 text-amber-300 border border-amber-700/60"
            }`}
          >
            {!isOnline && <WifiOff className="h-3 w-3" />}
            {isOnline ? "READY" : "OFFLINE"}
          </div>
        </div>
      </header>

      {/* === MAIN 3-COLUMN BOOTH WORKSPACE === */}
      <div className="grid flex-1 grid-cols-12 overflow-hidden">
        {/* LEFT COLUMN: SCHEDULE BUILDER (3 cols) */}
        <aside className="col-span-3 flex flex-col border-r border-neutral-800 bg-neutral-950 overflow-hidden">
          <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#F0D78C]">
                Service Schedule
              </div>
              <div className="text-[10px] text-neutral-500">
                {activeSchedule?.items.length ?? 0} items • auto-saved
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowNewSlideModal(true)}
              className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200 hover:border-[#D4AF37]/50"
            >
              <Plus className="h-3 w-3 text-[#D4AF37]" />
              Slide
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            {activeSchedule?.items.map((item, idx) => {
              const isSelected = idx === selectedItemIndex;
              const isLive = item.id === liveItemId && outputMode === "live";
              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null && dragIndex !== idx) {
                      moveScheduleItem(dragIndex, idx);
                    }
                    setDragIndex(null);
                  }}
                  onClick={() => {
                    setSelectedItemIndex(idx);
                    setPreviewSlideIndex(0);
                  }}
                  onDoubleClick={() => {
                    setSelectedItemIndex(idx);
                    setPreviewSlideIndex(0);
                    const slides = renderScheduleItemSlides(item, songs, media, themes, activeTheme);
                    pushLive(slides, 0, item.title, item.id);
                  }}
                  className={`group flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-2 transition ${
                    isLive
                      ? "border-emerald-500/60 bg-emerald-950/30"
                      : isSelected
                      ? "border-[#D4AF37]/60 bg-[#4A0E1E]/40"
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
                      {isLive && (
                        <span className="rounded bg-emerald-600 px-1 py-0.2 text-[9px] font-bold text-white">
                          LIVE
                        </span>
                      )}
                    </div>
                    {item.subtitle && (
                      <div className="truncate text-[10px] text-neutral-500">{item.subtitle}</div>
                    )}
                  </div>
                  <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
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
        </aside>

        {/* CENTER COLUMN: SLIDE GRID (Top) + LIBRARY DOCK (Bottom) (6 cols) */}
        <main className="col-span-6 flex flex-col overflow-hidden border-r border-neutral-800">
          {/* Slide Grid for Selected Schedule Item */}
          <section className="flex h-[48%] flex-col overflow-hidden bg-neutral-950/80">
            <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-neutral-100">
                  {selectedItem ? selectedItem.title : "Select a Schedule Item"}
                </div>
                <div className="text-[10px] text-neutral-500">
                  Click slide to preview • Double-click or press Enter to project Live
                </div>
              </div>
              {selectedItem && previewSlides.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleGoLivePreview()}
                  className="rounded-lg bg-[#D4AF37] px-3 py-1 text-xs font-bold text-[#24060F] hover:bg-[#e5c14d]"
                >
                  Go Live (Enter)
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {previewSlides.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                  No slides in this item.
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
                            ? "border-[#D4AF37] ring-2 ring-[#D4AF37]/30"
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

          {/* Bottom Library Dock */}
          <section className="h-[52%] overflow-hidden">
            <LibraryDock
              activeTab={dockTab}
              onTabChange={setDockTab}
              kjvReady={kjvReady}
              translation={translation}
              onTranslationChange={handleSwitchTranslation}
              songs={songs}
              media={media}
              themes={themes}
              activeThemeId={activeThemeId}
              congregationAlert={congregationAlert}
              stageNote={stageNote}
              stageTimer={stageTimer}
              auditLog={auditLog}
              pipelineSettings={pipelineSettings}
              onUpdatePipelineSettings={handleUpdatePipelineSettings}
              isListening={isListening}
              pipelineStatusMsg={pipelineStatusMsg}
              activeEngineLabel={activeEngineLabel}
              telemetry={telemetry}
              transcripts={transcripts}
              onToggleListening={() => void handleToggleListening()}
              onSimulateTranscript={handleSimulateTranscript}
              onGoLiveScripture={handleGoLiveScripture}
              onAddScriptureToSchedule={(ref) =>
                appendItemToSchedule({
                  id: `item-${crypto.randomUUID()}`,
                  kind: "scripture",
                  title: `${formatReferenceLabel(ref.book, ref.chapter, ref.verseStart, ref.verseEnd)} (${ref.translation})`,
                  scriptureRef: ref,
                })
              }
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
              onSaveSong={(song) => {
                const exists = songs.some((s) => s.id === song.id);
                const next = exists
                  ? songs.map((s) => (s.id === song.id ? song : s))
                  : [song, ...songs];
                setSongs(next);
                void saveCollectionItem("songs", song, next);
              }}
              onDeleteSong={(id) => {
                const next = songs.filter((s) => s.id !== id);
                setSongs(next);
                void deleteCollectionItem("songs", id, next);
              }}
              onAddMedia={(asset) => {
                const next = [asset, ...media];
                setMedia(next);
                void saveCollectionItem("media_assets", asset, next);
              }}
              onDeleteMedia={(id) => {
                const next = media.filter((m) => m.id !== id);
                setMedia(next);
                void deleteCollectionItem("media_assets", id, next);
              }}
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
              activeServiceType={activeSchedule?.serviceType ?? "Sunday 8:30 AM"}
              lyricFollowMode={lyricFollowMode}
              onLyricFollowModeChange={setLyricFollowMode}
              voiceCommandsEnabled={voiceCommandsEnabled}
              onVoiceCommandsEnabledChange={setVoiceCommandsEnabled}
              voiceRequireWake={voiceRequireWake}
              onVoiceRequireWakeChange={setVoiceRequireWake}
              voiceCommandLog={voiceCommandLog}
              sessionTranscriptText={sessionTranscriptLines.join("\n")}
              sessionProjectedRefs={sessionProjectedRefs}
              sermonArchives={sermonArchives}
              onSaveArchive={(archive) => {
                const exists = sermonArchives.some((a) => a.id === archive.id);
                const next = exists
                  ? sermonArchives.map((a) => (a.id === archive.id ? archive : a))
                  : [archive, ...sermonArchives];
                setSermonArchives(next);
                void saveCollectionItem("sermon_archives", archive, next);
              }}
              onDeleteArchive={(id) => {
                const next = sermonArchives.filter((a) => a.id !== id);
                setSermonArchives(next);
                void deleteCollectionItem("sermon_archives", id, next);
              }}
              onAddItemsToSchedule={(newItems) => {
                if (!activeSchedule || newItems.length === 0) return;
                const updated: Schedule = {
                  ...activeSchedule,
                  items: [...activeSchedule.items, ...newItems],
                  updatedAt: new Date().toISOString(),
                };
                persistSchedule(updated);
                setSelectedItemIndex(activeSchedule.items.length);
                setPreviewSlideIndex(0);
              }}
            />
          </section>
        </main>

        {/* RIGHT COLUMN: LIVE MONITOR, PREVIEW MONITOR & DETECTION TOAST (3 cols) */}
        <aside className="col-span-3 flex flex-col gap-3 bg-[#0C0A0C] p-3 overflow-y-auto">
          {/* LIVE OUTPUT MONITOR */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                <span
                  className={`h-2 w-2 rounded-full ${
                    outputMode === "live" ? "bg-emerald-400 animate-pulse" : "bg-neutral-600"
                  }`}
                />
                Live Output ({outputMode.toUpperCase()})
              </span>
              <span className="text-[10px] text-neutral-400">
                {liveSlides.length > 0 ? `${liveSlideIndex + 1} / ${liveSlides.length}` : "Standby"}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border-2 border-emerald-500/50 shadow-lg">
              <SlideCanvas
                slide={liveSlide}
                mode={outputMode}
                alert={congregationAlert}
                scale="monitor"
              />
            </div>

            {/* Slide / Verse Stepping Bar */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => stepLive(-1)}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {liveSlide?.kind === "scripture" && liveSlideIndex === 0 ? "Prev Verse" : "Prev"}
              </button>
              <button
                type="button"
                onClick={() => stepLive(1)}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#D4AF37] py-1.5 text-xs font-bold text-[#24060F] hover:bg-[#e5c14d]"
              >
                {liveSlide?.kind === "scripture" && liveSlideIndex >= liveSlides.length - 1
                  ? "Next Verse"
                  : "Next"}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* One-Keystroke Live Translation Bar (T key) */}
            {kjvReady && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 mr-1">
                  Bible (T):
                </span>
                {bibleStore.listInstalledTranslations().map((t) => (
                  <button
                    key={t.code}
                    type="button"
                    onClick={() => handleSwitchTranslation(t.code)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                      translation === t.code
                        ? "bg-[#D4AF37] text-[#24060F]"
                        : "bg-neutral-900 text-neutral-400 border border-neutral-800 hover:text-white"
                    }`}
                  >
                    {t.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* PREVIEW MONITOR */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                Preview
              </span>
              <span className="truncate max-w-[140px] text-[10px] text-neutral-400">
                {previewSlide?.label ?? "None"}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border border-neutral-800">
              <SlideCanvas slide={previewSlide} mode="live" scale="monitor" />
            </div>
          </div>

          {/* LYRIC FOLLOWING SUGGESTION TOAST (Module 3) */}
          {lyricSuggestion && (
            <div className="rounded-xl border border-sky-500/60 bg-sky-950/50 p-2.5 shadow-lg space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="flex items-center gap-1 font-bold uppercase tracking-wider text-sky-300">
                  <Music className="h-3 w-3" />
                  Lyric Follow
                </span>
                <span className="font-mono text-sky-200">
                  {Math.round(lyricSuggestion.confidence * 100)}%
                </span>
              </div>
              <div className="text-xs font-semibold text-white">
                Turn to Slide {lyricSuggestion.targetSlideIndex + 1}: {lyricSuggestion.targetSlideLabel}
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLiveSlideIndex(lyricSuggestion.targetSlideIndex);
                    setLyricSuggestion(null);
                  }}
                  className="flex-1 rounded bg-sky-500 py-1 text-[11px] font-bold text-slate-950"
                >
                  Advance Slide
                </button>
                <button
                  type="button"
                  onClick={() => setLyricSuggestion(null)}
                  className="rounded bg-neutral-900 px-2.5 py-1 text-[11px] text-neutral-300"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* FIRST-CLASS ALWAYS-VISIBLE LIVE TRANSCRIPTION & DETECTIONS CONSOLE (PRD v1.2) */}
          <div className="rounded-xl border border-neutral-800 bg-neutral-950/90 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-1.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#F0D78C]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isListening
                        ? telemetry.speechActive
                          ? "bg-emerald-400 animate-pulse"
                          : "bg-red-500 animate-pulse"
                        : "bg-neutral-600"
                    }`}
                  />
                  <span>Live Transcription</span>
                </div>
                <div className="truncate text-[10px] text-neutral-400">
                  {pipelineSettings.sttMode === "offline_whisper"
                    ? `Whisper (${pipelineSettings.whisperModel}) • Offline-Ready`
                    : isOnline
                    ? `${activeEngineLabel !== "Idle" ? activeEngineLabel : pipelineSettings.sttMode === "online_deepgram" ? "Deepgram Nova-3" : "Gemini Audio"} • Online`
                    : "Offline Failover • Offline-Ready"}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleToggleListening()}
                className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                  isListening
                    ? "bg-red-600 text-white hover:bg-red-500"
                    : "bg-[#D4AF37] text-[#24060F] hover:bg-[#e5c14d]"
                }`}
              >
                {isListening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                {isListening ? "Stop" : "Listen"}
              </button>
            </div>

            {/* Incoming Detection with One-Key Approve (Y) / Dismiss (N) */}
            {pendingDetection && (
              <div className="rounded-lg border-2 border-[#D4AF37] bg-[#4A0E1E]/85 p-2.5 shadow-xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    <Sparkles className="h-3 w-3" />
                    {pendingDetection.event.pass === "pass_b_gemini"
                      ? "Uncited (Pass B)"
                      : "Detected (Pass A)"}
                  </span>
                  <span className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-mono text-[#F0D78C]">
                    {Math.round(pendingDetection.event.confidence * 100)}% • {pendingDetection.latencyMs}ms
                  </span>
                </div>
                <div className="text-xs font-bold text-[#FBF7F0]">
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
                    className="flex flex-1 items-center justify-center gap-1 rounded-md bg-[#D4AF37] py-1 text-[11px] font-bold text-[#24060F]"
                  >
                    <Check className="h-3 w-3" />
                    Approve (Y)
                  </button>
                  <button
                    type="button"
                    onClick={() => resolvePendingDetection("dismissed")}
                    className="flex items-center justify-center gap-1 rounded-md bg-neutral-900/90 px-2.5 py-1 text-[11px] text-neutral-300 hover:bg-neutral-800"
                  >
                    <X className="h-3 w-3" />
                    Dismiss (N)
                  </button>
                </div>
              </div>
            )}

            {/* Always-Visible Scrolling Live Transcript Feed */}
            <div className="max-h-24 overflow-y-auto rounded-lg border border-neutral-800/80 bg-black/60 px-2 py-1.5 text-[11px] space-y-1">
              {transcripts.length === 0 ? (
                <div className="flex items-center justify-between text-[10px] text-neutral-500">
                  <span>
                    {isListening
                      ? "Listening for sermon speech..."
                      : "Click Listen or use AI Pipeline tab to test."}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDockTab("pipeline")}
                    className="text-[#D4AF37] hover:underline ml-2 shrink-0"
                  >
                    Configure
                  </button>
                </div>
              ) : (
                transcripts.slice(0, 5).map((seg, i) => (
                  <div
                    key={seg.id}
                    className={`leading-snug ${
                      i === 0
                        ? seg.isFinal
                          ? "text-[#FBF7F0] font-medium"
                          : "text-[#F0D78C] italic"
                        : "text-neutral-400"
                    }`}
                  >
                    {seg.text}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* BOOTH KEYBOARD CHEAT CARD */}
          <div className="mt-auto rounded-xl border border-neutral-800/80 bg-neutral-900/40 p-2.5 text-[10px] text-neutral-400 space-y-1">
            <div className="font-semibold uppercase tracking-wider text-neutral-300">
              Booth Shortcuts
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
              <span><kbd className="text-neutral-200">← / → / Space</kbd> Slide/Verse</span>
              <span><kbd className="text-neutral-200">Enter</kbd> Preview → Live</span>
              <span><kbd className="text-neutral-200">T / Shift+T</kbd> Switch Bible</span>
              <span><kbd className="text-neutral-200">Ctrl+K</kbd> Instant Jump</span>
              <span><kbd className="text-neutral-200">F1 / B</kbd> Black Screen</span>
              <span><kbd className="text-neutral-200">F2 / C</kbd> Clear Text</span>
              <span><kbd className="text-neutral-200">F3 / L</kbd> Church Logo</span>
              <span><kbd className="text-neutral-200">F5 / F6</kbd> Main / Stage</span>
            </div>
          </div>
        </aside>
      </div>

      {/* SETTINGS, PHONE REMOTE, BACKUP & SUNDAY CHECKLIST MODAL */}
      <SettingsAndShipModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        songs={songs}
        schedules={schedules}
        themes={themes}
        sermonArchives={sermonArchives}
        auditLog={auditLog}
        onRemotePinChange={setRemotePin}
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

      {/* NEW CUSTOM SLIDE MODAL */}
      {showNewSlideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShowNewSlideModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[#D4AF37]/40 bg-neutral-900 p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F0D78C]">Add Custom Slide / Announcement</h3>
              <button
                type="button"
                onClick={() => setShowNewSlideModal(false)}
                className="text-neutral-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              value={newSlideHeading}
              onChange={(e) => setNewSlideHeading(e.target.value)}
              placeholder="Heading (e.g. SERMON POINT 1 or ANNOUNCEMENT)"
              className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-xs text-white"
            />
            <textarea
              rows={4}
              value={newSlideBody}
              onChange={(e) => setNewSlideBody(e.target.value)}
              placeholder="Slide body text..."
              className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-3 text-xs text-white"
            />
            <input
              value={newSlideFooter}
              onChange={(e) => setNewSlideFooter(e.target.value)}
              placeholder="Footer (optional)"
              className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewSlideModal(false)}
                className="rounded-lg bg-neutral-800 px-3 py-1.5 text-xs text-neutral-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddCustomSlide}
                className="rounded-lg bg-[#D4AF37] px-4 py-1.5 text-xs font-bold text-[#24060F]"
              >
                Add to Schedule
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
