use crate::db::Database;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use std::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const CONFIG_FILENAME: &str = "config.json";
pub const DB_FILENAME: &str = "jewel_city_presenter.db";
pub const LEGACY_DB_FILENAME: &str = "jewel_city_live.db";
pub const DEFAULT_LIBRARY_FOLDER_NAME: &str = "Jewel City Presenter";
pub const LEGACY_LIBRARY_FOLDER_NAME: &str = "Jewel City Live";
pub const FALLBACK_WINDOWS_LIBRARY_PATH: &str = r"C:\Users\bened\Documents\Jewel City Presenter";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub library_path: String,
    pub updated_at: String,
    #[serde(default = "default_true")]
    pub first_run_confirmed: bool,
    #[serde(default)]
    pub gemini_api_key: String,
    #[serde(default)]
    pub deepgram_api_key: String,
    #[serde(default)]
    pub api_bible_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppApiKeys {
    #[serde(default)]
    pub gemini_api_key: String,
    #[serde(default)]
    pub deepgram_api_key: String,
    #[serde(default)]
    pub api_bible_key: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveCheckResult {
    pub path: String,
    pub drive_root: String,
    /// "fixed" | "removable" | "removable_usb" | "network" | "cdrom" | "unknown"
    pub drive_type: String,
    pub is_removable: bool,
    pub is_network: bool,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryInfo {
    pub library_path: String,
    pub default_library_path: String,
    pub config_path: String,
    pub db_path: String,
    pub media_dir: String,
    pub backups_dir: String,
    pub models_dir: String,
    pub total_bytes: u64,
    pub file_count: usize,
    pub db_bytes: u64,
    pub media_file_count: usize,
    pub backup_file_count: usize,
    pub first_run_pending: bool,
    pub existing_db_detected: bool,
    pub drive: DriveCheckResult,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFolderProbe {
    pub path: String,
    pub exists: bool,
    pub has_existing_db: bool,
    pub media_file_count: usize,
    pub backup_file_count: usize,
    pub drive: DriveCheckResult,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryMoveResult {
    pub old_path: String,
    pub new_path: String,
    pub files_copied: usize,
    pub bytes_copied: u64,
    pub rewritten_records: usize,
    pub old_files_cleaned: bool,
    pub cleanup_note: Option<String>,
    pub drive: DriveCheckResult,
    pub info: LibraryInfo,
}

pub fn default_library_dir(document_dir: Option<PathBuf>) -> PathBuf {
    if let Some(docs) = document_dir {
        return docs.join(DEFAULT_LIBRARY_FOLDER_NAME);
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        if !profile.trim().is_empty() {
            return PathBuf::from(profile)
                .join("Documents")
                .join(DEFAULT_LIBRARY_FOLDER_NAME);
        }
    }
    PathBuf::from(FALLBACK_WINDOWS_LIBRARY_PATH)
}

/// Dec 11 rename (Jewel City Live -> Jewel City Presenter): migrates the on-disk library
/// identity on the first launch after updating so no church data is orphaned:
///   1. A library folder named "Jewel City Live" is renamed to "Jewel City Presenter"
///      (only when no "Jewel City Presenter" sibling already exists at the same location).
///   2. Inside the active library folder, `jewel_city_live.db` (+ -wal/-shm sidecars) is
///      renamed to `jewel_city_presenter.db` when the new file is absent.
/// Returns the (possibly renamed) library directory to use.
pub fn migrate_legacy_library_identity(library_dir: &Path) -> PathBuf {
    let migrated_dir = migrate_legacy_folder_name(library_dir);
    migrate_legacy_db_file(&migrated_dir);
    migrated_dir
}

fn migrate_legacy_folder_name(library_dir: &Path) -> PathBuf {
    let Some(parent) = library_dir.parent() else {
        return library_dir.to_path_buf();
    };
    let Some(name) = library_dir.file_name().and_then(|n| n.to_str()) else {
        return library_dir.to_path_buf();
    };
    if name != LEGACY_LIBRARY_FOLDER_NAME || library_dir == parent.join(DEFAULT_LIBRARY_FOLDER_NAME) {
        return library_dir.to_path_buf();
    }
    let new_dir = parent.join(DEFAULT_LIBRARY_FOLDER_NAME);
    if new_dir.exists() {
        return library_dir.to_path_buf();
    }
    match fs::rename(library_dir, &new_dir) {
        Ok(()) => new_dir,
        Err(_) => library_dir.to_path_buf(),
    }
}

fn migrate_legacy_db_file(library_dir: &Path) {
    let legacy = library_dir.join(LEGACY_DB_FILENAME);
    let target = library_dir.join(DB_FILENAME);
    if !legacy.is_file() || target.exists() {
        return;
    }
    if fs::rename(&legacy, &target).is_ok() {
        for suffix in ["-wal", "-shm"] {
            let old_sidecar = library_dir.join(format!("{}{}", LEGACY_DB_FILENAME, suffix));
            if old_sidecar.exists() {
                let _ = fs::rename(
                    &old_sidecar,
                    library_dir.join(format!("{}{}", DB_FILENAME, suffix)),
                );
            }
        }
    }
}

/// If the legacy default folder (`Documents\Jewel City Live`) still exists and the new default
/// folder does not, rename it so an updated install picks up the existing church data.
fn migrate_legacy_default_folder(document_dir: Option<&Path>, default_dir: &Path) {
    if default_dir.exists() {
        return;
    }
    let legacy_default = match document_dir {
        Some(docs) => Some(docs.join(LEGACY_LIBRARY_FOLDER_NAME)),
        None => std::env::var("USERPROFILE")
            .ok()
            .filter(|p| !p.trim().is_empty())
            .map(|p| PathBuf::from(p).join("Documents").join(LEGACY_LIBRARY_FOLDER_NAME)),
    };
    if let Some(legacy_dir) = legacy_default {
        if legacy_dir.is_dir() {
            let _ = fs::rename(&legacy_dir, default_dir);
        }
    }
}

pub fn config_file_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(CONFIG_FILENAME)
}

pub fn load_app_config(app_data_dir: &Path) -> Option<AppConfig> {
    let path = config_file_path(app_data_dir);
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<AppConfig>(&raw).ok()
}

/// Atomically writes only the lightweight configuration inside AppData (preserving stored local API keys).
pub fn save_app_config_atomic(
    app_data_dir: &Path,
    library_dir: &Path,
    first_run_confirmed: bool,
) -> Result<PathBuf, String> {
    fs::create_dir_all(app_data_dir)
        .map_err(|e| format!("Failed to create AppData config directory: {}", e))?;
    let existing = load_app_config(app_data_dir);
    let cfg = AppConfig {
        library_path: library_dir.to_string_lossy().to_string(),
        updated_at: chrono::Utc::now().to_rfc3339(),
        first_run_confirmed,
        gemini_api_key: existing.as_ref().map(|c| c.gemini_api_key.clone()).unwrap_or_default(),
        deepgram_api_key: existing.as_ref().map(|c| c.deepgram_api_key.clone()).unwrap_or_default(),
        api_bible_key: existing.as_ref().map(|c| c.api_bible_key.clone()).unwrap_or_default(),
    };
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    let target = config_file_path(app_data_dir);
    let tmp = app_data_dir.join(format!("{}.tmp", CONFIG_FILENAME));
    fs::write(&tmp, json).map_err(|e| format!("Failed to write config temp file: {}", e))?;
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&tmp, &target).map_err(|e| format!("Failed to commit config.json: {}", e))?;
    Ok(target)
}

pub fn load_app_api_keys(app_data_dir: &Path) -> AppApiKeys {
    match load_app_config(app_data_dir) {
        Some(cfg) => AppApiKeys {
            gemini_api_key: cfg.gemini_api_key,
            deepgram_api_key: cfg.deepgram_api_key,
            api_bible_key: cfg.api_bible_key,
        },
        None => AppApiKeys::default(),
    }
}

pub fn save_app_api_keys(
    app_data_dir: &Path,
    library_dir: &Path,
    keys: AppApiKeys,
) -> Result<AppApiKeys, String> {
    fs::create_dir_all(app_data_dir)
        .map_err(|e| format!("Failed to create AppData config directory: {}", e))?;
    let existing = load_app_config(app_data_dir);
    let cfg = AppConfig {
        library_path: existing
            .as_ref()
            .map(|c| c.library_path.clone())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| library_dir.to_string_lossy().to_string()),
        updated_at: chrono::Utc::now().to_rfc3339(),
        first_run_confirmed: existing.as_ref().map(|c| c.first_run_confirmed).unwrap_or(true),
        gemini_api_key: keys.gemini_api_key.trim().to_string(),
        deepgram_api_key: keys.deepgram_api_key.trim().to_string(),
        api_bible_key: keys.api_bible_key.trim().to_string(),
    };
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    let target = config_file_path(app_data_dir);
    let tmp = app_data_dir.join(format!("{}.tmp", CONFIG_FILENAME));
    fs::write(&tmp, json).map_err(|e| format!("Failed to write config temp file: {}", e))?;
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&tmp, &target).map_err(|e| format!("Failed to commit config.json: {}", e))?;
    Ok(AppApiKeys {
        gemini_api_key: cfg.gemini_api_key,
        deepgram_api_key: cfg.deepgram_api_key,
        api_bible_key: cfg.api_bible_key,
    })
}

pub fn ensure_library_subfolders(library_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(library_dir)
        .map_err(|e| format!("Failed to create library folder {}: {}", library_dir.display(), e))?;
    for sub in ["media", "backups", "models"] {
        fs::create_dir_all(library_dir.join(sub))
            .map_err(|e| format!("Failed to create {} subfolder: {}", sub, e))?;
    }
    Ok(())
}

/// Resolves the active data library path at startup from AppData `config.json`.
/// Returns `(library_dir, first_run_pending)`.
/// On first run (when `config.json` does not exist yet), resolves the logged-in user's
/// `Documents\Jewel City Presenter` folder without locking out the first-launch picker so the user
/// can either use an existing copied library or pick another folder.
pub fn resolve_and_initialize_library_dir(
    app_data_dir: &Path,
    document_dir: Option<PathBuf>,
) -> (PathBuf, bool) {
    let default_dir = default_library_dir(document_dir.clone());
    if let Some(cfg) = load_app_config(app_data_dir) {
        let trimmed = cfg.library_path.trim();
        if !trimmed.is_empty() {
            let configured = PathBuf::from(trimmed);
            let migrated = migrate_legacy_library_identity(&configured);
            if migrated != configured {
                let _ = save_app_config_atomic(app_data_dir, &migrated, cfg.first_run_confirmed);
            }
            let _ = ensure_library_subfolders(&migrated);
            return (migrated, !cfg.first_run_confirmed);
        }
    }

    migrate_legacy_default_folder(document_dir.as_deref(), &default_dir);
    let _ = ensure_library_subfolders(&default_dir);

    // One-time safe upgrade migration from legacy AppData data files if present
    let legacy_db = app_data_dir.join(LEGACY_DB_FILENAME);
    let target_db = default_dir.join(DB_FILENAME);
    if legacy_db.exists() && !target_db.exists() {
        let _ = fs::copy(&legacy_db, &target_db);
        for suffix in ["-wal", "-shm"] {
            let legacy_sidecar = app_data_dir.join(format!("{}{}", LEGACY_DB_FILENAME, suffix));
            if legacy_sidecar.exists() {
                let _ = fs::copy(
                    &legacy_sidecar,
                    default_dir.join(format!("{}{}", DB_FILENAME, suffix)),
                );
            }
        }
    }
    for sub in ["media", "models"] {
        let legacy_sub = app_data_dir.join(sub);
        if legacy_sub.is_dir() {
            let _ = copy_dir_recursive(&legacy_sub, &default_dir.join(sub));
        }
    }

    // Persist initial pointer with first_run_confirmed = false so the first-launch modal offers
    // "Use existing library or pick one" on a fresh PC install.
    let _ = save_app_config_atomic(app_data_dir, &default_dir, false);
    (default_dir, true)
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn GetDriveTypeW(lp_root_path_name: *const u16) -> u32;
}

#[cfg(target_os = "windows")]
fn is_fixed_drive_on_usb_bus(drive_letter: char) -> bool {
    let upper = drive_letter.to_ascii_uppercase();
    // Never slow down checks for C: (system boot drive)
    if upper == 'C' {
        return false;
    }
    let ps = format!(
        "try {{ (Get-Partition -DriveLetter '{}' -ErrorAction Stop | Get-Disk -ErrorAction Stop).BusType }} catch {{ '' }}",
        upper
    );
    if let Ok(output) = Command::new("powershell")
        .args(["-NoProfile", "-Command", &ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let bus = String::from_utf8_lossy(&output.stdout).trim().to_lowercase();
        return bus == "usb" || bus == "sd" || bus == "mmc";
    }
    false
}

/// Checks whether a target path sits on a removable drive (USB flash drive, SD card, portable USB disk)
/// or network share, returning an operator-friendly warning.
pub fn check_drive_location(path_str: &str) -> DriveCheckResult {
    let trimmed = path_str.trim();
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return DriveCheckResult {
            path: trimmed.to_string(),
            drive_root: "UNC Network".to_string(),
            drive_type: "network".to_string(),
            is_removable: false,
            is_network: true,
            warning: Some(
                "This folder is on a network share. Network interruptions during a live service can stall media playback or corrupt the SQLite database. Prefer an internal drive."
                    .to_string(),
            ),
        };
    }

    #[cfg(target_os = "windows")]
    {
        let bytes = trimmed.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            let letter = (bytes[0] as char).to_ascii_uppercase();
            let root = format!("{}:\\", letter);
            let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
            let dtype = unsafe { GetDriveTypeW(wide.as_ptr()) };

            return match dtype {
                2 => DriveCheckResult {
                    path: trimmed.to_string(),
                    drive_root: root,
                    drive_type: "removable".to_string(),
                    is_removable: true,
                    is_network: false,
                    warning: Some(format!(
                        "Warning: Drive {} is a removable drive (USB flash drive or SD card). Storing the live SQLite database and media library on a removable drive risks database corruption or missing slides if unplugged during a service. Keep your live library on an internal drive and use removable drives for backups only.",
                        letter
                    )),
                },
                3 => {
                    if is_fixed_drive_on_usb_bus(letter) {
                        DriveCheckResult {
                            path: trimmed.to_string(),
                            drive_root: root,
                            drive_type: "removable_usb".to_string(),
                            is_removable: true,
                            is_network: false,
                            warning: Some(format!(
                                "Warning: Drive {} is an external USB drive. External drives can disconnect or sleep mid-service and corrupt the SQLite database. An internal drive is strongly recommended for the active library.",
                                letter
                            )),
                        }
                    } else {
                        DriveCheckResult {
                            path: trimmed.to_string(),
                            drive_root: root,
                            drive_type: "fixed".to_string(),
                            is_removable: false,
                            is_network: false,
                            warning: None,
                        }
                    }
                }
                4 => DriveCheckResult {
                    path: trimmed.to_string(),
                    drive_root: root,
                    drive_type: "network".to_string(),
                    is_removable: false,
                    is_network: true,
                    warning: Some(format!(
                        "Warning: Drive {} is a mapped network drive. Network drops during worship can freeze projection or lock SQLite. Use a local internal drive.",
                        letter
                    )),
                },
                5 => DriveCheckResult {
                    path: trimmed.to_string(),
                    drive_root: root,
                    drive_type: "cdrom".to_string(),
                    is_removable: true,
                    is_network: false,
                    warning: Some(format!(
                        "Warning: Drive {} is optical/removable media and cannot reliably host a writable database.",
                        letter
                    )),
                },
                _ => DriveCheckResult {
                    path: trimmed.to_string(),
                    drive_root: root,
                    drive_type: "unknown".to_string(),
                    is_removable: false,
                    is_network: false,
                    warning: None,
                },
            };
        }
    }

    DriveCheckResult {
        path: trimmed.to_string(),
        drive_root: String::new(),
        drive_type: "fixed".to_string(),
        is_removable: false,
        is_network: false,
        warning: None,
    }
}

fn dir_stats(dir: &Path) -> (usize, u64) {
    if !dir.exists() {
        return (0, 0);
    }
    let mut count = 0usize;
    let mut bytes = 0u64;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let (c, b) = dir_stats(&p);
                count += c;
                bytes += b;
            } else if let Ok(meta) = entry.metadata() {
                count += 1;
                bytes += meta.len();
            }
        }
    }
    (count, bytes)
}

pub fn get_library_info(
    app_data_dir: &Path,
    library_dir: &Path,
    document_dir: Option<PathBuf>,
) -> LibraryInfo {
    let db_path = library_dir.join(DB_FILENAME);
    let media_dir = library_dir.join("media");
    let backups_dir = library_dir.join("backups");
    let models_dir = library_dir.join("models");

    let db_bytes = fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
    let (media_file_count, media_bytes) = dir_stats(&media_dir);
    let (backup_file_count, backup_bytes) = dir_stats(&backups_dir);
    let (models_count, models_bytes) = dir_stats(&models_dir);

    let file_count = media_file_count
        + backup_file_count
        + models_count
        + if db_path.exists() { 1 } else { 0 };
    let total_bytes = db_bytes + media_bytes + backup_bytes + models_bytes;

    let lib_str = library_dir.to_string_lossy().to_string();
    let drive = check_drive_location(&lib_str);
    let first_run_pending = load_app_config(app_data_dir)
        .map(|c| !c.first_run_confirmed)
        .unwrap_or(true);
    let existing_db_detected = db_path.exists() && db_bytes > 0;

    LibraryInfo {
        library_path: lib_str,
        default_library_path: default_library_dir(document_dir).to_string_lossy().to_string(),
        config_path: config_file_path(app_data_dir).to_string_lossy().to_string(),
        db_path: db_path.to_string_lossy().to_string(),
        media_dir: media_dir.to_string_lossy().to_string(),
        backups_dir: backups_dir.to_string_lossy().to_string(),
        models_dir: models_dir.to_string_lossy().to_string(),
        total_bytes,
        file_count,
        db_bytes,
        media_file_count,
        backup_file_count,
        first_run_pending,
        existing_db_detected,
        drive,
    }
}

/// Inspects any candidate folder to report whether an existing Jewel City Presenter library (`jewel_city_presenter.db`)
/// is already present (ideal for copy-and-launch onto a church booth PC) plus removable-drive status.
pub fn probe_library_folder(path_str: &str) -> LibraryFolderProbe {
    let trimmed = path_str.trim();
    let dir = PathBuf::from(trimmed);
    let exists = dir.is_dir();
    let has_existing_db =
        dir.join(DB_FILENAME).is_file() || dir.join(LEGACY_DB_FILENAME).is_file();
    let (media_file_count, _) = dir_stats(&dir.join("media"));
    let (backup_file_count, _) = dir_stats(&dir.join("backups"));
    LibraryFolderProbe {
        path: trimmed.to_string(),
        exists,
        has_existing_db,
        media_file_count,
        backup_file_count,
        drive: check_drive_location(trimmed),
    }
}

/// Switches the active library pointer directly to `target_str` (opening an existing copied library
/// or initializing a fresh one without overwriting existing data) and marks first-run setup confirmed.
pub fn select_library_folder(
    app_data_dir: &Path,
    target_str: &str,
    allow_removable: bool,
    db: &Database,
    document_dir: Option<PathBuf>,
) -> Result<LibraryInfo, String> {
    let trimmed = target_str.trim();
    if trimmed.is_empty() {
        return Err("Please enter or pick a library folder path.".to_string());
    }
    let target_dir = PathBuf::from(trimmed);
    if !target_dir.is_absolute() {
        return Err("Library folder must be an absolute path (for example, C:\\Users\\bened\\Documents\\Jewel City Presenter).".to_string());
    }
    let drive = check_drive_location(trimmed);
    if drive.is_removable && !allow_removable {
        return Err(drive.warning.unwrap_or_else(|| {
            "Chosen folder sits on a removable drive. Confirm explicitly to use it.".to_string()
        }));
    }

    ensure_library_subfolders(&target_dir)?;
    let probe = target_dir.join(".jcl_write_probe");
    fs::write(&probe, b"ok")
        .map_err(|e| format!("Selected folder is not writable ({}): {}", target_dir.display(), e))?;
    let _ = fs::remove_file(&probe);

    let target_db = target_dir.join(DB_FILENAME);
    db.reopen_at(target_db)?;
    save_app_config_atomic(app_data_dir, &target_dir, true)?;

    Ok(get_library_info(app_data_dir, &target_dir, document_dir))
}

fn normalize_path_key(p: &Path) -> String {
    let raw = p.to_string_lossy().replace('/', "\\");
    let trimmed = raw.trim().trim_end_matches('\\');
    #[cfg(target_os = "windows")]
    {
        trimmed.to_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        trimmed.to_string()
    }
}

fn is_same_or_nested(a: &Path, b: &Path) -> bool {
    let ka = normalize_path_key(a);
    let kb = normalize_path_key(b);
    if ka == kb {
        return true;
    }
    let sep = "\\";
    kb.starts_with(&format!("{}{}", ka, sep)) || ka.starts_with(&format!("{}{}", kb, sep))
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(usize, u64), String> {
    if !src.exists() {
        return Ok((0, 0));
    }
    fs::create_dir_all(dst)
        .map_err(|e| format!("Failed to create directory {}: {}", dst.display(), e))?;
    let mut files_copied = 0usize;
    let mut bytes_copied = 0u64;

    for entry in fs::read_dir(src)
        .map_err(|e| format!("Failed to read directory {}: {}", src.display(), e))?
    {
        let entry = entry.map_err(|e| e.to_string())?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if src_path.is_dir() {
            let (c, b) = copy_dir_recursive(&src_path, &dst_path)?;
            files_copied += c;
            bytes_copied += b;
        } else {
            let n = fs::copy(&src_path, &dst_path).map_err(|e| {
                format!(
                    "Failed to copy {} to {}: {}",
                    src_path.display(),
                    dst_path.display(),
                    e
                )
            })?;
            files_copied += 1;
            bytes_copied += n;
        }
    }
    Ok((files_copied, bytes_copied))
}

/// Matches JavaScript `encodeURIComponent` so rewritten Tauri `asset.localhost` URLs stay exact.
fn encode_uri_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.as_bytes() {
        let keep = matches!(
            *b,
            b'A'..=b'Z'
                | b'a'..=b'z'
                | b'0'..=b'9'
                | b'-'
                | b'_'
                | b'.'
                | b'!'
                | b'~'
                | b'*'
                | b'\''
                | b'('
                | b')'
        );
        if keep {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn build_path_replacements(old_dir: &Path, new_dir: &Path) -> Vec<(String, String)> {
    let old_raw = old_dir
        .to_string_lossy()
        .trim_end_matches(['\\', '/'])
        .to_string();
    let new_raw = new_dir
        .to_string_lossy()
        .trim_end_matches(['\\', '/'])
        .to_string();
    let old_fwd = old_raw.replace('\\', "/");
    let new_fwd = new_raw.replace('\\', "/");

    let old_json = old_raw.replace('\\', "\\\\");
    let new_json = new_raw.replace('\\', "\\\\");

    let mut pairs = vec![
        (old_json, new_json),
        (old_raw.clone(), new_raw.clone()),
        (old_fwd.clone(), new_fwd.clone()),
        (encode_uri_component(&old_raw), encode_uri_component(&new_raw)),
        (encode_uri_component(&old_fwd), encode_uri_component(&new_fwd)),
    ];
    pairs.dedup();
    pairs
}

/// Safely relocates the entire data library (SQLite DB + media + backups + models) to `destination_str`:
/// 1. Validates destination (non-empty, absolute, non-nested, no conflicting DB, writable).
/// 2. Checks removable drive warning (blocks unless `allow_removable == true`).
/// 3. Performs SQLite Online Backup + `PRAGMA integrity_check` into `<dest>/jewel_city_presenter.db.moving`.
/// 4. Copies `media/`, `backups/`, and `models/` recursively and verifies file/byte counts.
/// 5. Atomically renames DB, switches live SQLite handle to new location, rewrites stored media/theme paths.
/// 6. Atomically writes AppData `config.json`.
/// 7. Cleans up relocated files from old folder (non-fatal if Windows temporarily holds a thumbnail lock).
pub fn move_library_safely(
    app_data_dir: &Path,
    current_library_dir: &Path,
    destination_str: &str,
    allow_removable: bool,
    db: &Database,
    document_dir: Option<PathBuf>,
) -> Result<LibraryMoveResult, String> {
    let dest_trimmed = destination_str.trim();
    if dest_trimmed.is_empty() {
        return Err("Please enter a destination folder path.".to_string());
    }
    let dest_dir = PathBuf::from(dest_trimmed);
    if !dest_dir.is_absolute() {
        return Err("Destination folder must be an absolute path (for example, D:\\Jewel City Presenter).".to_string());
    }

    if normalize_path_key(current_library_dir) == normalize_path_key(&dest_dir) {
        return Err("The chosen folder is already your active data library location.".to_string());
    }
    if is_same_or_nested(current_library_dir, &dest_dir) {
        return Err(
            "Destination folder cannot be inside the current library folder or an ancestor of it. Choose a separate folder."
                .to_string(),
        );
    }

    let drive = check_drive_location(dest_trimmed);
    if drive.is_removable && !allow_removable {
        return Err(drive.warning.unwrap_or_else(|| {
            "Chosen folder sits on a removable drive. Confirm explicitly to proceed.".to_string()
        }));
    }

    // Never overwrite an existing Jewel City Presenter database at destination
    let dest_db_final = dest_dir.join(DB_FILENAME);
    if dest_db_final.exists() {
        return Err(format!(
            "A Jewel City Presenter database already exists at {}. Choose an empty folder so no existing church data is overwritten.",
            dest_db_final.display()
        ));
    }

    // Verify destination is writable before touching anything
    ensure_library_subfolders(&dest_dir)?;
    let probe = dest_dir.join(".jcl_write_probe");
    fs::write(&probe, b"ok")
        .map_err(|e| format!("Destination folder is not writable ({}): {}", dest_dir.display(), e))?;
    let _ = fs::remove_file(&probe);

    // Step 1: Online SQLite Backup + Integrity Check to temporary file in destination
    let dest_db_staging = dest_dir.join(format!("{}.moving", DB_FILENAME));
    if dest_db_staging.exists() {
        let _ = fs::remove_file(&dest_db_staging);
    }
    db.backup_to(dest_db_staging.clone())?;
    let db_bytes = fs::metadata(&dest_db_staging).map(|m| m.len()).unwrap_or(0);

    // Step 2: Recursively copy media/, backups/, models/ and verify file counts & byte totals
    let mut files_copied = 1usize; // SQLite DB
    let mut bytes_copied = db_bytes;
    for sub in ["media", "backups", "models"] {
        let src_sub = current_library_dir.join(sub);
        let dst_sub = dest_dir.join(sub);
        if src_sub.is_dir() {
            let (expected_count, expected_bytes) = dir_stats(&src_sub);
            let (copied_c, copied_b) = copy_dir_recursive(&src_sub, &dst_sub)?;
            if copied_c < expected_count || copied_b < expected_bytes {
                let _ = fs::remove_file(&dest_db_staging);
                return Err(format!(
                    "Verification mismatch while copying {} ({}/{} files). Move aborted safely; original library untouched.",
                    sub, copied_c, expected_count
                ));
            }
            files_copied += copied_c;
            bytes_copied += copied_b;
        }
    }

    // Step 3: Commit staging DB -> final DB & hot-swap live SQLite handle
    fs::rename(&dest_db_staging, &dest_db_final)
        .map_err(|e| format!("Failed to finalize relocated database: {}", e))?;

    if let Err(err) = db.reopen_at(dest_db_final.clone()) {
        // Attempt rollback back to old DB so app stays healthy
        let _ = db.reopen_at(current_library_dir.join(DB_FILENAME));
        return Err(err);
    }

    // Step 4: Rewrite stored media/theme asset URLs & paths in the new DB so media keeps working seamlessly
    let replacements = build_path_replacements(current_library_dir, &dest_dir);
    let rewritten_records = db
        .rewrite_kv_replacements(&["media_assets", "themes"], &replacements)
        .unwrap_or(0);

    // Step 5: Atomically save AppData config.json pointing to the new location
    save_app_config_atomic(app_data_dir, &dest_dir, true)?;

    // Step 6: Clean up old location safely (old SQLite handle is already closed)
    let mut cleanup_errors = Vec::new();
    for name in [
        DB_FILENAME.to_string(),
        format!("{}-wal", DB_FILENAME),
        format!("{}-shm", DB_FILENAME),
    ] {
        let old_f = current_library_dir.join(&name);
        if old_f.exists() {
            if let Err(e) = fs::remove_file(&old_f) {
                cleanup_errors.push(format!("{}: {}", name, e));
            }
        }
    }
    for sub in ["media", "backups", "models"] {
        let old_sub = current_library_dir.join(sub);
        if old_sub.exists() {
            if let Err(e) = fs::remove_dir_all(&old_sub) {
                cleanup_errors.push(format!("{}/: {}", sub, e));
            }
        }
    }
    // Remove old root folder only if now completely empty
    if let Ok(mut entries) = fs::read_dir(current_library_dir) {
        if entries.next().is_none() {
            let _ = fs::remove_dir(current_library_dir);
        }
    }

    let old_files_cleaned = cleanup_errors.is_empty();
    let cleanup_note = if cleanup_errors.is_empty() {
        None
    } else {
        Some(format!(
            "Library moved and active at new path, but some old files were temporarily locked by Windows ({}). You may delete the old folder later.",
            cleanup_errors.join("; ")
        ))
    };

    let info = get_library_info(app_data_dir, &dest_dir, document_dir);

    Ok(LibraryMoveResult {
        old_path: current_library_dir.to_string_lossy().to_string(),
        new_path: dest_dir.to_string_lossy().to_string(),
        files_copied,
        bytes_copied,
        rewritten_records,
        old_files_cleaned,
        cleanup_note,
        drive,
        info,
    })
}

/// Opens a native Windows folder selection dialog offline (no extra crate required).
pub fn pick_folder_dialog(initial_dir: Option<&str>) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let init = initial_dir.unwrap_or("").replace('\'', "''");
        let ps = format!(
            "Add-Type -AssemblyName System.Windows.Forms; \
             $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; \
             $dlg.Description = 'Select Jewel City Presenter Data Library Folder'; \
             $dlg.ShowNewFolderButton = $true; \
             if ('{}' -ne '' -and (Test-Path '{}')) {{ $dlg.SelectedPath = '{}' }}; \
             if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $dlg.SelectedPath }}",
            init, init, init
        );
        let output = Command::new("powershell")
            .args(["-NoProfile", "-STA", "-Command", &ps])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to open folder picker: {}", e))?;
        let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if chosen.is_empty() {
            Ok(None)
        } else {
            Ok(Some(chosen))
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = initial_dir;
        Ok(None)
    }
}
