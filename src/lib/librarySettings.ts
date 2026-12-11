export const DEFAULT_LIBRARY_PATH = "C:\\Users\\bened\\Documents\\Jewel City Presenter";
const BROWSER_PREVIEW_LIB_KEY = "jcl_v1_preview_library_path";

export interface DriveCheckResult {
  path: string;
  driveRoot: string;
  driveType: "fixed" | "removable" | "removable_usb" | "network" | "cdrom" | "unknown";
  isRemovable: boolean;
  isNetwork: boolean;
  warning?: string | null;
}

export interface LibraryInfo {
  libraryPath: string;
  defaultLibraryPath: string;
  configPath: string;
  dbPath: string;
  mediaDir: string;
  backupsDir: string;
  modelsDir: string;
  totalBytes: number;
  fileCount: number;
  dbBytes: number;
  mediaFileCount: number;
  backupFileCount: number;
  firstRunPending: boolean;
  existingDbDetected: boolean;
  drive: DriveCheckResult;
}

export interface LibraryFolderProbe {
  path: string;
  exists: boolean;
  hasExistingDb: boolean;
  mediaFileCount: number;
  backupFileCount: number;
  drive: DriveCheckResult;
}

export interface LibraryMoveResult {
  oldPath: string;
  newPath: string;
  filesCopied: number;
  bytesCopied: number;
  rewrittenRecords: number;
  oldFilesCleaned: boolean;
  cleanupNote?: string | null;
  drive: DriveCheckResult;
  info: LibraryInfo;
}

export function normalizeWinPathKey(p: string): string {
  return p.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

export function isAbsolutePathLike(p: string): boolean {
  const t = p.trim();
  if (/^[a-zA-Z]:[\\/]/.test(t)) return true;
  if (t.startsWith("\\\\") || t.startsWith("/")) return true;
  return false;
}

/**
 * Validates a candidate destination folder before invoking a move-library relocation.
 * Returns an error string if invalid, or null if valid.
 */
export function validateLibraryMoveDestination(
  currentPath: string,
  candidatePath: string
): string | null {
  const trimmed = candidatePath.trim();
  if (!trimmed) {
    return "Enter a destination folder path.";
  }
  if (!isAbsolutePathLike(trimmed)) {
    return "Destination must be an absolute path (e.g., D:\\Jewel City Presenter).";
  }

  const cur = normalizeWinPathKey(currentPath);
  const dst = normalizeWinPathKey(trimmed);
  if (cur === dst) {
    return "This folder is already your active data library location.";
  }
  if (dst.startsWith(`${cur}\\`) || cur.startsWith(`${dst}\\`)) {
    return "Destination cannot be inside or an ancestor of the current library folder.";
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function defaultBackupFileForLibrary(libraryPath: string): string {
  const base = libraryPath.trim().replace(/[\\/]+$/, "");
  const date = new Date().toISOString().slice(0, 10);
  return `${base}\\backups\\jewel_city_presenter_backup_${date}.db`;
}

/**
 * Browser preview fallback heuristic (real Windows Tauri builds use native Win32 GetDriveTypeW + USB BusType check).
 */
export function browserPreviewCheckDrive(pathStr: string): DriveCheckResult {
  const trimmed = pathStr.trim();
  if (trimmed.startsWith("\\\\") || trimmed.startsWith("//")) {
    return {
      path: trimmed,
      driveRoot: "UNC Network",
      driveType: "network",
      isRemovable: false,
      isNetwork: true,
      warning:
        "This folder is on a network share. Network drops during a live service can stall media playback or corrupt SQLite.",
    };
  }
  const match = /^([a-zA-Z]):/.exec(trimmed);
  const letter = match ? match[1].toUpperCase() : "C";
  const root = `${letter}:\\`;
  // Heuristic for browser-only preview: E:–Z: often removable/external when testing without Win32 API
  const likelyRemovable = letter >= "E" && letter <= "Z";
  return {
    path: trimmed,
    driveRoot: root,
    driveType: likelyRemovable ? "removable" : "fixed",
    isRemovable: likelyRemovable,
    isNetwork: false,
    warning: likelyRemovable
      ? `Warning (Browser Preview): Drive ${letter}: may be a removable drive. In the Windows .exe, drive hardware type is verified directly via Windows GetDriveTypeW / USB bus inspection.`
      : null,
  };
}

export function loadBrowserPreviewLibraryInfo(): LibraryInfo {
  let saved = DEFAULT_LIBRARY_PATH;
  try {
    const raw = localStorage.getItem(BROWSER_PREVIEW_LIB_KEY);
    if (raw && raw.trim()) saved = raw.trim();
  } catch {
    // ignore
  }
  const base = saved.replace(/[\\/]+$/, "");
  return {
    libraryPath: base,
    defaultLibraryPath: DEFAULT_LIBRARY_PATH,
    configPath: "%APPDATA%\\com.jewelcity.live\\config.json",
    dbPath: `${base}\\jewel_city_presenter.db`,
    mediaDir: `${base}\\media`,
    backupsDir: `${base}\\backups`,
    modelsDir: `${base}\\models`,
    totalBytes: 0,
    fileCount: 1,
    dbBytes: 0,
    mediaFileCount: 0,
    backupFileCount: 0,
    firstRunPending: false,
    existingDbDetected: false,
    drive: browserPreviewCheckDrive(base),
  };
}

export function saveBrowserPreviewLibraryPath(nextPath: string): void {
  try {
    localStorage.setItem(BROWSER_PREVIEW_LIB_KEY, nextPath.trim());
  } catch {
    // ignore
  }
}
