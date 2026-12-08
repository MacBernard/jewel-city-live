use crate::db::Database;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
#[cfg(target_os = "windows")]
use std::process::{Command, Stdio};
#[cfg(target_os = "windows")]
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaReindexResult {
    pub total_items: usize,
    pub thumbnails_generated: usize,
    pub video_posters_generated: usize,
    pub paths_normalized: usize,
    pub missing_files: usize,
    pub assets: Vec<Value>,
}

/// Categorizes any media filename or URL into the 5 PRD media categories.
pub fn classify_media_kind(path_or_url: &str) -> &'static str {
    let trimmed = path_or_url.trim();
    let lower = trimmed.to_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("rtsp://")
        || lower.starts_with("rtmp://")
    {
        // Exclude Tauri asset protocol URLs from being misclassified as live feeds
        if !lower.contains("asset.localhost") {
            return "feed";
        }
    }

    let ext = Path::new(trimmed)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "svg" | "tif" | "tiff" | "avif" => {
            "image"
        }
        "mp4" | "webm" | "mov" | "m4v" | "wmv" | "avi" | "mkv" | "mpg" | "mpeg" | "ogv" => "video",
        "mp3" | "wav" | "m4a" | "ogg" | "flac" | "aac" | "wma" | "opus" => "audio",
        "pdf" | "pptx" | "ppt" | "docx" | "doc" | "txt" | "rtf" | "xlsx" | "csv" => "document",
        _ => "image",
    }
}

pub fn default_folder_for_kind(kind: &str) -> &'static str {
    match kind {
        "image" => "Images",
        "video" => "Videos",
        "audio" => "Audio",
        "document" => "Documents",
        "feed" => "Live Feeds",
        _ => "General",
    }
}

pub fn sanitize_id_for_filename(id: &str) -> String {
    let mut out = String::with_capacity(id.len());
    for ch in id.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    if out.is_empty() {
        format!("media_{}", uuid::Uuid::new_v4())
    } else {
        out
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// Converts an absolute path (or legacy Tauri `asset.localhost` URL) inside `library_dir`
/// into a portable forward-slash relative path like `"media/ew_import/images/foo.jpg"`.
pub fn to_relative_library_path(library_dir: &Path, raw_path_or_url: &str) -> Option<String> {
    let trimmed = raw_path_or_url.trim();
    if trimmed.is_empty() || trimmed.starts_with("data:") || trimmed.starts_with("blob:") {
        return None;
    }

    let mut candidate = trimmed.to_string();
    let lower_cand = candidate.to_lowercase();

    // Unwrap legacy baked Tauri asset URLs (e.g. http://asset.localhost/C%3A%5CUsers%5C...)
    for prefix in [
        "http://asset.localhost/",
        "https://asset.localhost/",
        "asset://localhost/",
    ] {
        if lower_cand.starts_with(prefix) {
            let encoded = &candidate[prefix.len()..];
            candidate = percent_decode(encoded);
            // Strip leading slash before Windows drive letter (e.g. "/C:/Users/...")
            if candidate.len() >= 3
                && candidate.starts_with('/')
                && candidate.as_bytes()[2] == b':'
            {
                candidate = candidate[1..].to_string();
            }
            break;
        }
    }

    // If it's a real remote URL (YouTube / IP camera), it is not a library-relative path
    let lc = candidate.to_lowercase();
    if lc.starts_with("http://")
        || lc.starts_with("https://")
        || lc.starts_with("rtsp://")
        || lc.starts_with("rtmp://")
    {
        return None;
    }

    let norm_cand = candidate.replace('\\', "/");
    let norm_lib = library_dir
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string();

    // Already relative?
    if !norm_cand.starts_with('/')
        && !(norm_cand.len() >= 2 && norm_cand.as_bytes()[1] == b':')
    {
        let clean = norm_cand.trim_start_matches("./").trim_start_matches('/');
        if !clean.is_empty() && !clean.contains("..") {
            return Some(clean.to_string());
        }
        return None;
    }

    // Strip library_dir prefix case-insensitively on Windows
    let prefix_with_slash = format!("{}/", norm_lib.to_lowercase());
    if norm_cand.to_lowercase().starts_with(&prefix_with_slash) {
        let rel = &norm_cand[prefix_with_slash.len()..];
        if !rel.is_empty() {
            return Some(rel.to_string());
        }
    }

    // Fallback: if path contains "/media/", extract from "media/" onward if that file exists under library_dir
    if let Some(pos) = norm_cand.to_lowercase().find("/media/") {
        let rel = &norm_cand[pos + 1..];
        if library_dir.join(rel).is_file() {
            return Some(rel.to_string());
        }
    }

    None
}

/// Generates a crisp 360x202 JPEG thumbnail for any local image using pure Rust (`image` crate).
pub fn generate_image_thumbnail(src_abs: &Path, thumb_abs: &Path) -> bool {
    if !src_abs.is_file() {
        return false;
    }
    if let Some(parent) = thumb_abs.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let reader = match image::ImageReader::open(src_abs) {
        Ok(r) => match r.with_guessed_format() {
            Ok(guessed) => guessed,
            Err(_) => return false,
        },
        Err(_) => return false,
    };

    let decoded = match reader.decode() {
        Ok(img) => img,
        Err(_) => return false,
    };

    let thumb = decoded.thumbnail(360, 202);
    let rgb = thumb.to_rgb8();
    rgb.save_with_format(thumb_abs, image::ImageFormat::Jpeg)
        .is_ok()
}

/// Extracts real JPEG poster frames for videos (including `.wmv` and `.mp4`) and documents
/// in a single batched pass: tries `ffmpeg` if available, then falls back to Windows Shell
/// `IShellItemImageFactory` (built into Windows 10/11, zero external installs needed).
pub fn generate_video_poster_frames_batch(pairs: &[(PathBuf, PathBuf)]) -> usize {
    if pairs.is_empty() {
        return 0;
    }

    let mut generated = 0usize;
    let mut remaining: Vec<(PathBuf, PathBuf)> = Vec::new();

    // Step 1: Try ffmpeg quickly if installed on PATH
    #[cfg(target_os = "windows")]
    let has_ffmpeg = Command::new("ffmpeg")
        .arg("-version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);

    #[cfg(not(target_os = "windows"))]
    let has_ffmpeg = false;

    for (src, dst) in pairs {
        if !src.is_file() {
            continue;
        }
        if let Some(parent) = dst.parent() {
            let _ = fs::create_dir_all(parent);
        }

        #[cfg(target_os = "windows")]
        if has_ffmpeg {
            let status = Command::new("ffmpeg")
                .args([
                    "-y",
                    "-ss",
                    "00:00:01",
                    "-i",
                    &src.to_string_lossy(),
                    "-vframes",
                    "1",
                    "-vf",
                    "scale=360:-2",
                    "-q:v",
                    "4",
                    &dst.to_string_lossy(),
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .status();

            if status.map(|s| s.success()).unwrap_or(false) && dst.is_file() {
                generated += 1;
                continue;
            }
        }

        remaining.push((src.clone(), dst.clone()));
    }

    // Step 2: Windows Shell IShellItemImageFactory batch extraction (works on .wmv, .mp4, .mov, .pdf, .pptx!)
    #[cfg(target_os = "windows")]
    if !remaining.is_empty() {
        let mut manifest_lines = Vec::with_capacity(remaining.len());
        for (src, dst) in &remaining {
            manifest_lines.push(format!(
                "{}\t{}",
                src.to_string_lossy(),
                dst.to_string_lossy()
            ));
        }

        let tmp_manifest = std::env::temp_dir().join(format!(
            "jcl_thumb_manifest_{}.txt",
            uuid::Uuid::new_v4()
        ));
        if fs::write(&tmp_manifest, manifest_lines.join("\r\n")).is_ok() {
            let ps_script = format!(
                r#"
Add-Type -AssemblyName System.Drawing
$code = @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;

public static class ShellThumb {{
    [StructLayout(LayoutKind.Sequential)]
    public struct SIZE {{ public int cx; public int cy; }}

    [ComImport]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b")]
    public interface IShellItemImageFactory {{
        void GetImage([In] SIZE size, [In] int flags, out IntPtr phbm);
    }}

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(
        [MarshalAs(UnmanagedType.LPWStr)] string pszPath,
        IntPtr pbc,
        [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        out IShellItemImageFactory ppv);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr hObject);

    public static bool SaveThumb(string srcPath, string dstPath, int w, int h) {{
        IntPtr hbm = IntPtr.Zero;
        try {{
            Guid iid = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
            IShellItemImageFactory factory;
            SHCreateItemFromParsingName(srcPath, IntPtr.Zero, iid, out factory);
            SIZE sz = new SIZE {{ cx = w, cy = h }};
            // Try thumbnail-only first (0x08), then bigger-size-ok/resize-to-fit (0x00)
            try {{
                factory.GetImage(sz, 0x08, out hbm);
            }} catch {{
                factory.GetImage(sz, 0x00, out hbm);
            }}
            if (hbm == IntPtr.Zero) return false;
            using (Bitmap bmp = Image.FromHbitmap(hbm)) {{
                bmp.Save(dstPath, System.Drawing.Imaging.ImageFormat.Jpeg);
            }}
            return true;
        }} catch {{
            return false;
        }} finally {{
            if (hbm != IntPtr.Zero) DeleteObject(hbm);
        }}
    }}
}}
"@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing
$lines = Get-Content -Path '{}' -Encoding UTF8
foreach ($line in $lines) {{
    $parts = $line -split "`t"
    if ($parts.Length -eq 2) {{
        [ShellThumb]::SaveThumb($parts[0], $parts[1], 360, 202) | Out-Null
    }}
}}
"#,
                tmp_manifest.to_string_lossy().replace('\'', "''")
            );

            let mut cmd = Command::new("powershell");
            cmd.args(["-NoProfile", "-STA", "-Command", &ps_script])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW);

            if let Ok(mut child) = cmd.spawn() {
                let start = Instant::now();
                let mut done = false;
                while start.elapsed() < Duration::from_secs(45) {
                    match child.try_wait() {
                        Ok(Some(_)) => {
                            done = true;
                            break;
                        }
                        Ok(None) => std::thread::sleep(Duration::from_millis(50)),
                        Err(_) => break,
                    }
                }
                if !done {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
            let _ = fs::remove_file(&tmp_manifest);
        }

        for (_, dst) in &remaining {
            if dst.is_file() {
                generated += 1;
            }
        }
    }

    generated
}

/// Re-indexes all stored `media_assets` in SQLite (including already-imported EasyWorship items):
/// - Normalizes any absolute `C:\...` or baked `asset.localhost` paths into library-relative paths
/// - Categorizes every item as `image | video | audio | document | feed`
/// - Generates real JPEG thumbnails for every image and poster frames for every video/document
/// - Discovers any orphaned files sitting under `<library_dir>\media\ew_import` or `media\library`
pub fn reindex_library_media(
    library_dir: &Path,
    db: &Database,
) -> Result<MediaReindexResult, String> {
    let thumbs_dir = library_dir.join("media").join("thumbnails");
    fs::create_dir_all(&thumbs_dir).map_err(|e| format!("Failed to create thumbnails dir: {}", e))?;

    let raw_rows = db
        .get_collection("media_assets")
        .map_err(|e| format!("Failed to read media_assets from SQLite: {}", e))?;

    let mut parsed_items: Vec<Value> = raw_rows
        .into_iter()
        .filter_map(|s| serde_json::from_str::<Value>(&s).ok())
        .collect();

    let mut known_rel_paths: HashSet<String> = HashSet::new();
    let mut paths_normalized = 0usize;
    let mut thumbnails_generated = 0usize;
    let mut missing_files = 0usize;

    // Collect videos/documents that need poster frames so we extract them in ONE fast batch
    let mut shell_poster_jobs: Vec<(usize, PathBuf, PathBuf, String)> = Vec::new();

    for (idx, item) in parsed_items.iter_mut().enumerate() {
        let Some(obj) = item.as_object_mut() else {
            continue;
        };

        let id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if id.is_empty() {
            continue;
        }

        let existing_kind = obj
            .get("kind")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let existing_rel = obj
            .get("relativePath")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let existing_src = obj
            .get("src")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        // Live feeds stay untouched as remote stream URLs
        let is_feed = existing_kind == "feed"
            || (!existing_src.is_empty() && classify_media_kind(&existing_src) == "feed");
        if is_feed {
            obj.insert("kind".to_string(), json!("feed"));
            if obj.get("folder").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
                obj.insert("folder".to_string(), json!("Live Feeds"));
            }
            continue;
        }

        // Resolve/normalize relativePath from either `relativePath` or legacy baked `src`
        let resolved_rel = if !existing_rel.is_empty() {
            to_relative_library_path(library_dir, &existing_rel)
        } else {
            to_relative_library_path(library_dir, &existing_src)
        };

        let Some(rel_path) = resolved_rel else {
            // Browser data: URL (manual browser preview upload) — leave intact
            continue;
        };

        if existing_rel != rel_path || !existing_src.is_empty() {
            paths_normalized += 1;
        }

        known_rel_paths.insert(rel_path.to_lowercase());
        let abs_file = library_dir.join(&rel_path);
        let kind = classify_media_kind(&rel_path);

        obj.insert("kind".to_string(), json!(kind));
        obj.insert("relativePath".to_string(), json!(rel_path));
        // Never store absolute C:\ or baked asset.localhost URLs in `src` for local files!
        obj.insert("src".to_string(), json!(""));

        if obj.get("folder").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
            obj.insert("folder".to_string(), json!(default_folder_for_kind(kind)));
        }

        if !abs_file.is_file() {
            missing_files += 1;
            continue;
        }

        let thumb_filename = format!("{}.jpg", sanitize_id_for_filename(&id));
        let thumb_rel = format!("media/thumbnails/{}", thumb_filename);
        let thumb_abs = thumbs_dir.join(&thumb_filename);

        if kind == "image" {
            if !thumb_abs.is_file() {
                if generate_image_thumbnail(&abs_file, &thumb_abs) {
                    thumbnails_generated += 1;
                }
            }
            if thumb_abs.is_file() {
                obj.insert("thumbnailRelativePath".to_string(), json!(thumb_rel));
            }
        } else if kind == "video" || kind == "document" {
            if thumb_abs.is_file() {
                obj.insert("thumbnailRelativePath".to_string(), json!(thumb_rel));
            } else {
                shell_poster_jobs.push((idx, abs_file, thumb_abs, thumb_rel));
            }
        }
    }

    // Also discover any media files in `media/ew_import/{images,videos}` or `media/library/`
    // that might exist on disk without an SQLite record yet
    let scan_dirs = [
        (library_dir.join("media").join("ew_import").join("images"), "EasyWorship Images"),
        (library_dir.join("media").join("ew_import").join("videos"), "EasyWorship Videos"),
        (library_dir.join("media").join("library"), "Library"),
    ];
    let now = chrono::Utc::now().to_rfc3339();
    for (dir, default_folder) in scan_dirs {
        if !dir.is_dir() {
            continue;
        }
        let mut stack = vec![dir];
        while let Some(cur) = stack.pop() {
            if let Ok(entries) = fs::read_dir(&cur) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        stack.push(path);
                        continue;
                    }
                    let Some(rel) = to_relative_library_path(library_dir, &path.to_string_lossy()) else {
                        continue;
                    };
                    if known_rel_paths.contains(&rel.to_lowercase()) {
                        continue;
                    }
                    known_rel_paths.insert(rel.to_lowercase());
                    let kind = classify_media_kind(&rel);
                    let id = format!("media-{}", uuid::Uuid::new_v4());
                    let name = path
                        .file_stem()
                        .map(|s| s.to_string_lossy().to_string())
                        .unwrap_or_else(|| "Media".to_string());
                    let is_wmv = path
                        .extension()
                        .map(|e| e.to_string_lossy().eq_ignore_ascii_case("wmv"))
                        .unwrap_or(false);

                    let thumb_filename = format!("{}.jpg", sanitize_id_for_filename(&id));
                    let thumb_rel = format!("media/thumbnails/{}", thumb_filename);
                    let thumb_abs = thumbs_dir.join(&thumb_filename);

                    let mut thumb_field = Value::Null;
                    if kind == "image" && generate_image_thumbnail(&path, &thumb_abs) {
                        thumbnails_generated += 1;
                        thumb_field = json!(thumb_rel);
                    }

                    let idx = parsed_items.len();
                    let mut item = json!({
                        "id": id,
                        "name": if is_wmv { format!("{} [WMV]", name) } else { name },
                        "folder": default_folder,
                        "tags": [],
                        "kind": kind,
                        "relativePath": rel,
                        "src": "",
                        "legacyWmv": is_wmv,
                        "createdAt": now,
                    });
                    if !thumb_field.is_null() {
                        item["thumbnailRelativePath"] = thumb_field;
                    } else if kind == "video" || kind == "document" {
                        shell_poster_jobs.push((idx, path, thumb_abs, thumb_rel));
                    }
                    parsed_items.push(item);
                }
            }
        }
    }

    // Run ONE batched poster-frame extraction for all videos & documents
    let batch_pairs: Vec<(PathBuf, PathBuf)> = shell_poster_jobs
        .iter()
        .map(|(_, src, dst, _)| (src.clone(), dst.clone()))
        .collect();
    let video_posters_generated = generate_video_poster_frames_batch(&batch_pairs);

    for (idx, _, dst, thumb_rel) in shell_poster_jobs {
        if dst.is_file() {
            if let Some(obj) = parsed_items.get_mut(idx).and_then(|v| v.as_object_mut()) {
                obj.insert("thumbnailRelativePath".to_string(), json!(thumb_rel));
            }
        }
    }

    // Persist all normalized & thumbnailed items back to SQLite
    for item in &parsed_items {
        if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
            let serialized = serde_json::to_string(item).map_err(|e| e.to_string())?;
            db.upsert_item("media_assets", id, &serialized)
                .map_err(|e| format!("Failed to save re-indexed media {}: {}", id, e))?;
        }
    }

    Ok(MediaReindexResult {
        total_items: parsed_items.len(),
        thumbnails_generated,
        video_posters_generated,
        paths_normalized,
        missing_files,
        assets: parsed_items,
    })
}

/// Copies user-selected local files into `<library_dir>\media\library\<category>\`,
/// generates thumbnails/poster frames, and returns strictly relative-path `MediaAsset` JSON objects.
pub fn import_media_files_to_library(
    library_dir: &Path,
    source_paths: &[String],
    folder_opt: Option<&str>,
    tags: &[String],
) -> Result<Vec<Value>, String> {
    let thumbs_dir = library_dir.join("media").join("thumbnails");
    fs::create_dir_all(&thumbs_dir).map_err(|e| e.to_string())?;

    let now = chrono::Utc::now().to_rfc3339();
    let mut created: Vec<Value> = Vec::new();
    let mut poster_jobs: Vec<(usize, PathBuf, PathBuf, String)> = Vec::new();

    for raw_src in source_paths {
        let src = PathBuf::from(raw_src.trim());
        if !src.is_file() {
            continue;
        }
        let kind = classify_media_kind(&src.to_string_lossy());
        let category_dir = library_dir.join("media").join("library").join(kind);
        fs::create_dir_all(&category_dir).map_err(|e| e.to_string())?;

        let orig_filename = src
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| format!("file-{}", uuid::Uuid::new_v4()));

        // Avoid clobbering a different file with the same name
        let mut dest = category_dir.join(&orig_filename);
        if dest.exists() {
            let stem = src
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "media".to_string());
            let ext = src
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy()))
                .unwrap_or_default();
            dest = category_dir.join(format!(
                "{}-{}{}",
                stem,
                &uuid::Uuid::new_v4().to_string()[..6],
                ext
            ));
        }

        fs::copy(&src, &dest)
            .map_err(|e| format!("Failed to copy {} into library: {}", src.display(), e))?;

        let rel_path = to_relative_library_path(library_dir, &dest.to_string_lossy())
            .unwrap_or_else(|| format!("media/library/{}/{}", kind, orig_filename));
        let id = format!("media-{}", uuid::Uuid::new_v4());
        let display_name = src
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| orig_filename.clone());
        let folder = folder_opt
            .map(|f| f.trim())
            .filter(|f| !f.is_empty())
            .unwrap_or_else(|| default_folder_for_kind(kind))
            .to_string();
        let is_wmv = src
            .extension()
            .map(|e| e.to_string_lossy().eq_ignore_ascii_case("wmv"))
            .unwrap_or(false);

        let thumb_filename = format!("{}.jpg", sanitize_id_for_filename(&id));
        let thumb_rel = format!("media/thumbnails/{}", thumb_filename);
        let thumb_abs = thumbs_dir.join(&thumb_filename);

        let idx = created.len();
        let mut item = json!({
            "id": id,
            "name": if is_wmv { format!("{} [WMV]", display_name) } else { display_name },
            "folder": folder,
            "tags": tags,
            "kind": kind,
            "relativePath": rel_path,
            "src": "",
            "legacyWmv": is_wmv,
            "createdAt": now,
        });

        if kind == "image" {
            if generate_image_thumbnail(&dest, &thumb_abs) {
                item["thumbnailRelativePath"] = json!(thumb_rel);
            }
        } else if kind == "video" || kind == "document" {
            poster_jobs.push((idx, dest, thumb_abs, thumb_rel));
        }

        created.push(item);
    }

    if !poster_jobs.is_empty() {
        let pairs: Vec<(PathBuf, PathBuf)> = poster_jobs
            .iter()
            .map(|(_, s, d, _)| (s.clone(), d.clone()))
            .collect();
        let _ = generate_video_poster_frames_batch(&pairs);
        for (idx, _, dst, thumb_rel) in poster_jobs {
            if dst.is_file() {
                if let Some(obj) = created.get_mut(idx).and_then(|v| v.as_object_mut()) {
                    obj.insert("thumbnailRelativePath".to_string(), json!(thumb_rel));
                }
            }
        }
    }

    Ok(created)
}

/// Native Windows multi-file picker dialog for Images, Videos, Audio, and Documents.
pub fn pick_media_files_dialog() -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = 'Import Media into Jewel City Presenter Library'
$dlg.Multiselect = $true
$dlg.Filter = 'All Supported Media|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.bmp;*.mp4;*.webm;*.mov;*.wmv;*.avi;*.mkv;*.mp3;*.wav;*.m4a;*.ogg;*.flac;*.pdf;*.pptx;*.ppt;*.docx;*.txt|Images|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.bmp|Videos|*.mp4;*.webm;*.mov;*.wmv;*.avi;*.mkv|Audio|*.mp3;*.wav;*.m4a;*.ogg;*.flac;*.aac|Documents|*.pdf;*.pptx;*.ppt;*.docx;*.txt|All Files|*.*'
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    $dlg.FileNames -join "`n"
}
"#;
        let output = Command::new("powershell")
            .args(["-NoProfile", "-STA", "-Command", script])
            .stdin(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to open file dialog: {}", e))?;

        let stdout = String::from_utf8_lossy(&output.stdout);
        let paths: Vec<String> = stdout
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        Ok(paths)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}
