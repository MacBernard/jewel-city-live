import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Keyboard,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  X,
} from "lucide-react";
import {
  AuditLogEntry,
  RemoteServerInfo,
  Schedule,
  SermonArchive,
  Song,
  ThemeConfig,
} from "../types/domain";
import {
  buildChurchBackup,
  ChurchBackupBundle,
  loadRemotePin,
  parseChurchBackup,
  saveRemotePin,
} from "../lib/backupAndRemote";
import {
  DEFAULT_SHORTCUTS,
  eventToShortcutCombo,
  SHORTCUT_META,
  ShortcutActionId,
  ShortcutMap,
} from "../lib/shortcuts";
import {
  defaultBackupFileForLibrary,
  DEFAULT_LIBRARY_PATH,
  DriveCheckResult,
  formatBytes,
  LibraryInfo,
  validateLibraryMoveDestination,
} from "../lib/librarySettings";
import {
  isTauriRuntime,
  tauriBackupDatabase,
  tauriGetRemoteInfo,
  tauriLibraryCheckDrive,
  tauriLibraryGetInfo,
  tauriLibraryMove,
  tauriLibraryPickFolder,
  tauriLibrarySelectFolder,
  tauriSetAppApiKeys,
  tauriWhisperDownloadModel,
  tauriWhisperListModels,
  WhisperModelStatus,
} from "../lib/tauriBridge";
import { PipelineSettings, WhisperModelId } from "../lib/pipeline/pipelineSettings";
import {
  ApiKeyValidationResult,
  isPassBArmed,
} from "../lib/pipeline/apiKeyValidator";
import { UiThemePreference } from "../lib/uiTheme";
import {
  listAvailableApiBibles,
  loadApiBibleKey,
  matchApiBiblesToCatalog,
  saveApiBibleKey,
} from "../lib/apiBibleClient";
import { bibleStore } from "../lib/bibleStore";
import { JewelDiamondLogo } from "./JewelDiamondLogo";

interface SettingsAndShipModalProps {
  open: boolean;
  onClose: () => void;
  songs: Song[];
  schedules: Schedule[];
  themes: ThemeConfig[];
  sermonArchives: SermonArchive[];
  auditLog: AuditLogEntry[];
  shortcutMap: ShortcutMap;
  onUpdateShortcutMap: (next: ShortcutMap) => void;
  pipelineSettings: PipelineSettings;
  onUpdatePipelineSettings: (next: PipelineSettings) => void;
  geminiValidation: ApiKeyValidationResult;
  deepgramValidation: ApiKeyValidationResult;
  onSaveAndValidateGeminiKey: (key: string) => Promise<ApiKeyValidationResult>;
  onSaveAndValidateDeepgramKey: (key: string) => Promise<ApiKeyValidationResult>;
  onRevalidateKeys: () => void;
  uiThemePref: UiThemePreference;
  onChangeUiThemePref: (pref: UiThemePreference) => void;
  onRestoreBackup: (bundle: ChurchBackupBundle) => void;
  onRemotePinChange: (pin: string) => void;
  onOpenEasyWorshipImport: () => void;
  onLibraryMoved?: () => void;
  /** B29: Agentic Studio lives under Settings now. */
  agenticSection?: React.ReactNode;
}

const CHECKLIST_STORAGE = "jcl_v1_sunday_checklist";

const ACCEPTANCE_ITEMS = [
  { id: "mixer", label: "Direct mixing-desk audio feed verified (green SPEECH GOOD meter, never room mic)" },
  { id: "offline_bibles", label: "Offline KJV + ASV + BBE translations tested with router unplugged" },
  { id: "displays", label: "Main Screen (F5) and Stage Display (F6) verified on booth multi-monitor setup" },
  { id: "pipeline", label: "Quoted verse appears on screen within 3 seconds (Pass A + Confirm Toast)" },
  { id: "power_recovery", label: "Power-flicker test: restart app and confirm active schedule auto-restores" },
  { id: "volunteer", label: "New booth volunteer ran one full rehearsal using the printed Operator Card" },
];

export const SettingsAndShipModal: React.FC<SettingsAndShipModalProps> = ({
  agenticSection,
  open,
  onClose,
  songs,
  schedules,
  themes,
  sermonArchives,
  auditLog,
  shortcutMap,
  onUpdateShortcutMap,
  pipelineSettings,
  onUpdatePipelineSettings,
  geminiValidation,
  deepgramValidation,
  onSaveAndValidateGeminiKey,
  onSaveAndValidateDeepgramKey,
  onRevalidateKeys,
  uiThemePref,
  onChangeUiThemePref,
  onRestoreBackup,
  onRemotePinChange,
  onOpenEasyWorshipImport,
  onLibraryMoved,
}) => {
  const [remoteInfo, setRemoteInfo] = useState<RemoteServerInfo | null>(null);
  const [whisperModels, setWhisperModels] = useState<WhisperModelStatus[]>([]);
  const [downloadingModelId, setDownloadingModelId] = useState<string | null>(null);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState(pipelineSettings.geminiApiKey);
  const [deepgramKeyDraft, setDeepgramKeyDraft] = useState(pipelineSettings.deepgramApiKey);
  const [geminiSavedFlash, setGeminiSavedFlash] = useState(false);
  const [deepgramSavedFlash, setDeepgramSavedFlash] = useState(false);
  const [apiBibleKeyInput, setApiBibleKeyInput] = useState(() => loadApiBibleKey());
  const [apiBibleTesting, setApiBibleTesting] = useState(false);
  const [pin, setPin] = useState(() => loadRemotePin());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [capturingAction, setCapturingAction] = useState<ShortcutActionId | null>(null);
  const [libraryInfo, setLibraryInfo] = useState<LibraryInfo | null>(null);
  const [targetLibraryPath, setTargetLibraryPath] = useState(DEFAULT_LIBRARY_PATH);
  const [destDriveCheck, setDestDriveCheck] = useState<DriveCheckResult | null>(null);
  const [confirmRemovableMove, setConfirmRemovableMove] = useState(false);
  const [movingLibrary, setMovingLibrary] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [dbBackupPath, setDbBackupPath] = useState(() =>
    defaultBackupFileForLibrary(DEFAULT_LIBRARY_PATH)
  );
  const [checks, setChecks] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(CHECKLIST_STORAGE) || "{}") as Record<string, boolean>;
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (!open) return;
    setGeminiKeyDraft(pipelineSettings.geminiApiKey);
    setDeepgramKeyDraft(pipelineSettings.deepgramApiKey);
    setApiBibleKeyInput(loadApiBibleKey());
    onRevalidateKeys();
    void (async () => {
      const [info, lib, models] = await Promise.all([
        tauriGetRemoteInfo(),
        tauriLibraryGetInfo(),
        tauriWhisperListModels(),
      ]);
      setRemoteInfo(info);
      setLibraryInfo(lib);
      setWhisperModels(models);
      setTargetLibraryPath(lib.libraryPath);
      setDestDriveCheck(lib.drive);
      setConfirmRemovableMove(false);
      setMoveError(null);
      setDbBackupPath(defaultBackupFileForLibrary(lib.libraryPath));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Live removable/network drive check whenever destination library path changes
  useEffect(() => {
    if (!open) return;
    const trimmed = targetLibraryPath.trim();
    if (!trimmed) {
      setDestDriveCheck(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const check = await tauriLibraryCheckDrive(trimmed);
          setDestDriveCheck(check);
          if (!check.isRemovable) {
            setConfirmRemovableMove(false);
          }
        } catch {
          setDestDriveCheck(null);
        }
      })();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, targetLibraryPath]);

  useEffect(() => {
    if (!capturingAction) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturingAction(null);
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (!combo) return;
      onUpdateShortcutMap({ ...shortcutMap, [capturingAction]: combo });
      setStatusMsg(`Updated shortcut to "${combo}".`);
      setCapturingAction(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturingAction, shortcutMap, onUpdateShortcutMap]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const browserRemoteUrl = `${window.location.origin}${window.location.pathname}?view=remote`;
  const printableCardUrl = `${window.location.origin}${window.location.pathname}?view=card`;

  const toggleCheck = (id: string) => {
    const next = { ...checks, [id]: !checks[id] };
    setChecks(next);
    try {
      localStorage.setItem(CHECKLIST_STORAGE, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleSavePin = () => {
    saveRemotePin(pin);
    onRemotePinChange(pin.trim());
    setStatusMsg(pin.trim() ? "Booth Remote PIN saved." : "Booth Remote PIN cleared (open on hall Wi-Fi).");
  };

  const handleExportJsonBackup = () => {
    const bundle = buildChurchBackup({
      songs,
      schedules,
      themes,
      sermonArchives,
      auditLog,
    });
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jewel-city-presenter-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Full church backup (.json) downloaded.");
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = parseChurchBackup(text);
      onRestoreBackup(bundle);
      setStatusMsg(
        `Restored ${bundle.songs.length} songs, ${bundle.schedules.length} schedules, ${bundle.themes.length} themes, and ${bundle.sermonArchives.length} sermon archives.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to restore backup file.");
    }
    e.target.value = "";
  };

  const handleNativeSqliteBackup = async () => {
    try {
      const savedPath = await tauriBackupDatabase(dbBackupPath);
      setStatusMsg(`SQLite database backed up to: ${savedPath}`);
      const refreshed = await tauriLibraryGetInfo();
      setLibraryInfo(refreshed);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "SQLite backup failed.");
    }
  };

  const handleBrowseLibraryFolder = async () => {
    try {
      const picked = await tauriLibraryPickFolder(targetLibraryPath || libraryInfo?.libraryPath);
      if (picked) {
        setTargetLibraryPath(picked);
        setMoveError(null);
        setConfirmRemovableMove(false);
      }
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "Unable to open folder dialog.");
    }
  };

  const moveValidationError = libraryInfo
    ? validateLibraryMoveDestination(libraryInfo.libraryPath, targetLibraryPath)
    : null;

  const isSameAsActive =
    libraryInfo !== null &&
    targetLibraryPath.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase() ===
      libraryInfo.libraryPath.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

  const handleMoveLibrary = async () => {
    if (!libraryInfo) return;
    const validationErr = validateLibraryMoveDestination(libraryInfo.libraryPath, targetLibraryPath);
    if (validationErr) {
      setMoveError(validationErr);
      return;
    }
    if (destDriveCheck?.isRemovable && !confirmRemovableMove) {
      setMoveError(
        "Destination is on a removable drive. Tick the confirmation checkbox to acknowledge the risk before moving."
      );
      return;
    }
    setMovingLibrary(true);
    setMoveError(null);
    try {
      const result = await tauriLibraryMove(targetLibraryPath.trim(), confirmRemovableMove);
      setLibraryInfo(result.info);
      setTargetLibraryPath(result.newPath);
      setDestDriveCheck(result.drive);
      setConfirmRemovableMove(false);
      setDbBackupPath(defaultBackupFileForLibrary(result.newPath));
      const detailParts = [
        `Data library safely moved to ${result.newPath}`,
        `${result.filesCopied} file(s) (${formatBytes(result.bytesCopied)}) verified`,
      ];
      if (result.rewrittenRecords > 0) {
        detailParts.push(`${result.rewrittenRecords} media/theme link(s) updated`);
      }
      if (result.cleanupNote) {
        detailParts.push(result.cleanupNote);
      }
      setStatusMsg(detailParts.join(" • "));
      onLibraryMoved?.();
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "Failed to move data library.");
    } finally {
      setMovingLibrary(false);
    }
  };

  const handleConnectExistingLibrary = async () => {
    if (!libraryInfo) return;
    const trimmed = targetLibraryPath.trim();
    if (!trimmed) {
      setMoveError("Enter or browse to an existing library folder.");
      return;
    }
    if (destDriveCheck?.isRemovable && !confirmRemovableMove) {
      setMoveError(
        "Destination is on a removable drive. Tick the confirmation checkbox to acknowledge the risk before connecting."
      );
      return;
    }
    setMovingLibrary(true);
    setMoveError(null);
    try {
      const updated = await tauriLibrarySelectFolder(trimmed, confirmRemovableMove);
      setLibraryInfo(updated);
      setTargetLibraryPath(updated.libraryPath);
      setDestDriveCheck(updated.drive);
      setConfirmRemovableMove(false);
      setDbBackupPath(defaultBackupFileForLibrary(updated.libraryPath));
      setStatusMsg(
        `Connected Data Library folder: ${updated.libraryPath} (${updated.mediaFileCount} media • ${updated.backupFileCount} backups).`
      );
      onLibraryMoved?.();
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "Failed to connect library folder.");
    } finally {
      setMovingLibrary(false);
    }
  };

  const checkedCount = ACCEPTANCE_ITEMS.filter((i) => checks[i.id]).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-blue-500/40 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <JewelDiamondLogo className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold tracking-wider text-blue-300 uppercase">
                Booth Settings, About &amp; Church Backup
              </h2>
              <p className="truncate text-[11px] text-neutral-400">
                Jewel City Presenter v0.1.0 • Offline-First Tauri 2 Build • Jewel City Church
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {statusMsg && (
            <div className="rounded-lg border border-blue-500/50 bg-blue-950/40 px-3 py-2 text-neutral-100">
              {statusMsg}
            </div>
          )}

          {/* About Jewel City Presenter (Official Diamond Logo & Build Info) */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/75 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <JewelDiamondLogo className="h-12 w-12 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-neutral-100">
                  Jewel City Presenter <span className="font-mono text-xs font-normal text-neutral-400">v0.1.0</span>
                </div>
                <div className="text-[11px] text-neutral-400">
                  Offline-first worship presentation &amp; AI scripture detection console for Jewel City Church.
                </div>
              </div>
            </div>
            <div className="text-right text-[10px] text-neutral-400 font-mono shrink-0">
              <div>Tauri 2 • SQLite • whisper.cpp</div>
              <div>Pass A + Pass B2 Local Hybrid</div>
            </div>
          </section>

          {/* 0a. Console Appearance Mode (Dark / Light / System) */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/75 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-bold text-neutral-100">Console Appearance</div>
              <div className="text-[11px] text-neutral-400">
                Follows your OS preference on first launch and saves per operator. Projected slides keep their church output themes.
              </div>
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 p-1">
              {(
                [
                  { id: "system", label: "OS Default", icon: Monitor },
                  { id: "dark", label: "Dark", icon: Moon },
                  { id: "light", label: "Light", icon: Sun },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = uiThemePref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeUiThemePref(opt.id)}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? "bg-blue-600 text-white"
                        : "text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 0. Data Library Location Setting & Safe Move */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/80 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-bold text-blue-300">
                <HardDrive className="h-4 w-4" />
                Data Library Location (Songs, Media, SQLite DB &amp; Backups)
              </span>
              {libraryInfo && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    libraryInfo.drive.isRemovable
                      ? "bg-amber-950/90 text-amber-300 border border-amber-500/60"
                      : libraryInfo.drive.isNetwork
                      ? "bg-amber-950/90 text-amber-300 border border-amber-500/60"
                      : "bg-emerald-950/80 text-emerald-300 border border-emerald-600/40"
                  }`}
                >
                  {libraryInfo.drive.isRemovable ? (
                    <>
                      <AlertTriangle className="h-3 w-3" />
                      Removable Drive ({libraryInfo.drive.driveRoot || libraryInfo.drive.driveType})
                    </>
                  ) : libraryInfo.drive.isNetwork ? (
                    <>
                      <AlertTriangle className="h-3 w-3" />
                      Network Drive
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      Internal Drive ({libraryInfo.drive.driveRoot || "Local"})
                    </>
                  )}
                </span>
              )}
            </div>

            {libraryInfo && (
              <>
                <div className="rounded-lg border border-neutral-800 bg-neutral-900/70 p-2.5 space-y-1.5 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-neutral-400">Active Library Folder:</span>
                    <span className="font-mono text-neutral-100 break-all">
                      {libraryInfo.libraryPath}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1 border-t border-neutral-800/80 text-[10px] text-neutral-400">
                    <div>
                      SQLite DB (Songs/Schedules):{" "}
                      <span className="font-mono text-neutral-200">
                        jewel_city_presenter.db ({formatBytes(libraryInfo.dbBytes)})
                      </span>
                    </div>
                    <div>
                      Stored Files:{" "}
                      <span className="text-neutral-200">
                        {libraryInfo.mediaFileCount} media • {libraryInfo.backupFileCount} backups •{" "}
                        {formatBytes(libraryInfo.totalBytes)} total
                      </span>
                    </div>
                    <div className="sm:col-span-2">
                      AppData (Config Only):{" "}
                      <span className="font-mono text-neutral-300 break-all">
                        {libraryInfo.configPath}
                      </span>
                    </div>
                  </div>
                </div>

                {libraryInfo.drive.warning && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/60 bg-amber-950/50 px-3 py-2 text-[11px] text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>{libraryInfo.drive.warning}</span>
                  </div>
                )}

                <div className="space-y-2 border-t border-neutral-800/80 pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-neutral-200">
                      Move Data Library to Another Folder
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTargetLibraryPath(libraryInfo.defaultLibraryPath);
                        setMoveError(null);
                      }}
                      className="text-[10px] text-blue-300 underline-offset-2 hover:underline"
                    >
                      Use Default ({libraryInfo.defaultLibraryPath})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={targetLibraryPath}
                      onChange={(e) => {
                        setTargetLibraryPath(e.target.value);
                        setMoveError(null);
                      }}
                      placeholder={DEFAULT_LIBRARY_PATH}
                      className="min-w-[240px] flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-mono text-[11px] text-neutral-100 focus:border-blue-500 focus:outline-none"
                    />
                    {isTauriRuntime() && (
                      <button
                        type="button"
                        onClick={() => void handleBrowseLibraryFolder()}
                        disabled={movingLibrary}
                        className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-[11px] font-semibold text-neutral-100 hover:bg-neutral-700 disabled:opacity-50"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-blue-400" />
                        Browse...
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleMoveLibrary()}
                      disabled={
                        movingLibrary ||
                        isSameAsActive ||
                        Boolean(moveValidationError) ||
                        (Boolean(destDriveCheck?.isRemovable) && !confirmRemovableMove)
                      }
                      className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      {movingLibrary ? "Working..." : "Move Library Safely"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConnectExistingLibrary()}
                      disabled={
                        movingLibrary ||
                        isSameAsActive ||
                        !targetLibraryPath.trim() ||
                        (Boolean(destDriveCheck?.isRemovable) && !confirmRemovableMove)
                      }
                      title="Switch directly to a pre-copied church library folder without overwriting it"
                      className="flex items-center gap-1 rounded-lg border border-blue-500/50 bg-blue-950/50 px-3 py-1.5 text-[11px] font-semibold text-neutral-100 hover:bg-blue-600/30 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Use Existing Folder
                    </button>
                  </div>

                  {!isSameAsActive && moveValidationError && (
                    <div className="text-[11px] text-rose-300">{moveValidationError}</div>
                  )}

                  {!isSameAsActive && destDriveCheck?.warning && (
                    <div className="rounded-lg border border-amber-500/60 bg-amber-950/60 p-2.5 space-y-2 text-[11px] text-amber-200">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <span>{destDriveCheck.warning}</span>
                      </div>
                      {destDriveCheck.isRemovable && (
                        <label className="flex items-center gap-2 cursor-pointer font-semibold text-amber-100">
                          <input
                            type="checkbox"
                            checked={confirmRemovableMove}
                            onChange={(e) => setConfirmRemovableMove(e.target.checked)}
                            className="accent-amber-400"
                          />
                          I understand this folder is on a removable drive and still want to move the library here.
                        </label>
                      )}
                    </div>
                  )}

                  {moveError && (
                    <div className="rounded-lg border border-rose-600/60 bg-rose-950/50 px-3 py-2 text-[11px] text-rose-200">
                      {moveError}
                    </div>
                  )}

                  <p className="text-[10px] text-neutral-500">
                    Safe relocation runs a verified SQLite Online Backup + integrity check, copies{" "}
                    <code className="text-neutral-300">media\</code>,{" "}
                    <code className="text-neutral-300">backups\</code>, and{" "}
                    <code className="text-neutral-300">models\</code>, updates stored media links and{" "}
                    <code className="text-neutral-300">AppData\config.json</code>, and cleans up the old copy only after verification succeeds.
                  </p>
                </div>
              </>
            )}
          </section>

          {/* 1. AI Scripture Pipeline, Gemini API Key & Offline Whisper Models (PRD v1.6 + Bug 9) */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/75 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-bold text-neutral-100">
                <Sparkles className="h-4 w-4 text-blue-400" />
                AI Scripture Pipeline, API Keys &amp; Offline Whisper Models
              </span>
              {(() => {
                const armed = isPassBArmed(
                  pipelineSettings.passBEnabled,
                  pipelineSettings.geminiApiKey,
                  geminiValidation
                );
                const badgeCls = !pipelineSettings.passBEnabled
                  ? "bg-neutral-800 text-neutral-400"
                  : armed
                  ? "bg-emerald-950/80 text-emerald-300 border border-emerald-600/40"
                  : geminiValidation.status === "invalid"
                  ? "bg-red-950/80 text-red-300 border border-red-600/50"
                  : "bg-amber-950/80 text-amber-300 border border-amber-600/50";
                const label = !pipelineSettings.passBEnabled
                  ? "Pass B: Off"
                  : armed
                  ? "Pass B: Armed (Validated)"
                  : !pipelineSettings.geminiApiKey.trim()
                  ? "Pass B: Silent (no key)"
                  : geminiValidation.status === "validating"
                  ? "Pass B: Validating key..."
                  : geminiValidation.status === "invalid"
                  ? "Pass B: Key Invalid"
                  : geminiValidation.status === "offline"
                  ? "Pass B: Unverified (Offline)"
                  : "Pass B: Unverified";
                return (
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                    {label}
                  </span>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Gemini API Key with explicit Save + live validation badge */}
              <div className="flex flex-col gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900/50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 font-semibold text-neutral-200">
                    <KeyRound className="h-3 w-3 text-blue-400" />
                    Gemini API Key
                  </span>
                  <div className="flex items-center gap-1">
                    {geminiSavedFlash && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-400">
                        <Check className="h-3 w-3" /> Saved
                      </span>
                    )}
                    {geminiValidation.status === "validating" && (
                      <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[9px] font-semibold text-blue-300">
                        Validating...
                      </span>
                    )}
                    {geminiValidation.status === "valid" && (
                      <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300 border border-emerald-600/50">
                        Valid
                      </span>
                    )}
                    {geminiValidation.status === "invalid" && (
                      <span className="rounded bg-red-950 px-1.5 py-0.5 text-[9px] font-bold text-red-300 border border-red-600/50">
                        Invalid
                      </span>
                    )}
                    {geminiValidation.status === "offline" && (
                      <span className="rounded bg-amber-950 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 border border-amber-600/50">
                        No network
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    value={geminiKeyDraft}
                    onChange={(e) => setGeminiKeyDraft(e.target.value)}
                    onBlur={() => {
                      if (geminiKeyDraft.trim() !== pipelineSettings.geminiApiKey.trim()) {
                        void onSaveAndValidateGeminiKey(geminiKeyDraft).then(() => {
                          setGeminiSavedFlash(true);
                          window.setTimeout(() => setGeminiSavedFlash(false), 2500);
                        });
                      }
                    }}
                    placeholder="AIza... (aistudio.google.com)"
                    className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 font-mono text-xs text-neutral-100 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={geminiValidation.status === "validating"}
                    onClick={() => {
                      void onSaveAndValidateGeminiKey(geminiKeyDraft).then((res) => {
                        setGeminiSavedFlash(true);
                        window.setTimeout(() => setGeminiSavedFlash(false), 2500);
                        setStatusMsg(`Gemini API key saved — ${res.message}`);
                      });
                    }}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    <Save className="h-3 w-3" />
                    Save
                  </button>
                </div>
                {geminiValidation.status === "invalid" && (
                  <div className="text-[10px] text-red-400 break-words">
                    Rejected: {geminiValidation.message}
                  </div>
                )}
                {geminiValidation.status === "offline" && (
                  <div className="text-[10px] text-amber-400">
                    {geminiValidation.message}
                  </div>
                )}
                <span className="text-[10px] text-neutral-500">
                  Stored only in local AppData config.json (never in code). Powers Pass B online reasoning &amp; Gemini Audio.
                </span>
              </div>

              {/* Deepgram API Key with explicit Save + live validation badge */}
              <div className="flex flex-col gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900/50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 font-semibold text-neutral-200">
                    <KeyRound className="h-3 w-3 text-neutral-400" />
                    Deepgram API Key
                  </span>
                  <div className="flex items-center gap-1">
                    {deepgramSavedFlash && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-400">
                        <Check className="h-3 w-3" /> Saved
                      </span>
                    )}
                    {deepgramValidation.status === "validating" && (
                      <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[9px] font-semibold text-blue-300">
                        Validating...
                      </span>
                    )}
                    {deepgramValidation.status === "valid" && (
                      <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300 border border-emerald-600/50">
                        Valid
                      </span>
                    )}
                    {deepgramValidation.status === "invalid" && (
                      <span className="rounded bg-red-950 px-1.5 py-0.5 text-[9px] font-bold text-red-300 border border-red-600/50">
                        Invalid
                      </span>
                    )}
                    {deepgramValidation.status === "offline" && (
                      <span className="rounded bg-amber-950 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 border border-amber-600/50">
                        No network
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    value={deepgramKeyDraft}
                    onChange={(e) => setDeepgramKeyDraft(e.target.value)}
                    onBlur={() => {
                      if (deepgramKeyDraft.trim() !== pipelineSettings.deepgramApiKey.trim()) {
                        void onSaveAndValidateDeepgramKey(deepgramKeyDraft).then(() => {
                          setDeepgramSavedFlash(true);
                          window.setTimeout(() => setDeepgramSavedFlash(false), 2500);
                        });
                      }
                    }}
                    placeholder="dg_... (optional streaming STT)"
                    className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-1.5 font-mono text-xs text-neutral-100 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={deepgramValidation.status === "validating"}
                    onClick={() => {
                      void onSaveAndValidateDeepgramKey(deepgramKeyDraft).then((res) => {
                        setDeepgramSavedFlash(true);
                        window.setTimeout(() => setDeepgramSavedFlash(false), 2500);
                        setStatusMsg(`Deepgram API key saved — ${res.message}`);
                      });
                    }}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    <Save className="h-3 w-3" />
                    Save
                  </button>
                </div>
                {deepgramValidation.status === "invalid" && (
                  <div className="text-[10px] text-red-400 break-words">
                    Rejected: {deepgramValidation.message}
                  </div>
                )}
                {deepgramValidation.status === "offline" && (
                  <div className="text-[10px] text-amber-400">
                    {deepgramValidation.message}
                  </div>
                )}
                <span className="text-[10px] text-neutral-500">
                  Optional low-latency online STT; automatically fails over to Offline Whisper if internet drops.
                </span>
              </div>
            </div>

            {/* API.Bible Licensed Translation Key (PRD Section 06) */}
            <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-neutral-200">
                  <KeyRound className="h-3.5 w-3.5 text-blue-400" />
                  API.Bible Key (Licensed English &amp; Nigerian Translations)
                </span>
                <span className="text-[10px] text-neutral-400">
                  {bibleStore.listInstalledTranslations().length}/18 offline ready
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={apiBibleKeyInput}
                  onChange={(e) => setApiBibleKeyInput(e.target.value)}
                  placeholder="Paste API.Bible key (stored locally, never in code)"
                  className="flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={apiBibleTesting}
                  onClick={() => {
                    saveApiBibleKey(apiBibleKeyInput);
                    void tauriSetAppApiKeys({
                      geminiApiKey: pipelineSettings.geminiApiKey,
                      deepgramApiKey: pipelineSettings.deepgramApiKey,
                      apiBibleKey: apiBibleKeyInput.trim(),
                    }).catch(() => {});
                    if (!apiBibleKeyInput.trim()) {
                      bibleStore.applyApiBibleCatalog({}, false);
                      setStatusMsg("API.Bible key cleared. Bundled & cached translations remain offline.");
                      return;
                    }
                    setApiBibleTesting(true);
                    void listAvailableApiBibles(apiBibleKeyInput)
                      .then((entries) => {
                        const matches = matchApiBiblesToCatalog(entries);
                        bibleStore.applyApiBibleCatalog(matches, true);
                        const matchCount = Object.keys(matches).length;
                        const matchedCodes = Object.keys(matches).join(", ") || "none";
                        setStatusMsg(
                          `API.Bible connected: ${entries.length} Bibles on your key, ${matchCount} matched (${matchedCodes}). Pick a matched translation in Scripture to download & cache it offline.`
                        );
                      })
                      .catch((err) => {
                        setStatusMsg(err instanceof Error ? err.message : "API.Bible connection failed.");
                      })
                      .finally(() => setApiBibleTesting(false));
                  }}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {apiBibleTesting ? "Checking..." : "Save & Sync Catalog"}
                </button>
              </div>
              <span className="block text-[10px] text-neutral-500">
                Public-domain KJV, ASV, BBE &amp; WEB are bundled offline. Licensed versions download &amp; cache locally on first selection.
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-900/60 px-3 py-2">
              <label className="flex items-center gap-2 cursor-pointer text-neutral-200 font-medium">
                <input
                  type="checkbox"
                  checked={pipelineSettings.passBEnabled}
                  onChange={(e) =>
                    onUpdatePipelineSettings({ ...pipelineSettings, passBEnabled: e.target.checked })
                  }
                  className="accent-blue-500"
                />
                Enable Pass B Uncited Scripture Detection (stays silent below{" "}
                {Math.round(pipelineSettings.passBConfidenceThreshold * 100)}% confidence or without a Gemini key)
              </label>
            </div>

            {/* Offline Whisper Models stored in Data Library\models\ */}
            <div className="space-y-1.5 border-t border-neutral-800/80 pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-neutral-200">
                  Offline whisper.cpp Models (saved in Data Library\models\)
                </span>
                <span className="text-[10px] text-neutral-400">
                  Selected: <strong className="text-blue-300">{pipelineSettings.whisperModel}</strong>
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {whisperModels.map((m) => {
                  const selected = pipelineSettings.whisperModel === m.id;
                  const isDownloading = downloadingModelId === m.id;
                  return (
                    <div
                      key={m.id}
                      className={`rounded-lg border p-2 flex flex-col justify-between gap-1.5 ${
                        selected
                          ? "border-blue-500/70 bg-blue-950/30"
                          : "border-neutral-800 bg-neutral-900/50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-neutral-100">{m.id}</span>
                        <span className="text-[10px] text-neutral-400">{m.sizeMb} MB</span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePipelineSettings({
                              ...pipelineSettings,
                              whisperModel: m.id as WhisperModelId,
                            })
                          }
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            selected
                              ? "bg-blue-600 text-white"
                              : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                          }`}
                        >
                          {selected ? "Active" : "Select"}
                        </button>
                        {m.installed ? (
                          <span className="text-[10px] font-semibold text-emerald-400">Ready</span>
                        ) : isTauriRuntime() ? (
                          <button
                            type="button"
                            disabled={downloadingModelId !== null}
                            onClick={() => {
                              setDownloadingModelId(m.id);
                              setStatusMsg(`Downloading ${m.filename} (${m.sizeMb} MB) into Data Library\\models\\...`);
                              void tauriWhisperDownloadModel(m.id)
                                .then(async () => {
                                  setStatusMsg(`Downloaded ${m.filename} — ready for 100% offline transcription.`);
                                  setWhisperModels(await tauriWhisperListModels());
                                })
                                .catch((err) => {
                                  setStatusMsg(err instanceof Error ? err.message : "Model download failed.");
                                })
                                .finally(() => setDownloadingModelId(null));
                            }}
                            className="rounded border border-blue-500/50 bg-neutral-900 px-2 py-0.5 text-[10px] font-semibold text-blue-300 hover:bg-neutral-800 disabled:opacity-50"
                          >
                            {isDownloading ? "Downloading..." : "Download"}
                          </button>
                        ) : (
                          <span className="text-[10px] text-neutral-500">.exe only</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 1. LAN Phone / Tablet Remote */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-blue-300">
                <Smartphone className="h-4 w-4" />
                Phone / Tablet Remote (Hall Wi-Fi)
              </span>
              <button
                type="button"
                onClick={() => window.open(browserRemoteUrl, "jcl-remote", "width=420,height=780")}
                className="flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Remote Deck
              </button>
            </div>
            <p className="text-neutral-400">
              Open this URL on any phone or tablet connected to the same hall Wi-Fi (no app install needed):
            </p>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={isTauriRuntime() && remoteInfo ? remoteInfo.remote_url : browserRemoteUrl}
                className="flex-1 rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 font-mono text-xs text-neutral-100"
              />
              <button
                type="button"
                onClick={() => {
                  const target =
                    isTauriRuntime() && remoteInfo ? remoteInfo.remote_url : browserRemoteUrl;
                  void navigator.clipboard?.writeText(target);
                  setStatusMsg("Phone Remote URL copied to clipboard.");
                }}
                className="flex items-center gap-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-neutral-200 hover:bg-neutral-700"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-neutral-400" />
              <span className="text-neutral-300">Optional Booth PIN:</span>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="e.g. 2026"
                className="w-28 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs text-white"
              />
              <button
                type="button"
                onClick={handleSavePin}
                className="rounded bg-neutral-800 px-2.5 py-1 text-[11px] font-semibold text-neutral-100 hover:bg-neutral-700"
              >
                Save PIN
              </button>
            </div>
          </section>

          {/* 2. Church Data Backup & Restore */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-blue-300">
                <Database className="h-4 w-4" />
                Local Church Backup &amp; Restore
              </span>
              <span className="text-[10px] text-neutral-400">
                {songs.length} songs • {schedules.length} schedules • {sermonArchives.length} archives
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportJsonBackup}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 font-bold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Export Church Backup (.json)
              </button>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-medium text-neutral-200 hover:border-blue-500/50">
                <Upload className="h-3.5 w-3.5" />
                Restore from Backup
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => void handleImportJsonBackup(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenEasyWorshipImport();
                }}
                className="flex items-center gap-1.5 rounded-lg border border-blue-500/50 bg-blue-950/50 px-3 py-1.5 font-bold text-neutral-100 hover:bg-blue-600/30"
              >
                <Database className="h-3.5 w-3.5 text-blue-400" />
                Import from EasyWorship 7
              </button>
            </div>

            {isTauriRuntime() && (
              <div className="flex items-center gap-2 border-t border-neutral-800 pt-2.5">
                <input
                  value={dbBackupPath}
                  onChange={(e) => setDbBackupPath(e.target.value)}
                  className="flex-1 rounded border border-neutral-800 bg-neutral-900 px-2.5 py-1 font-mono text-[11px] text-neutral-200"
                />
                <button
                  type="button"
                  onClick={() => void handleNativeSqliteBackup()}
                  className="rounded bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white"
                >
                  Copy SQLite .db
                </button>
              </div>
            )}
          </section>

          {/* 4. Editable Keyboard Shortcuts (PRD v1.3) */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-blue-300">
                <Keyboard className="h-4 w-4" />
                Editable Keyboard Shortcuts (Synced to Printed Operator Card)
              </span>
              <button
                type="button"
                onClick={() => {
                  onUpdateShortcutMap({ ...DEFAULT_SHORTCUTS });
                  setStatusMsg("Keyboard shortcuts reset to EasyWorship defaults.");
                }}
                className="flex items-center gap-1 rounded bg-neutral-800 px-2.5 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Defaults
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {SHORTCUT_META.map((meta) => {
                const isCapturing = capturingAction === meta.id;
                return (
                  <div
                    key={meta.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-neutral-800/80 bg-neutral-900/50 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-neutral-200">{meta.label}</div>
                      <div className="truncate text-[10px] text-neutral-500">{meta.description}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCapturingAction(isCapturing ? null : meta.id)}
                      className={`shrink-0 rounded px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        isCapturing
                          ? "bg-blue-600 text-white animate-pulse"
                          : "border border-neutral-700 bg-neutral-950 text-blue-300 hover:border-blue-500"
                      }`}
                    >
                      {isCapturing ? "Press key..." : shortcutMap[meta.id]}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. Printable Volunteer Operator Card + Sunday Readiness Checklist */}
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold text-blue-300">
                <ShieldCheck className="h-4 w-4" />
                v1 Sunday Readiness Checklist ({checkedCount}/{ACCEPTANCE_ITEMS.length})
              </span>
              <button
                type="button"
                onClick={() => window.open(printableCardUrl, "jcl-card", "width=900,height=980")}
                className="flex items-center gap-1.5 rounded-lg border border-blue-500/50 bg-blue-950/50 px-3 py-1 text-[11px] font-bold text-neutral-100 hover:bg-blue-600/30"
              >
                <Printer className="h-3.5 w-3.5 text-blue-400" />
                Print 1-Page Operator Card
              </button>
            </div>
            <div className="space-y-1.5">
              {ACCEPTANCE_ITEMS.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2.5 rounded-lg border border-neutral-800/80 bg-neutral-900/50 px-3 py-2 cursor-pointer hover:border-neutral-700"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(checks[item.id])}
                    onChange={() => toggleCheck(item.id)}
                    className="accent-blue-500"
                  />
                  <span
                    className={
                      checks[item.id] ? "text-emerald-300 line-through opacity-80" : "text-neutral-200"
                    }
                  >
                    {item.label}
                  </span>
                  {checks[item.id] && <CheckCircle2 className="ml-auto h-3.5 w-3.5 text-emerald-400" />}
                </label>
              ))}
            </div>
          </section>
        {agenticSection && (
          <section className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <h3 className="text-xs font-semibold text-neutral-200">Agentic Studio</h3>
            </div>
            {agenticSection}
          </section>
        )}

        </div>
      </div>
    </div>
  );
};
