import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import {
  AuditLogEntry,
  DailyTranscriptFile,
  DisplayInfo,
  MediaAsset,
  RemoteServerInfo,
  TranscriptDaySummary,
  TranscriptSessionRecord,
} from "../types/domain";
import { EwDryRunReport, EwExecuteImportResult } from "./ewImporter";
import {
  browserPreviewCheckDrive,
  DriveCheckResult,
  LibraryFolderProbe,
  LibraryInfo,
  LibraryMoveResult,
  loadBrowserPreviewLibraryInfo,
  saveBrowserPreviewLibraryPath,
  validateLibraryMoveDestination,
} from "./librarySettings";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function tauriListDisplays(): Promise<DisplayInfo[]> {
  if (!isTauriRuntime()) {
    return [
      {
        index: 0,
        name: "Primary Display (Browser Preview)",
        x: 0,
        y: 0,
        width: window.screen.width,
        height: window.screen.height,
        scale_factor: window.devicePixelRatio || 1,
        is_primary: true,
      },
    ];
  }
  return invoke<DisplayInfo[]>("displays_list");
}

export async function tauriOpenDisplay(
  kind: "output" | "stage" | "obs",
  monitorIndex?: number,
  fullscreen = true
): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("display_open", {
      kind,
      monitorIndex: monitorIndex ?? null,
      fullscreen,
    });
  }

  // Browser dev preview fallback: open dedicated synchronized pop-out window
  const url = `${window.location.origin}${window.location.pathname}?view=${kind}`;
  const title =
    kind === "output"
      ? "Jewel City Presenter — Main Output"
      : kind === "stage"
      ? "Jewel City Presenter — Stage Display"
      : "Jewel City Presenter — OBS Lower Thirds";
  const win = window.open(url, `jcl-${kind}`, "width=1280,height=720,noopener=false");
  if (win) {
    win.document.title = title;
    return true;
  }
  return false;
}

export async function tauriCloseDisplay(kind: "output" | "stage" | "obs"): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("display_close", { kind });
  }
  return false;
}

export async function tauriOpenDisplayDevtools(
  kind: "output" | "stage" | "obs" | "main"
): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("display_open_devtools", { kind });
  }
  return false;
}

export async function tauriGetBusPort(): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>("bus_port");
  }
  return 17890;
}

export async function tauriPublishBusEvent(event: unknown): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("bus_publish", { event });
  }
}

export async function tauriSetOutputWeb(url: string | null): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await invoke("set_output_web", { url });
    } catch {
      // non-fatal: the output keeps rendering the embedded-feed fallback
    }
  }
}


export async function tauriDbGetCollection<T>(namespace: string): Promise<T[] | null> {
  if (!isTauriRuntime()) return null;
  const rows = await invoke<string[]>("db_get_collection", { namespace });
  return rows.map((r) => JSON.parse(r) as T);
}

export async function tauriDbUpsert(
  namespace: string,
  key: string,
  value: unknown
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("db_upsert_item", {
    namespace,
    key,
    valueJson: JSON.stringify(value),
  });
}

export async function tauriDbDelete(namespace: string, key: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("db_delete_item", { namespace, key });
}

export async function tauriAppendAudit(entry: AuditLogEntry): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("audit_append", {
    entry: {
      id: entry.id,
      timestamp: entry.timestamp,
      transcript_snippet: entry.transcriptSnippet,
      reference: entry.reference,
      pass: entry.pass,
      confidence: entry.confidence,
      action: entry.action,
      latency_ms: entry.latencyMs,
    },
  });
}

export async function tauriGetRemoteInfo(): Promise<RemoteServerInfo | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<RemoteServerInfo>("remote_get_info");
  } catch {
    return null;
  }
}

export async function tauriBackupDatabase(destinationPath?: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("SQLite .db backup is available inside the native Windows Tauri app.");
  }
  return invoke<string>("db_backup", {
    destinationPath: destinationPath?.trim() ? destinationPath.trim() : null,
  });
}

export async function tauriLibraryGetInfo(): Promise<LibraryInfo> {
  if (!isTauriRuntime()) {
    return loadBrowserPreviewLibraryInfo();
  }
  return invoke<LibraryInfo>("library_get_info");
}

export async function tauriLibraryCheckDrive(path: string): Promise<DriveCheckResult> {
  if (!isTauriRuntime()) {
    return browserPreviewCheckDrive(path);
  }
  return invoke<DriveCheckResult>("library_check_drive", { path });
}

export async function tauriLibraryProbeFolder(path: string): Promise<LibraryFolderProbe> {
  if (!isTauriRuntime()) {
    return {
      path: path.trim(),
      exists: false,
      hasExistingDb: false,
      mediaFileCount: 0,
      backupFileCount: 0,
      drive: browserPreviewCheckDrive(path),
    };
  }
  return invoke<LibraryFolderProbe>("library_probe_folder", { path });
}

export async function tauriLibrarySelectFolder(
  folderPath: string,
  allowRemovable: boolean
): Promise<LibraryInfo> {
  if (!isTauriRuntime()) {
    const drive = browserPreviewCheckDrive(folderPath);
    if (drive.isRemovable && !allowRemovable) {
      throw new Error(drive.warning || "Removable drive confirmation required.");
    }
    saveBrowserPreviewLibraryPath(folderPath.trim().replace(/[\\/]+$/, ""));
    return loadBrowserPreviewLibraryInfo();
  }
  return invoke<LibraryInfo>("library_select_folder", {
    folderPath,
    allowRemovable,
  });
}

export async function tauriLibraryPickFolder(initialDir?: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("library_pick_folder", {
    initialDir: initialDir?.trim() ? initialDir.trim() : null,
  });
}

export async function tauriLibraryMove(
  destinationPath: string,
  allowRemovable: boolean
): Promise<LibraryMoveResult> {
  if (!isTauriRuntime()) {
    const current = loadBrowserPreviewLibraryInfo();
    const err = validateLibraryMoveDestination(current.libraryPath, destinationPath);
    if (err) throw new Error(err);
    const drive = browserPreviewCheckDrive(destinationPath);
    if (drive.isRemovable && !allowRemovable) {
      throw new Error(drive.warning || "Removable drive confirmation required.");
    }
    const cleanDest = destinationPath.trim().replace(/[\\/]+$/, "");
    saveBrowserPreviewLibraryPath(cleanDest);
    const nextInfo = loadBrowserPreviewLibraryInfo();
    return {
      oldPath: current.libraryPath,
      newPath: cleanDest,
      filesCopied: 1,
      bytesCopied: 0,
      rewrittenRecords: 0,
      oldFilesCleaned: true,
      cleanupNote:
        "Preview mode updated the saved path. Run inside the Windows .exe to physically relocate SQLite, media, and backups on disk.",
      drive,
      info: nextInfo,
    };
  }
  return invoke<LibraryMoveResult>("library_move", {
    destinationPath,
    allowRemovable,
  });
}

export async function tauriEwCheckProcess(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("ew_check_process");
}

export async function tauriEwDryRun(
  sourceDir: string,
  existingSongTitles: string[]
): Promise<EwDryRunReport> {
  if (!isTauriRuntime()) {
    throw new Error(
      "Direct folder reading runs inside the native Windows Tauri .exe. In browser preview, click 'Import CLI Bundle (.json)' generated via scripts/import-easyworship.mjs."
    );
  }
  return invoke<EwDryRunReport>("ew_dry_run", {
    sourceDir,
    existingSongTitles,
  });
}

export async function tauriEwExecuteImport(params: {
  sourceDir: string;
  existingSongTitles: string[];
  importSongs: boolean;
  importMedia: boolean;
  importPresentations: boolean;
}): Promise<EwExecuteImportResult> {
  if (!isTauriRuntime()) {
    throw new Error("Direct EasyWorship execution runs inside the native Windows Tauri .exe.");
  }
  return invoke<EwExecuteImportResult>("ew_execute_import", params);
}

export function toAssetUrl(localPath: string): string {
  if (!isTauriRuntime()) return localPath;
  return convertFileSrc(localPath);
}

export interface NativeAudioInputDevice {
  id: string;
  name: string;
  is_default: boolean;
  sample_rate: number;
  channels: number;
}

export interface WhisperModelStatus {
  id: string;
  filename: string;
  sizeMb: number;
  expectedBytes?: number;
  actualBytes?: number;
  installed: boolean;
  integrityOk?: boolean;
  path: string;
  compiled: boolean;
}

export interface ModelDownloadProgress {
  modelId: string;
  filename: string;
  downloadedBytes: number;
  totalBytes: number;
  downloadedMb: number;
  totalMb: number;
  percent: number;
  status: "downloading" | "completed" | "error";
}

export type WorkerLoadState = "idle" | "loading" | "ready" | "stuck" | "failed";

export interface WorkerDiagnostics {
  activeCargoFeatures: string;
  localWhisperCompiled: boolean;
  modelId: string;
  workerInstanceId: string | null;
  activeWorkerModelId: string | null;
  workerActive: boolean;
  loadState: WorkerLoadState;
  loadElapsedMs: number;
  modelPath: string;
  modelExists: boolean;
  modelSizeBytes: number;
  modelExpectedBytes: number;
  modelIntegrityOk: boolean;
  modelLoaded: boolean;
  modelLoadError: string | null;
  chunksTotal: number;
  chunksPerSec: number;
  chunksRawTotal: number;
  chunksRawPerSec: number;
  chunksGatedTotal: number;
  chunksGatedPerSec: number;
  pcmSendFailures: number;
  noiseFloorDb: number;
  vadThresholdDb: number;
  vadCalibrated: boolean;
  calibrationWarning: string | null;
  utterancesDroppedSilence: number;
  speechWindowsDetected: number;
  inferenceAttempts: number;
  transcriptsEmitted: number;
  lastRmsDb: number;
  lastError: string | null;
  transcriptTopic: string;
  logPath: string;
}

export interface NativeTranscriptError {
  stage: string;
  message: string;
  modelId: string;
  modelPath: string;
  timestampMs: number;
}

export async function tauriListAudioDevices(): Promise<NativeAudioInputDevice[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await invoke<NativeAudioInputDevice[]>("audio_list_devices");
  } catch {
    return [];
  }
}

export async function tauriAudioSetGain(gain: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("audio_set_gain", { gain }).catch(() => {});
}

export async function tauriWhisperListModels(): Promise<WhisperModelStatus[]> {
  if (!isTauriRuntime()) {
    return [
      { id: "tiny.en", filename: "ggml-tiny.en.bin", sizeMb: 75, installed: false, path: "", compiled: false },
      { id: "base.en", filename: "ggml-base.en.bin", sizeMb: 142, installed: false, path: "", compiled: false },
      { id: "small.en", filename: "ggml-small.en.bin", sizeMb: 466, installed: false, path: "", compiled: false },
      { id: "medium.en", filename: "ggml-medium.en.bin", sizeMb: 1500, installed: false, path: "", compiled: false },
    ];
  }
  try {
    return await invoke<WhisperModelStatus[]>("whisper_list_models");
  } catch {
    return [];
  }
}

export async function tauriWhisperDownloadModel(modelId: string): Promise<WhisperModelStatus> {
  if (!isTauriRuntime()) {
    throw new Error("Whisper model downloads run inside the installed Windows .exe.");
  }
  return invoke<WhisperModelStatus>("whisper_download_model", { modelId });
}

export async function tauriWhisperDiagnosticsProbe(
  modelId: string
): Promise<WorkerDiagnostics> {
  if (!isTauriRuntime()) {
    return {
      activeCargoFeatures: "browser-preview",
      localWhisperCompiled: false,
      modelId,
      workerInstanceId: null,
      activeWorkerModelId: null,
      workerActive: false,
      loadState: "idle",
      loadElapsedMs: 0,
      modelPath: `(Browser Preview — native models load from Data Library\\models\\ggml-${modelId}.bin)`,
      modelExists: false,
      modelSizeBytes: 0,
      modelExpectedBytes: 0,
      modelIntegrityOk: false,
      modelLoaded: false,
      modelLoadError: null,
      chunksTotal: 0,
      chunksPerSec: 0,
      chunksRawTotal: 0,
      chunksRawPerSec: 0,
      chunksGatedTotal: 0,
      chunksGatedPerSec: 0,
      pcmSendFailures: 0,
      noiseFloorDb: -54,
      vadThresholdDb: -48,
      vadCalibrated: false,
      calibrationWarning: null,
      utterancesDroppedSilence: 0,
      speechWindowsDetected: 0,
      inferenceAttempts: 0,
      transcriptsEmitted: 0,
      lastRmsDb: -60,
      lastError: null,
      transcriptTopic: "pipeline://transcript",
      logPath: "",
    };
  }
  return invoke<WorkerDiagnostics>("whisper_diagnostics_probe", { modelId });
}

export interface MediaReindexResult {
  totalItems: number;
  thumbnailsGenerated: number;
  videoPostersGenerated: number;
  pathsNormalized: number;
  missingFiles: number;
  assets: MediaAsset[];
}

export async function tauriMediaReindexThumbnails(): Promise<MediaReindexResult> {
  if (!isTauriRuntime()) {
    throw new Error("Native thumbnail re-indexing runs inside the Windows .exe.");
  }
  return invoke<MediaReindexResult>("media_reindex_thumbnails");
}

export async function tauriMediaPickFiles(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>("media_pick_files");
}

export async function tauriMediaImportFiles(params: {
  sourcePaths: string[];
  folder?: string;
  tags?: string[];
}): Promise<MediaAsset[]> {
  if (!isTauriRuntime()) return [];
  return invoke<MediaAsset[]>("media_import_files", {
    sourcePaths: params.sourcePaths,
    folder: params.folder?.trim() ? params.folder.trim() : null,
    tags: params.tags ?? [],
  });
}

export interface LocalAppApiKeys {
  geminiApiKey: string;
  deepgramApiKey: string;
  apiBibleKey: string;
}

export async function tauriGetAppApiKeys(): Promise<LocalAppApiKeys | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<LocalAppApiKeys>("app_config_get_api_keys");
  } catch {
    return null;
  }
}

export async function tauriSetAppApiKeys(keys: LocalAppApiKeys): Promise<LocalAppApiKeys | null> {
  if (!isTauriRuntime()) return null;
  return invoke<LocalAppApiKeys>("app_config_set_api_keys", { keys });
}

export async function tauriTranscriptUpsertSession(
  session: TranscriptSessionRecord
): Promise<TranscriptDaySummary | null> {
  if (!isTauriRuntime()) return null;
  return invoke<TranscriptDaySummary>("transcript_upsert_session", { session });
}

export async function tauriTranscriptListDays(): Promise<TranscriptDaySummary[] | null> {
  if (!isTauriRuntime()) return null;
  return invoke<TranscriptDaySummary[]>("transcript_list_days");
}

export async function tauriTranscriptLoadDay(
  date: string
): Promise<DailyTranscriptFile | null> {
  if (!isTauriRuntime()) return null;
  return invoke<DailyTranscriptFile | null>("transcript_load_day", { date });
}
