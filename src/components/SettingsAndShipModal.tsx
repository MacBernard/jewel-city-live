import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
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
  Printer,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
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
  tauriWhisperDownloadModel,
  tauriWhisperListModels,
  WhisperModelStatus,
} from "../lib/tauriBridge";
import { PipelineSettings, WhisperModelId } from "../lib/pipeline/pipelineSettings";
import {
  listAvailableApiBibles,
  loadApiBibleKey,
  matchApiBiblesToCatalog,
  saveApiBibleKey,
} from "../lib/apiBibleClient";
import { bibleStore } from "../lib/bibleStore";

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
  onRestoreBackup: (bundle: ChurchBackupBundle) => void;
  onRemotePinChange: (pin: string) => void;
  onOpenEasyWorshipImport: () => void;
  onLibraryMoved?: () => void;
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
  onRestoreBackup,
  onRemotePinChange,
  onOpenEasyWorshipImport,
  onLibraryMoved,
}) => {
  const [remoteInfo, setRemoteInfo] = useState<RemoteServerInfo | null>(null);
  const [whisperModels, setWhisperModels] = useState<WhisperModelStatus[]>([]);
  const [downloadingModelId, setDownloadingModelId] = useState<string | null>(null);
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
    a.download = `jewel-city-live-backup-${new Date().toISOString().slice(0, 10)}.json`;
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
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/40 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 bg-[#18080D] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold tracking-wider text-[#F0D78C] uppercase">
              Booth Settings, Phone Remote &amp; Church Backup
            </h2>
            <p className="text-[11px] text-neutral-400">
              Jewel City Live v0.1.0 • Offline-First Tauri 2 Build
            </p>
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
            <div className="rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/60 px-3 py-2 text-[#FBF7F0]">
              {statusMsg}
            </div>
          )}

          {/* 0. Data Library Location Setting & Safe Move */}
          <section className="rounded-xl border border-[#D4AF37]/35 bg-neutral-950/80 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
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
                    <span className="font-mono text-[#FBF7F0] break-all">
                      {libraryInfo.libraryPath}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1 border-t border-neutral-800/80 text-[10px] text-neutral-400">
                    <div>
                      SQLite DB (Songs/Schedules):{" "}
                      <span className="font-mono text-neutral-200">
                        jewel_city_live.db ({formatBytes(libraryInfo.dbBytes)})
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
                      className="text-[10px] text-[#F0D78C] underline-offset-2 hover:underline"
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
                      className="min-w-[240px] flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-mono text-[11px] text-[#FBF7F0] focus:border-[#D4AF37] focus:outline-none"
                    />
                    {isTauriRuntime() && (
                      <button
                        type="button"
                        onClick={() => void handleBrowseLibraryFolder()}
                        disabled={movingLibrary}
                        className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-[11px] font-semibold text-neutral-100 hover:bg-neutral-700 disabled:opacity-50"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-[#D4AF37]" />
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
                      className="flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-1.5 text-[11px] font-bold text-[#24060F] hover:bg-[#e5c351] disabled:cursor-not-allowed disabled:opacity-45"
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
                      className="flex items-center gap-1 rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/70 px-3 py-1.5 text-[11px] font-semibold text-[#FBF7F0] hover:bg-[#4A0E1E] disabled:cursor-not-allowed disabled:opacity-45"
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

          {/* 1. AI Scripture Pipeline, Gemini API Key & Offline Whisper Models (PRD v1.6) */}
          <section className="rounded-xl border border-[#D4AF37]/30 bg-neutral-950/75 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
                <Sparkles className="h-4 w-4 text-[#D4AF37]" />
                AI Scripture Pipeline, API Keys &amp; Offline Whisper Models
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  !pipelineSettings.passBEnabled
                    ? "bg-neutral-800 text-neutral-400"
                    : pipelineSettings.geminiApiKey.trim()
                    ? "bg-emerald-950/80 text-emerald-300 border border-emerald-600/40"
                    : "bg-amber-950/80 text-amber-300 border border-amber-600/50"
                }`}
              >
                {!pipelineSettings.passBEnabled
                  ? "Pass B: Off"
                  : pipelineSettings.geminiApiKey.trim()
                  ? "Pass B: Armed (18 Translations)"
                  : "Pass B: Silent until Gemini key entered"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="flex items-center gap-1 font-semibold text-neutral-200">
                  <KeyRound className="h-3 w-3 text-[#D4AF37]" />
                  Gemini API Key (from aistudio.google.com)
                </span>
                <input
                  type="password"
                  value={pipelineSettings.geminiApiKey}
                  onChange={(e) =>
                    onUpdatePipelineSettings({ ...pipelineSettings, geminiApiKey: e.target.value })
                  }
                  placeholder="AIza..."
                  className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-mono text-xs text-white focus:border-[#D4AF37] focus:outline-none"
                />
                <span className="text-[10px] text-neutral-500">
                  Stored locally in app settings (never in code). Powers Pass B uncited scripture matching across all available church translations &amp; Gemini Audio.
                </span>
              </label>

              <label className="flex flex-col gap-1">
                <span className="flex items-center gap-1 font-semibold text-neutral-200">
                  <KeyRound className="h-3 w-3 text-neutral-400" />
                  Deepgram API Key (Optional Streaming STT)
                </span>
                <input
                  type="password"
                  value={pipelineSettings.deepgramApiKey}
                  onChange={(e) =>
                    onUpdatePipelineSettings({ ...pipelineSettings, deepgramApiKey: e.target.value })
                  }
                  placeholder="dg_..."
                  className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-mono text-xs text-white focus:border-[#D4AF37] focus:outline-none"
                />
                <span className="text-[10px] text-neutral-500">
                  Optional ultra-low-latency online STT; automatically fails over to Offline Whisper if internet drops.
                </span>
              </label>
            </div>

            {/* API.Bible Licensed Translation Key (PRD Section 06) */}
            <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-neutral-200">
                  <KeyRound className="h-3.5 w-3.5 text-[#D4AF37]" />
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
                  className="flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-1.5 font-mono text-xs text-white focus:border-[#D4AF37] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={apiBibleTesting}
                  onClick={() => {
                    saveApiBibleKey(apiBibleKeyInput);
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
                        setStatusMsg(
                          `API.Bible connected (${entries.length} Bibles on key; ${matchCount} matched to Jewel City's 18-translation catalog). Select any ready translation in Scripture to download & cache offline.`
                        );
                      })
                      .catch((err) => {
                        setStatusMsg(err instanceof Error ? err.message : "API.Bible connection failed.");
                      })
                      .finally(() => setApiBibleTesting(false));
                  }}
                  className="rounded-lg bg-[#D4AF37] px-3 py-1.5 text-[11px] font-bold text-[#24060F] hover:bg-[#e5c351] disabled:opacity-50"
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
                  className="accent-[#D4AF37]"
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
                  Selected: <strong className="text-[#F0D78C]">{pipelineSettings.whisperModel}</strong>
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
                          ? "border-[#D4AF37]/70 bg-[#4A0E1E]/40"
                          : "border-neutral-800 bg-neutral-900/50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#FBF7F0]">{m.id}</span>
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
                              ? "bg-[#D4AF37] text-[#24060F]"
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
                            className="rounded border border-[#D4AF37]/50 bg-neutral-900 px-2 py-0.5 text-[10px] font-semibold text-[#F0D78C] hover:bg-neutral-800 disabled:opacity-50"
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
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
                <Smartphone className="h-4 w-4" />
                Phone / Tablet Remote (Hall Wi-Fi)
              </span>
              <button
                type="button"
                onClick={() => window.open(browserRemoteUrl, "jcl-remote", "width=420,height=780")}
                className="flex items-center gap-1 rounded-lg bg-[#D4AF37] px-2.5 py-1 text-[11px] font-bold text-[#24060F]"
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
                className="flex-1 rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 font-mono text-xs text-[#FBF7F0]"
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
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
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
                className="flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-1.5 font-bold text-[#24060F]"
              >
                <Download className="h-3.5 w-3.5" />
                Export Church Backup (.json)
              </button>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 font-medium text-neutral-200 hover:border-[#D4AF37]/50">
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
                className="flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/70 px-3 py-1.5 font-bold text-[#FBF7F0] hover:bg-[#4A0E1E]"
              >
                <Database className="h-3.5 w-3.5 text-[#D4AF37]" />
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
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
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
                          ? "bg-[#D4AF37] text-[#24060F] animate-pulse"
                          : "border border-neutral-700 bg-neutral-950 text-[#F0D78C] hover:border-[#D4AF37]"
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
              <span className="flex items-center gap-2 font-bold text-[#F0D78C]">
                <ShieldCheck className="h-4 w-4" />
                v1 Sunday Readiness Checklist ({checkedCount}/{ACCEPTANCE_ITEMS.length})
              </span>
              <button
                type="button"
                onClick={() => window.open(printableCardUrl, "jcl-card", "width=900,height=980")}
                className="flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#4A0E1E]/70 px-3 py-1 text-[11px] font-bold text-[#FBF7F0] hover:bg-[#4A0E1E]"
              >
                <Printer className="h-3.5 w-3.5 text-[#D4AF37]" />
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
                    className="accent-[#D4AF37]"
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
        </div>
      </div>
    </div>
  );
};
