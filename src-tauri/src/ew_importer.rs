use crate::media_index::{
    generate_image_thumbnail, generate_video_poster_frames_batch, sanitize_id_for_filename,
    to_relative_library_path,
};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Hard scan timeout (10 minutes) so a broken path or locked DB ends in a clear error, never a hang.
pub const EW_SCAN_TIMEOUT_SECS: u64 = 600;
const MAX_RTF_BYTES_PER_SONG: usize = 2 * 1024 * 1024;
const MAX_RTF_GROUP_DEPTH: usize = 256;
const MAX_RTF_UC_SKIP: usize = 16;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwScanProgressEvent {
    pub phase: String,
    pub current_target: String,
    pub songs_found: usize,
    pub media_found: usize,
    pub presentations_found: usize,
    pub elapsed_ms: u64,
    pub message: String,
    pub log_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwSongSection {
    pub id: String,
    pub label: String,
    pub lines: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwImportedSong {
    pub id: String,
    pub title: String,
    pub author: String,
    pub copyright: String,
    pub tags: Vec<String>,
    pub sections: Vec<EwSongSection>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwParsedSongPreview {
    pub rowid: String,
    pub title: String,
    pub author: String,
    pub copyright: String,
    pub tags: Vec<String>,
    pub sections: Vec<EwSongSection>,
    pub sequence: Vec<String>,
    pub duplicate_skipped: bool,
    pub skip_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwSkippedDuplicate {
    pub title: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwMediaPreviewItem {
    pub rowid: String,
    pub title: String,
    pub kind: String, // "image" | "video"
    pub filename: String,
    pub source_path: String,
    pub extension: String,
    pub size_bytes: u64,
    pub width: i64,
    pub height: i64,
    pub exists: bool,
    pub legacy_wmv: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwPresentationPreviewItem {
    pub rowid: String,
    pub presentation_id: String,
    pub title: String,
    pub kind: String, // "pptx" | "ew_internal_db" | "ew_internal_ewpx"
    pub source_path: Option<String>,
    pub slide_count: i64,
    pub importable: bool,
    pub manual_follow_up_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwDryRunReport {
    pub source_dir: String,
    pub ew_process_running: bool,
    pub db_version: String,
    pub total_songs_in_db: usize,
    pub songs_to_import: usize,
    pub songs_duplicate_skipped: usize,
    pub song_samples: Vec<EwParsedSongPreview>,
    pub skipped_duplicates: Vec<EwSkippedDuplicate>,
    pub media_total: usize,
    pub media_images: usize,
    pub media_videos: usize,
    pub media_legacy_wmv_count: usize,
    pub media_missing_count: usize,
    pub media_items: Vec<EwMediaPreviewItem>,
    pub presentations_total: usize,
    pub presentations_pptx_importable: usize,
    pub presentations_manual_follow_up: usize,
    pub presentations: Vec<EwPresentationPreviewItem>,
    pub warnings: Vec<String>,
    pub log_path: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwImportedMediaAsset {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub kind: String,
    pub file_path: String,
    pub thumbnail_path: Option<String>,
    pub legacy_wmv: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EwExecuteImportResult {
    pub songs_imported: Vec<EwImportedSong>,
    pub songs_skipped_count: usize,
    pub media_imported_count: usize,
    pub media_copied_dir: String,
    pub media_assets: Vec<EwImportedMediaAsset>,
    pub pptx_slides_imported_count: usize,
    pub manual_follow_up_items: Vec<EwPresentationPreviewItem>,
    pub report_markdown: String,
    pub log_path: String,
}

const SLIDE_BREAK_CHAR: char = '\u{001E}';

struct ScanLogger {
    path: PathBuf,
    started_at: Instant,
}

impl ScanLogger {
    fn new(log_dir: &Path) -> Self {
        let _ = fs::create_dir_all(log_dir);
        let path = log_dir.join("easyworship_scan.log");
        Self {
            path,
            started_at: Instant::now(),
        }
    }

    fn path_str(&self) -> String {
        self.path.to_string_lossy().to_string()
    }

    fn elapsed_ms(&self) -> u64 {
        self.started_at.elapsed().as_millis() as u64
    }

    fn log(&self, line: &str) {
        let ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&self.path) {
            let _ = writeln!(file, "[{}] (+{}ms) {}", ts, self.elapsed_ms(), line);
        }
    }
}

fn emit_progress(
    app: Option<&AppHandle>,
    logger: &ScanLogger,
    phase: &str,
    current_target: &str,
    songs_found: usize,
    media_found: usize,
    presentations_found: usize,
    message: &str,
) {
    logger.log(&format!(
        "[{}] target={} songs={} media={} pres={} :: {}",
        phase, current_target, songs_found, media_found, presentations_found, message
    ));
    if let Some(handle) = app {
        let _ = handle.emit(
            "ew://scan-progress",
            EwScanProgressEvent {
                phase: phase.to_string(),
                current_target: current_target.to_string(),
                songs_found,
                media_found,
                presentations_found,
                elapsed_ms: logger.elapsed_ms(),
                message: message.to_string(),
                log_path: logger.path_str(),
            },
        );
    }
}

fn check_deadline(deadline: Instant, stage: &str, logger: &ScanLogger) -> Result<(), String> {
    if Instant::now() > deadline {
        let msg = format!(
            "EasyWorship scan timed out after {} minutes during {}. Check scan log at {}",
            EW_SCAN_TIMEOUT_SECS / 60,
            stage,
            logger.path_str()
        );
        logger.log(&format!("TIMEOUT: {}", msg));
        return Err(msg);
    }
    Ok(())
}

/// Checks whether any EasyWorship process is currently running using Windows `tasklist`
/// with `CREATE_NO_WINDOW`, null stdin, and a strict 4-second timeout so it can never hang.
pub fn is_easyworship_running() -> bool {
    #[cfg(target_os = "windows")]
    {
        for pattern in ["EasyWorship*", "EWHelper*"] {
            let mut cmd = Command::new("tasklist");
            cmd.args(["/FI", &format!("IMAGENAME eq {}", pattern), "/NH"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW);

            if let Ok(mut child) = cmd.spawn() {
                let start = Instant::now();
                let mut finished = false;
                while start.elapsed() < Duration::from_secs(4) {
                    match child.try_wait() {
                        Ok(Some(_)) => {
                            finished = true;
                            break;
                        }
                        Ok(None) => std::thread::sleep(Duration::from_millis(25)),
                        Err(_) => break,
                    }
                }
                if !finished {
                    let _ = child.kill();
                    let _ = child.wait();
                    continue;
                }
                if let Ok(output) = child.wait_with_output() {
                    let stdout = String::from_utf8_lossy(&output.stdout).to_lowercase();
                    if stdout.contains("easyworship") || stdout.contains("ewhelper") {
                        return true;
                    }
                }
            }
        }
        false
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn cp1252_char(byte: u8) -> char {
    match byte {
        0x80 => '€',
        0x82 => '‚',
        0x83 => 'ƒ',
        0x84 => '„',
        0x85 => '…',
        0x86 => '†',
        0x87 => '‡',
        0x88 => 'ˆ',
        0x89 => '‰',
        0x8a => 'Š',
        0x8b => '‹',
        0x8c => 'Œ',
        0x8e => 'Ž',
        0x91 => '‘',
        0x92 => '’',
        0x93 => '“',
        0x94 => '”',
        0x95 => '•',
        0x96 => '–',
        0x97 => '—',
        0x98 => '˜',
        0x99 => '™',
        0x9a => 'š',
        0x9b => '›',
        0x9c => 'œ',
        0x9e => 'ž',
        0x9f => 'Ÿ',
        other => other as char,
    }
}

fn is_skip_destination(word: &str) -> bool {
    matches!(
        word,
        "fonttbl"
            | "colortbl"
            | "stylesheet"
            | "info"
            | "pict"
            | "object"
            | "header"
            | "footer"
            | "headerl"
            | "headerr"
            | "headerf"
            | "footerl"
            | "footerr"
            | "footerf"
            | "listtable"
            | "listoverridetable"
            | "revtbl"
            | "rsidtbl"
            | "generator"
            | "xmlnstbl"
            | "mmathPr"
            | "fldinst"
            | "datafield"
    )
}

/// Verified EasyWorship 6/7 RTF decoder with strict monotonic index advancement,
/// bounded iteration ceiling, stack-depth cap, and `\uc` cap so malformed RTF
/// can NEVER loop infinitely.
pub fn decode_ew7_rtf(rtf: &str) -> String {
    let trimmed = rtf.trim_start();
    if trimmed.is_empty() {
        return String::new();
    }
    if !trimmed.starts_with("{\\rtf") {
        return rtf.replace("\r\n", "\n").trim().to_string();
    }

    let raw_bytes = rtf.as_bytes();
    let len = raw_bytes.len().min(MAX_RTF_BYTES_PER_SONG);
    let bytes = &raw_bytes[..len];

    let mut i = 0usize;
    let mut out = String::with_capacity((len / 4).min(65_536));
    let mut stack: Vec<(bool, usize)> = vec![(false, 1)]; // (skip, uc_count)

    let max_steps = len.saturating_mul(2).saturating_add(16);
    let mut steps = 0usize;

    while i < len {
        steps += 1;
        if steps > max_steps {
            break;
        }
        let prev_i = i;
        let b = bytes[i];
        match b {
            b'{' => {
                let top = *stack.last().unwrap_or(&(false, 1));
                if stack.len() < MAX_RTF_GROUP_DEPTH {
                    stack.push(top);
                }
                i += 1;
            }
            b'}' => {
                if stack.len() > 1 {
                    stack.pop();
                }
                i += 1;
            }
            b'\r' | b'\n' => {
                i += 1;
            }
            b'\\' => {
                i += 1;
                if i >= len {
                    break;
                }
                let next = bytes[i];
                let skip = stack.last().map(|s| s.0).unwrap_or(false);
                match next {
                    b'*' => {
                        if let Some(top) = stack.last_mut() {
                            top.0 = true;
                        }
                        i += 1;
                    }
                    b'\\' | b'{' | b'}' => {
                        if !skip {
                            out.push(next as char);
                        }
                        i += 1;
                    }
                    b'~' => {
                        if !skip {
                            out.push(' ');
                        }
                        i += 1;
                    }
                    b'_' => {
                        if !skip {
                            out.push('-');
                        }
                        i += 1;
                    }
                    b'-' => {
                        i += 1;
                    }
                    b'\r' | b'\n' => {
                        if !skip {
                            out.push('\n');
                        }
                        i += 1;
                    }
                    b'\'' => {
                        if i + 2 < len {
                            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                                if let Ok(code) = u8::from_str_radix(hex_str, 16) {
                                    if !skip {
                                        out.push(cp1252_char(code));
                                    }
                                }
                            }
                            i += 3;
                        } else {
                            i = len;
                        }
                    }
                    c if c.is_ascii_alphabetic() => {
                        let w_start = i;
                        while i < len && bytes[i].is_ascii_alphabetic() {
                            i += 1;
                        }
                        let word = std::str::from_utf8(&bytes[w_start..i]).unwrap_or("");
                        let p_start = i;
                        if i < len && (bytes[i] == b'-' || bytes[i].is_ascii_digit()) {
                            if bytes[i] == b'-' {
                                i += 1;
                            }
                            while i < len && bytes[i].is_ascii_digit() {
                                i += 1;
                            }
                        }
                        let param_str = std::str::from_utf8(&bytes[p_start..i]).unwrap_or("");
                        if i < len && bytes[i] == b' ' {
                            i += 1;
                        }

                        if is_skip_destination(word) {
                            if let Some(top) = stack.last_mut() {
                                top.0 = true;
                            }
                        } else if !skip {
                            match word {
                                "uc" => {
                                    if let Ok(n) = param_str.parse::<usize>() {
                                        if let Some(top) = stack.last_mut() {
                                            top.1 = n.min(MAX_RTF_UC_SKIP);
                                        }
                                    }
                                }
                                "u" => {
                                    if let Ok(mut code) = param_str.parse::<i32>() {
                                        if code < 0 {
                                            code += 65536;
                                        }
                                        if let Some(ch) = char::from_u32(code as u32) {
                                            out.push(ch);
                                        }
                                        let mut to_skip = stack
                                            .last()
                                            .map(|s| s.1.min(MAX_RTF_UC_SKIP))
                                            .unwrap_or(1);
                                        while to_skip > 0 && i < len {
                                            if bytes[i] == b'\\'
                                                && i + 1 < len
                                                && bytes[i + 1] == b'\''
                                            {
                                                i = (i + 4).min(len);
                                            } else if bytes[i] == b'{' || bytes[i] == b'}' {
                                                break;
                                            } else {
                                                i += 1;
                                            }
                                            to_skip -= 1;
                                        }
                                    }
                                }
                                "sdslidemarker" | "page" => {
                                    out.push('\n');
                                    out.push(SLIDE_BREAK_CHAR);
                                    out.push('\n');
                                }
                                "par" | "line" => out.push('\n'),
                                "tab" => out.push(' '),
                                "emdash" => out.push('—'),
                                "endash" => out.push('–'),
                                "lquote" => out.push('‘'),
                                "rquote" => out.push('’'),
                                "ldblquote" => out.push('“'),
                                "rdblquote" => out.push('”'),
                                _ => {}
                            }
                        }
                    }
                    _ => {
                        i += 1;
                    }
                }
            }
            _ => {
                let skip = stack.last().map(|s| s.0).unwrap_or(false);
                if !skip {
                    out.push(b as char);
                }
                i += 1;
            }
        }

        // Strict monotonic progress invariant: never allow the byte index to stall
        if i <= prev_i {
            i = prev_i.saturating_add(1);
        }
    }

    out
}

fn is_section_header(line: &str) -> bool {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        regex::Regex::new(
            r"(?i)^(verse|chorus|pre-?chorus|bridge|tag|ending|outro|intro|vamp|hook|refrain|interlude|coda|turnaround|channel|part|slide|stanza)(\s+\d+[a-z]?|\s+[a-z])?(\s*\(.*\))?\s*:?$",
        )
        .expect("valid regex")
    });
    re.is_match(line.trim())
}

fn normalize_label(raw: &str) -> String {
    raw.trim()
        .trim_end_matches(':')
        .split_whitespace()
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => {
                    first.to_uppercase().collect::<String>() + &chars.as_str().to_lowercase()
                }
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn normalize_title_key(title: &str) -> String {
    title
        .trim()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn parse_ew7_lyrics(rtf: &str, song_key: &str) -> (Vec<EwSongSection>, Vec<String>) {
    let decoded = decode_ew7_rtf(rtf);
    if decoded.trim().is_empty() {
        return (Vec::new(), Vec::new());
    }

    let mut raw_chunks: Vec<Vec<String>> = Vec::new();
    for slide_part in decoded.split(SLIDE_BREAK_CHAR) {
        let mut current: Vec<String> = Vec::new();
        for raw_line in slide_part.lines() {
            let clean = raw_line.split_whitespace().collect::<Vec<_>>().join(" ");
            if clean.is_empty() {
                if !current.is_empty() {
                    raw_chunks.push(std::mem::take(&mut current));
                }
            } else {
                current.push(clean);
            }
        }
        if !current.is_empty() {
            raw_chunks.push(current);
        }
    }

    let mut sections: Vec<EwSongSection> = Vec::new();
    let mut pending_header: Option<String> = None;
    let mut auto_verse_num = 1usize;

    for lines in raw_chunks {
        if lines.len() == 1 && is_section_header(&lines[0]) {
            pending_header = Some(normalize_label(&lines[0]));
            continue;
        }

        let mut label = pending_header.take();
        let body_lines = if lines.len() > 1 && is_section_header(&lines[0]) {
            label = Some(normalize_label(&lines[0]));
            &lines[1..]
        } else {
            &lines[..]
        };

        let body = body_lines.join("\n");
        if body.trim().is_empty() {
            continue;
        }

        let final_label = label.unwrap_or_else(|| {
            let l = format!("Verse {}", auto_verse_num);
            auto_verse_num += 1;
            l
        });

        sections.push(EwSongSection {
            id: format!("{}-s-{}", song_key, sections.len() + 1),
            label: final_label,
            lines: body,
        });
    }

    let seq = sections.iter().map(|s| s.label.clone()).collect();
    (sections, seq)
}

/// Strictly read-only SQLite open with 5-second busy timeout and `query_only = ON`.
/// Never modifies EasyWorship database files or hangs indefinitely on a locked file.
fn open_ro(path: &Path) -> Result<Connection, String> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(path, flags)
        .map_err(|e| format!("Failed to open {} read-only: {}", path.display(), e))?;
    let _ = conn.busy_timeout(Duration::from_secs(5));
    let _ = conn.execute_batch("PRAGMA query_only = ON;");
    Ok(conn)
}

fn summarize_dir_entries(dir: &Path, limit: usize) -> String {
    match fs::read_dir(dir) {
        Ok(entries) => {
            let mut names: Vec<String> = entries
                .flatten()
                .map(|e| {
                    let is_d = e.path().is_dir();
                    let n = e.file_name().to_string_lossy().to_string();
                    if is_d { format!("{}\\", n) } else { n }
                })
                .collect();
            names.sort();
            if names.is_empty() {
                "(empty folder)".to_string()
            } else if names.len() > limit {
                format!(
                    "{}, ... (+{} more)",
                    names[..limit].join(", "),
                    names.len() - limit
                )
            } else {
                names.join(", ")
            }
        }
        Err(e) => format!("(unreadable: {})", e),
    }
}

/// Validates EasyWorship 7.4 folder layout BEFORE opening any SQLite DB.
/// Returns `(resolved_profile_root, resolved_data_dir)` or a clear diagnostic error
/// naming expected vs actual contents.
fn validate_and_resolve_ew_layout(source_dir: &Path) -> Result<(PathBuf, PathBuf), String> {
    if !source_dir.exists() {
        return Err(format!(
            "EasyWorship folder not found: '{}'. Expected an EasyWorship 7.4 profile folder containing v6.1\\Databases\\Data\\Songs.db (for example, C:\\Users\\Public\\Documents\\Softouch\\Easyworship\\JCC).",
            source_dir.display()
        ));
    }
    if !source_dir.is_dir() {
        return Err(format!(
            "Path '{}' is a file, not a folder. Expected an EasyWorship 7.4 profile directory containing v6.1\\Databases\\Data\\Songs.db.",
            source_dir.display()
        ));
    }

    let v61_data = source_dir.join("v6.1").join("Databases").join("Data");
    if v61_data.join("Songs.db").is_file() {
        return Ok((source_dir.to_path_buf(), v61_data));
    }

    // User may have selected v6.1\Databases\Data directly
    if source_dir.join("Songs.db").is_file() {
        let profile_root = source_dir
            .parent()
            .and_then(|p| p.parent())
            .and_then(|p| p.parent())
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| source_dir.to_path_buf());
        return Ok((profile_root, source_dir.to_path_buf()));
    }

    // Diagnose what IS present so the operator immediately sees what went wrong
    let found_top = summarize_dir_entries(source_dir, 12);
    let has_legacy_ew2009 = source_dir
        .join("Databases")
        .join("Data")
        .join("Songs.DB")
        .is_file();

    let extra_hint = if has_legacy_ew2009 {
        " Found legacy EasyWorship 2009 Paradox files in Databases\\Data\\, but no EasyWorship 7 SQLite database at v6.1\\Databases\\Data\\Songs.db."
    } else if source_dir.join("v6.1").is_dir() {
        " Found v6.1\\ folder, but v6.1\\Databases\\Data\\Songs.db is missing."
    } else {
        ""
    };

    Err(format!(
        "Folder '{}' does not match EasyWorship 7.4 database layout. Expected: v6.1\\Databases\\Data\\Songs.db (and SongWords.db / Media.db / Presentations.db). Found in folder: [{}].{}",
        source_dir.display(),
        found_top,
        extra_hint
    ))
}

struct ParsedLibrarySnapshot {
    db_version: String,
    all_songs: Vec<EwParsedSongPreview>,
    skipped_duplicates: Vec<EwSkippedDuplicate>,
    media_items: Vec<EwMediaPreviewItem>,
    presentations: Vec<EwPresentationPreviewItem>,
    warnings: Vec<String>,
}

/// Strictly read-only inspection of EasyWorship 7.4 databases with live progress streaming,
/// step-by-step logging, and hard timeout enforcement. Never copies media or launches PowerPoint.
fn inspect_ew_library(
    source_dir: &Path,
    existing_song_titles: &[String],
    app: Option<&AppHandle>,
    logger: &ScanLogger,
    deadline: Instant,
) -> Result<ParsedLibrarySnapshot, String> {
    emit_progress(
        app,
        logger,
        "validating",
        &source_dir.to_string_lossy(),
        0,
        0,
        0,
        "Validating EasyWorship 7.4 folder layout...",
    );

    let (profile_root, data_dir) = validate_and_resolve_ew_layout(source_dir)?;
    check_deadline(deadline, "folder validation", logger)?;

    let version_file = data_dir.join("version.dat");
    let db_version = fs::read_to_string(&version_file)
        .map(|s| {
            s.lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty())
                .collect::<Vec<_>>()
                .join(" / ")
        })
        .unwrap_or_else(|_| "EasyWorship 7".to_string());

    logger.log(&format!(
        "Validated layout: profile_root={} data_dir={} db_version={}",
        profile_root.display(),
        data_dir.display(),
        db_version
    ));

    let mut warnings = Vec::new();
    let mut existing_keys: HashSet<String> = existing_song_titles
        .iter()
        .map(|t| normalize_title_key(t))
        .collect();
    let mut seen_in_ew: HashSet<String> = HashSet::new();

    // 1. Read SongWords.db into song_id -> rtf map
    let mut words_map: HashMap<i64, String> = HashMap::new();
    let words_path = data_dir.join("SongWords.db");
    if words_path.is_file() {
        emit_progress(
            app,
            logger,
            "songs",
            &words_path.to_string_lossy(),
            0,
            0,
            0,
            "Reading SongWords.db (read-only)...",
        );
        let wdb = open_ro(&words_path)?;
        let mut stmt = wdb
            .prepare("SELECT song_id, words FROM word")
            .map_err(|e| format!("SongWords.db query error: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let song_id: i64 = row.get(0)?;
                let words: Option<String> = row.get(1)?;
                Ok((song_id, words.unwrap_or_default()))
            })
            .map_err(|e| format!("SongWords.db row error: {}", e))?;
        for r in rows.flatten() {
            words_map.insert(r.0, r.1);
            if words_map.len() % 200 == 0 {
                check_deadline(deadline, "reading SongWords.db", logger)?;
            }
        }
        logger.log(&format!("Loaded {} lyric records from SongWords.db", words_map.len()));
    } else {
        warnings.push("SongWords.db not found — songs will have empty lyrics.".to_string());
        logger.log("WARNING: SongWords.db not found");
    }

    // 2. Read Songs.db (avoiding UTF8_U_CI collation filters in SQL)
    let songs_db_path = data_dir.join("Songs.db");
    emit_progress(
        app,
        logger,
        "songs",
        &songs_db_path.to_string_lossy(),
        0,
        0,
        0,
        "Scanning Songs.db & parsing RTF lyrics...",
    );

    let sdb = open_ro(&songs_db_path)?;
    let mut s_stmt = sdb
        .prepare("SELECT rowid, title, author, copyright, tags FROM song")
        .map_err(|e| format!("Songs.db query error: {}", e))?;
    let s_rows = s_stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                row.get::<_, Option<String>>(4)?.unwrap_or_default(),
            ))
        })
        .map_err(|e| format!("Songs.db row error: {}", e))?;

    let mut all_songs = Vec::new();
    let mut skipped_duplicates = Vec::new();

    for r in s_rows.flatten() {
        let (rowid, raw_title, raw_author, raw_copyright, raw_tags) = r;
        let title = raw_title.trim().to_string();
        if title.is_empty() {
            continue;
        }
        let key = normalize_title_key(&title);
        let rtf = words_map.get(&rowid).map(|s| s.as_str()).unwrap_or("");
        let (sections, sequence) = parse_ew7_lyrics(rtf, &format!("ew-{}", rowid));

        let mut tags: Vec<String> = raw_tags
            .split(',')
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();
        tags.push("easyworship-import".to_string());

        let (duplicate_skipped, skip_reason) = if existing_keys.contains(&key) {
            let reason = "Already exists in Jewel City Presenter song library".to_string();
            skipped_duplicates.push(EwSkippedDuplicate {
                title: title.clone(),
                reason: reason.clone(),
            });
            (true, Some(reason))
        } else if seen_in_ew.contains(&key) {
            let reason = "Duplicate title inside EasyWorship Songs.db".to_string();
            skipped_duplicates.push(EwSkippedDuplicate {
                title: title.clone(),
                reason: reason.clone(),
            });
            (true, Some(reason))
        } else {
            seen_in_ew.insert(key.clone());
            existing_keys.insert(key);
            (false, None)
        };

        all_songs.push(EwParsedSongPreview {
            rowid: rowid.to_string(),
            title,
            author: if raw_author.trim().is_empty() {
                "Unknown".to_string()
            } else {
                raw_author.trim().to_string()
            },
            copyright: if raw_copyright.trim().is_empty() {
                "EasyWorship Import".to_string()
            } else {
                raw_copyright.trim().to_string()
            },
            tags,
            sections,
            sequence,
            duplicate_skipped,
            skip_reason,
        });

        if all_songs.len() % 50 == 0 {
            check_deadline(deadline, "parsing Songs.db", logger)?;
            emit_progress(
                app,
                logger,
                "songs",
                &songs_db_path.to_string_lossy(),
                all_songs.len(),
                0,
                0,
                &format!("Parsed {} songs from Songs.db...", all_songs.len()),
            );
        }
    }

    emit_progress(
        app,
        logger,
        "songs",
        &songs_db_path.to_string_lossy(),
        all_songs.len(),
        0,
        0,
        &format!(
            "Finished Songs.db: {} total ({} duplicates skipped).",
            all_songs.len(),
            skipped_duplicates.len()
        ),
    );

    // 3. Read Media.db (strictly read-only stat check; NO copying or thumbnails during dry-run)
    let mut media_items = Vec::new();
    let media_db_path = data_dir.join("Media.db");
    if media_db_path.is_file() {
        emit_progress(
            app,
            logger,
            "media",
            &media_db_path.to_string_lossy(),
            all_songs.len(),
            0,
            0,
            "Scanning Media.db & verifying media files (read-only)...",
        );
        let mdb = open_ro(&media_db_path)?;
        let mut m_stmt = mdb
            .prepare("SELECT rowid, media_type, title, path, filename, filesize, width, height FROM media")
            .map_err(|e| format!("Media.db query error: {}", e))?;
        let m_rows = m_stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Option<i64>>(1)?.unwrap_or(2),
                    row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    row.get::<_, Option<i64>>(5)?.unwrap_or(0),
                    row.get::<_, Option<i64>>(6)?.unwrap_or(0),
                    row.get::<_, Option<i64>>(7)?.unwrap_or(0),
                ))
            })
            .map_err(|e| format!("Media.db row error: {}", e))?;

        for r in m_rows.flatten() {
            let (rowid, mtype, title, mpath, filename, filesize, width, height) = r;
            let kind = if mtype == 1 { "video" } else { "image" }.to_string();
            let resolved = if mpath == "<images>" {
                profile_root.join("Resources").join("Images").join(&filename)
            } else if mpath == "<videos>" {
                profile_root.join("Resources").join("Videos").join(&filename)
            } else if !mpath.is_empty() {
                PathBuf::from(&mpath).join(&filename)
            } else {
                profile_root.join("Resources").join(&filename)
            };

            let ext = resolved
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
                .unwrap_or_default();
            let exists = resolved.exists();
            let actual_size = fs::metadata(&resolved)
                .map(|m| m.len())
                .unwrap_or(filesize.max(0) as u64);

            media_items.push(EwMediaPreviewItem {
                rowid: rowid.to_string(),
                title: if title.trim().is_empty() {
                    filename.clone()
                } else {
                    title.trim().to_string()
                },
                kind,
                filename,
                source_path: resolved.to_string_lossy().to_string(),
                legacy_wmv: ext == ".wmv",
                extension: ext,
                size_bytes: actual_size,
                width,
                height,
                exists,
            });

            if media_items.len() % 20 == 0 {
                check_deadline(deadline, "scanning Media.db", logger)?;
                emit_progress(
                    app,
                    logger,
                    "media",
                    &media_db_path.to_string_lossy(),
                    all_songs.len(),
                    media_items.len(),
                    0,
                    &format!("Checked {} media entries...", media_items.len()),
                );
            }
        }
    } else {
        warnings.push("Media.db not found — skipping media index.".to_string());
        logger.log("WARNING: Media.db not found");
    }

    // 4. Read Presentations.db + slide counts from PresentationLayouts.db (strictly read-only; NO PowerPoint COM)
    let mut slide_counts: HashMap<i64, i64> = HashMap::new();
    let layouts_path = data_dir.join("PresentationLayouts.db");
    if layouts_path.is_file() {
        if let Ok(ldb) = open_ro(&layouts_path) {
            if let Ok(mut stmt) =
                ldb.prepare("SELECT presentation_id, COUNT(*) FROM slide GROUP BY presentation_id")
            {
                if let Ok(rows) =
                    stmt.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)))
                {
                    for r in rows.flatten() {
                        slide_counts.insert(r.0, r.1);
                    }
                }
            }
        }
    }

    let mut presentations = Vec::new();
    let pres_db_path = data_dir.join("Presentations.db");
    if pres_db_path.is_file() {
        emit_progress(
            app,
            logger,
            "presentations",
            &pres_db_path.to_string_lossy(),
            all_songs.len(),
            media_items.len(),
            0,
            "Scanning Presentations.db (read-only)...",
        );
        let pdb = open_ro(&pres_db_path)?;
        let mut p_stmt = pdb
            .prepare("SELECT rowid, presentation_id, title, path, filename FROM file_item")
            .map_err(|e| format!("Presentations.db query error: {}", e))?;
        let p_rows = p_stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Option<i64>>(1)?.unwrap_or(0),
                    row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(4)?.unwrap_or_default(),
                ))
            })
            .map_err(|e| format!("Presentations.db row error: {}", e))?;

        for r in p_rows.flatten() {
            check_deadline(deadline, "scanning Presentations.db", logger)?;
            let (rowid, pres_id, title, ppath, filename) = r;
            let lower = filename.to_lowercase();
            let resolved_opt = if filename.is_empty() {
                None
            } else if ppath == "<presentations>" {
                Some(profile_root.join("Resources").join("Presentations").join(&filename))
            } else if !ppath.is_empty() {
                Some(PathBuf::from(&ppath).join(&filename))
            } else {
                None
            };

            let is_pptx = lower.ends_with(".pptx")
                && resolved_opt.as_ref().map(|p| p.exists()).unwrap_or(false);
            let is_ewpx = lower.ends_with(".ewpx");
            let slide_count = *slide_counts.get(&pres_id).unwrap_or(&0);

            presentations.push(EwPresentationPreviewItem {
                rowid: rowid.to_string(),
                presentation_id: pres_id.to_string(),
                title: if title.trim().is_empty() {
                    filename.clone()
                } else {
                    title.trim().to_string()
                },
                kind: if is_pptx {
                    "pptx"
                } else if is_ewpx {
                    "ew_internal_ewpx"
                } else {
                    "ew_internal_db"
                }
                .to_string(),
                source_path: resolved_opt.map(|p| p.to_string_lossy().to_string()),
                slide_count,
                importable: is_pptx,
                manual_follow_up_reason: if is_pptx {
                    None
                } else if is_ewpx {
                    Some("EasyWorship internal .ewpx package (no original .pptx present)".to_string())
                } else {
                    Some("EasyWorship database-internal presentation (no original .pptx present)".to_string())
                },
            });
        }
    }

    // Also scan Resources/Presentations for standalone .pptx files not listed in Presentations.db
    let pres_res_dir = profile_root.join("Resources").join("Presentations");
    if pres_res_dir.is_dir() {
        if let Ok(entries) = fs::read_dir(&pres_res_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.extension()
                    .map(|e| e.to_string_lossy().eq_ignore_ascii_case("pptx"))
                    .unwrap_or(false)
                {
                    let p_str = p.to_string_lossy().to_string();
                    if !presentations
                        .iter()
                        .any(|x| x.source_path.as_deref() == Some(&p_str))
                    {
                        presentations.push(EwPresentationPreviewItem {
                            rowid: format!("fs-{}", presentations.len() + 1),
                            presentation_id: "0".to_string(),
                            title: p
                                .file_stem()
                                .map(|s| s.to_string_lossy().to_string())
                                .unwrap_or_else(|| "Presentation".to_string()),
                            kind: "pptx".to_string(),
                            source_path: Some(p_str),
                            slide_count: 0,
                            importable: true,
                            manual_follow_up_reason: None,
                        });
                    }
                }
            }
        }
    }

    emit_progress(
        app,
        logger,
        "done",
        &data_dir.to_string_lossy(),
        all_songs.len(),
        media_items.len(),
        presentations.len(),
        &format!(
            "Scan complete: {} songs, {} media, {} presentations.",
            all_songs.len(),
            media_items.len(),
            presentations.len()
        ),
    );

    Ok(ParsedLibrarySnapshot {
        db_version,
        all_songs,
        skipped_duplicates,
        media_items,
        presentations,
        warnings,
    })
}

pub fn run_ew_dry_run(
    app: &AppHandle,
    library_dir: &Path,
    source_dir_str: &str,
    existing_song_titles: &[String],
) -> Result<EwDryRunReport, String> {
    let log_dir = library_dir.join("logs");
    let logger = ScanLogger::new(&log_dir);
    let deadline = Instant::now() + Duration::from_secs(EW_SCAN_TIMEOUT_SECS);
    let source_dir = PathBuf::from(source_dir_str.trim());

    logger.log(&format!("=== START DRY-RUN SCAN source={} ===", source_dir.display()));

    // Validate folder layout FIRST before process check / SQLite opens
    let snap = match inspect_ew_library(&source_dir, existing_song_titles, Some(app), &logger, deadline) {
        Ok(s) => s,
        Err(err) => {
            emit_progress(
                Some(app),
                &logger,
                "error",
                &source_dir.to_string_lossy(),
                0,
                0,
                0,
                &err,
            );
            return Err(format!("{} (Scan log: {})", err, logger.path_str()));
        }
    };

    emit_progress(
        Some(app),
        &logger,
        "process_check",
        "EasyWorship process guard",
        snap.all_songs.len(),
        snap.media_items.len(),
        snap.presentations.len(),
        "Checking whether EasyWorship is closed...",
    );
    let ew_running = is_easyworship_running();
    logger.log(&format!("Process check: ew_running={}", ew_running));

    let songs_to_import = snap.all_songs.iter().filter(|s| !s.duplicate_skipped).count();
    let media_images = snap.media_items.iter().filter(|m| m.kind == "image").count();
    let media_videos = snap.media_items.iter().filter(|m| m.kind == "video").count();
    let media_legacy_wmv_count = snap.media_items.iter().filter(|m| m.legacy_wmv).count();
    let media_missing_count = snap.media_items.iter().filter(|m| !m.exists).count();
    let presentations_pptx_importable = snap.presentations.iter().filter(|p| p.importable).count();
    let presentations_manual_follow_up = snap.presentations.iter().filter(|p| !p.importable).count();

    let mut song_samples: Vec<EwParsedSongPreview> = snap.all_songs.iter().take(12).cloned().collect();
    if snap.all_songs.len() > 15 {
        for s in snap.all_songs.iter().skip(snap.all_songs.len() - 3) {
            song_samples.push(s.clone());
        }
    }

    let mut warnings = snap.warnings;
    if ew_running {
        warnings.push(
            "EasyWorship is currently running. Close EasyWorship before executing the import."
                .to_string(),
        );
    }
    if media_legacy_wmv_count > 0 {
        warnings.push(format!(
            "{} legacy .wmv videos found; they will be copied and indexed, and flagged for optional MP4 conversion.",
            media_legacy_wmv_count
        ));
    }

    let elapsed_ms = logger.elapsed_ms();
    logger.log(&format!(
        "=== DRY-RUN COMPLETE in {}ms: songs={} (ready={}, dup={}) media={} pres={} ===",
        elapsed_ms,
        snap.all_songs.len(),
        songs_to_import,
        snap.skipped_duplicates.len(),
        snap.media_items.len(),
        snap.presentations.len()
    ));

    Ok(EwDryRunReport {
        source_dir: source_dir.to_string_lossy().to_string(),
        ew_process_running: ew_running,
        db_version: snap.db_version,
        total_songs_in_db: snap.all_songs.len(),
        songs_to_import,
        songs_duplicate_skipped: snap.skipped_duplicates.len(),
        song_samples,
        skipped_duplicates: snap.skipped_duplicates,
        media_total: snap.media_items.len(),
        media_images,
        media_videos,
        media_legacy_wmv_count,
        media_missing_count,
        media_items: snap.media_items,
        presentations_total: snap.presentations.len(),
        presentations_pptx_importable,
        presentations_manual_follow_up,
        presentations: snap.presentations,
        warnings,
        log_path: logger.path_str(),
        elapsed_ms,
    })
}

fn build_report_md(
    source_dir: &str,
    db_version: &str,
    songs_imported: usize,
    songs_skipped: usize,
    media_imported: usize,
    pptx_slides: usize,
    manual_items: &[EwPresentationPreviewItem],
    wmv_items: &[EwMediaPreviewItem],
) -> String {
    let mut md = format!(
        "# Jewel City Presenter — EasyWorship 7 Migration Report\n\n- **Source:** `{}`\n- **DB Version:** `{}`\n- **Songs Imported:** {}\n- **Songs Skipped (Duplicate Title):** {}\n- **Media Copied & Indexed:** {}\n- **PPTX Slides Rendered:** {}\n- **Manual Follow-Up Presentations:** {}\n- **Bible Texts:** Intentionally not extracted from EasyWorship (Jewel City Presenter uses its own 18-translation scripture store).\n\n## Manual Follow-Up Presentations ({})\n\n| # | Title | Format | Slides | Notes |\n| --- | --- | --- | --- | --- |\n",
        source_dir,
        db_version,
        songs_imported,
        songs_skipped,
        media_imported,
        pptx_slides,
        manual_items.len(),
        manual_items.len()
    );

    for (idx, p) in manual_items.iter().enumerate() {
        md.push_str(&format!(
            "| {} | {} | {} | {} | {} |\n",
            idx + 1,
            p.title.replace('|', "/"),
            p.kind,
            p.slide_count,
            p.manual_follow_up_reason.as_deref().unwrap_or("Manual follow-up")
        ));
    }

    if !wmv_items.is_empty() {
        md.push_str(&format!("\n## Legacy WMV Videos ({})\n", wmv_items.len()));
        for w in wmv_items {
            md.push_str(&format!(
                "- `{}` — copied & indexed; recommend converting to H.264 `.mp4` for native WebView2 playback.\n",
                w.filename
            ));
        }
    }

    md
}

pub fn execute_ew_import(
    app: &AppHandle,
    source_dir_str: &str,
    library_dir: &Path,
    existing_song_titles: &[String],
    import_songs: bool,
    import_media: bool,
    import_presentations: bool,
) -> Result<EwExecuteImportResult, String> {
    let log_dir = library_dir.join("logs");
    let logger = ScanLogger::new(&log_dir);
    let deadline = Instant::now() + Duration::from_secs(EW_SCAN_TIMEOUT_SECS);
    logger.log(&format!("=== START REAL IMPORT source={} ===", source_dir_str));

    if is_easyworship_running() {
        let msg = "EasyWorship is currently open. Please close EasyWorship completely and retry.".to_string();
        logger.log(&format!("ABORT: {}", msg));
        return Err(msg);
    }

    let source_dir = PathBuf::from(source_dir_str.trim());
    let snap = inspect_ew_library(&source_dir, existing_song_titles, Some(app), &logger, deadline)?;
    let now = chrono::Utc::now().to_rfc3339();

    let mut songs_imported = Vec::new();
    if import_songs {
        for s in &snap.all_songs {
            if s.duplicate_skipped {
                continue;
            }
            songs_imported.push(EwImportedSong {
                id: format!("ew-song-{}", s.rowid),
                title: s.title.clone(),
                author: s.author.clone(),
                copyright: s.copyright.clone(),
                tags: s.tags.clone(),
                sections: s.sections.clone(),
                updated_at: now.clone(),
            });
        }
    }

    let media_dest_root = library_dir.join("media").join("ew_import");
    let images_dest = media_dest_root.join("images");
    let videos_dest = media_dest_root.join("videos");
    let thumbs_dest = library_dir.join("media").join("thumbnails");

    let mut media_assets = Vec::new();
    let mut video_poster_jobs: Vec<(usize, PathBuf, PathBuf, String)> = Vec::new();
    if import_media {
        fs::create_dir_all(&images_dest).map_err(|e| e.to_string())?;
        fs::create_dir_all(&videos_dest).map_err(|e| e.to_string())?;
        fs::create_dir_all(&thumbs_dest).map_err(|e| e.to_string())?;

        let poster_dir = source_dir.join("v6.1").join("Datacache").join("Posterframes");

        for (idx, m) in snap.media_items.iter().enumerate() {
            check_deadline(deadline, "copying media", &logger)?;
            if !m.exists {
                continue;
            }
            let src = PathBuf::from(&m.source_path);
            let target_dir = if m.kind == "video" { &videos_dest } else { &images_dest };
            let dest_path = target_dir.join(&m.filename);
            if !dest_path.exists() {
                let _ = fs::copy(&src, &dest_path);
            }

            let asset_id = format!("ew-media-{}", m.rowid);
            let rel_file_path = to_relative_library_path(library_dir, &dest_path.to_string_lossy())
                .unwrap_or_else(|| {
                    if m.kind == "video" {
                        format!("media/ew_import/videos/{}", m.filename)
                    } else {
                        format!("media/ew_import/images/{}", m.filename)
                    }
                });

            let thumb_filename = format!("{}.jpg", sanitize_id_for_filename(&asset_id));
            let thumb_abs = thumbs_dest.join(&thumb_filename);
            let thumb_rel = format!("media/thumbnails/{}", thumb_filename);

            let mut thumb_path = None;
            if m.kind == "image" {
                if thumb_abs.is_file() || generate_image_thumbnail(&dest_path, &thumb_abs) {
                    thumb_path = Some(thumb_rel.clone());
                }
            } else {
                // First try EasyWorship's Posterframes cache, converting/copying into media/thumbnails/
                if poster_dir.exists() {
                    let stem = src
                        .file_stem()
                        .map(|s| s.to_string_lossy().to_lowercase())
                        .unwrap_or_default();
                    if let Ok(entries) = fs::read_dir(&poster_dir) {
                        for e in entries.flatten() {
                            let name = e.file_name().to_string_lossy().to_lowercase();
                            if !stem.is_empty() && name.contains(&stem) {
                                if generate_image_thumbnail(&e.path(), &thumb_abs)
                                    || fs::copy(e.path(), &thumb_abs).is_ok()
                                {
                                    thumb_path = Some(thumb_rel.clone());
                                    break;
                                }
                            }
                        }
                    }
                }
                if thumb_path.is_none() {
                    video_poster_jobs.push((
                        media_assets.len(),
                        dest_path.clone(),
                        thumb_abs,
                        thumb_rel,
                    ));
                }
            }

            media_assets.push(EwImportedMediaAsset {
                id: asset_id,
                name: m.title.clone(),
                folder: if m.kind == "video" {
                    "EasyWorship Videos".to_string()
                } else {
                    "EasyWorship Images".to_string()
                },
                kind: m.kind.clone(),
                file_path: rel_file_path,
                thumbnail_path: thumb_path,
                legacy_wmv: m.legacy_wmv,
            });

            if (idx + 1) % 10 == 0 || idx + 1 == snap.media_items.len() {
                emit_progress(
                    Some(app),
                    &logger,
                    "copying_media",
                    &m.filename,
                    songs_imported.len(),
                    media_assets.len(),
                    snap.presentations.len(),
                    &format!(
                        "Copied & thumbnailed {}/{} media files...",
                        idx + 1,
                        snap.media_items.len()
                    ),
                );
            }
        }

        // Batch-extract poster frames for all videos that didn't match an EW poster cache entry
        if !video_poster_jobs.is_empty() {
            let pairs: Vec<(PathBuf, PathBuf)> = video_poster_jobs
                .iter()
                .map(|(_, s, d, _)| (s.clone(), d.clone()))
                .collect();
            let _ = generate_video_poster_frames_batch(&pairs);
            for (asset_idx, _, dst, thumb_rel) in video_poster_jobs {
                if dst.is_file() {
                    if let Some(asset) = media_assets.get_mut(asset_idx) {
                        asset.thumbnail_path = Some(thumb_rel);
                    }
                }
            }
        }
    }

    #[allow(unused_mut)]
    let mut pptx_slides_imported_count = 0usize;
    let mut manual_follow_up_items = Vec::new();
    let pres_dest = media_dest_root.join("presentations");

    for p in &snap.presentations {
        check_deadline(deadline, "processing presentations", &logger)?;
        if !p.importable {
            manual_follow_up_items.push(p.clone());
            continue;
        }
        if import_presentations {
            if let Some(ref src_str) = p.source_path {
                let _ = fs::create_dir_all(&pres_dest);
                let out_slide_dir = pres_dest.join(format!("pres-{}", p.rowid));
                let _ = fs::create_dir_all(&out_slide_dir);

                #[cfg(target_os = "windows")]
                {
                    let ps_script = format!(
                        "$ppt = New-Object -ComObject PowerPoint.Application; $doc = $ppt.Presentations.Open('{}', $true, $false, $false); $doc.Export('{}', 'PNG', 1920, 1080); $doc.Close(); $ppt.Quit()",
                        src_str.replace('\'', "''"),
                        out_slide_dir.to_string_lossy().replace('\'', "''")
                    );
                    if let Ok(status) = Command::new("powershell")
                        .args(["-NoProfile", "-Command", &ps_script])
                        .stdin(Stdio::null())
                        .creation_flags(CREATE_NO_WINDOW)
                        .status()
                    {
                        if status.success() {
                            if let Ok(entries) = fs::read_dir(&out_slide_dir) {
                                let mut slide_files: Vec<PathBuf> = entries
                                    .flatten()
                                    .map(|e| e.path())
                                    .filter(|f| {
                                        f.extension()
                                            .map(|ex| ex.to_string_lossy().eq_ignore_ascii_case("png"))
                                            .unwrap_or(false)
                                    })
                                    .collect();
                                slide_files.sort();
                                for (slide_num, sf) in slide_files.into_iter().enumerate() {
                                    pptx_slides_imported_count += 1;
                                    let slide_id = format!("ew-pptx-{}-{}", p.rowid, slide_num + 1);
                                    let rel_slide = to_relative_library_path(
                                        library_dir,
                                        &sf.to_string_lossy(),
                                    )
                                    .unwrap_or_else(|| sf.to_string_lossy().to_string());
                                    let slide_thumb_name =
                                        format!("{}.jpg", sanitize_id_for_filename(&slide_id));
                                    let slide_thumb_abs = thumbs_dest.join(&slide_thumb_name);
                                    let slide_thumb_rel = if generate_image_thumbnail(&sf, &slide_thumb_abs) {
                                        Some(format!("media/thumbnails/{}", slide_thumb_name))
                                    } else {
                                        Some(rel_slide.clone())
                                    };
                                    media_assets.push(EwImportedMediaAsset {
                                        id: slide_id,
                                        name: format!("{} — Slide {}", p.title, slide_num + 1),
                                        folder: format!("PPTX: {}", p.title),
                                        kind: "image".to_string(),
                                        file_path: rel_slide,
                                        thumbnail_path: slide_thumb_rel,
                                        legacy_wmv: false,
                                    });
                                }
                            }
                            continue;
                        }
                    }
                }
                let mut fallback = p.clone();
                fallback.importable = false;
                fallback.manual_follow_up_reason = Some(
                    "Original .pptx found, but Microsoft PowerPoint was not available to render slides to PNG.".to_string(),
                );
                manual_follow_up_items.push(fallback);
            }
        }
    }

    let wmv_items: Vec<EwMediaPreviewItem> = snap
        .media_items
        .iter()
        .filter(|m| m.legacy_wmv)
        .cloned()
        .collect();

    let report_markdown = build_report_md(
        &source_dir.to_string_lossy(),
        &snap.db_version,
        songs_imported.len(),
        snap.skipped_duplicates.len(),
        media_assets.len(),
        pptx_slides_imported_count,
        &manual_follow_up_items,
        &wmv_items,
    );

    logger.log(&format!(
        "=== IMPORT COMPLETE: songs={} media={} pptx_slides={} manual_followup={} ===",
        songs_imported.len(),
        media_assets.len(),
        pptx_slides_imported_count,
        manual_follow_up_items.len()
    ));

    Ok(EwExecuteImportResult {
        songs_imported,
        songs_skipped_count: snap.skipped_duplicates.len(),
        media_imported_count: media_assets.len(),
        media_copied_dir: media_dest_root.to_string_lossy().to_string(),
        media_assets,
        pptx_slides_imported_count,
        manual_follow_up_items,
        report_markdown,
        log_path: logger.path_str(),
    })
}
