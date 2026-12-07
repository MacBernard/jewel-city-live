use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptHistorySegment {
    pub id: String,
    pub text: String,
    pub timestamp_ms: i64,
    pub offset_ms: u64,
    pub engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSessionRecord {
    pub id: String,
    pub date: String, // yyyy-mm-dd
    pub started_at: String,
    pub ended_at: String,
    pub duration_sec: u64,
    pub word_count: u64,
    pub engine: String,
    pub summary_line: String,
    pub segments: Vec<TranscriptHistorySegment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyTranscriptFile {
    pub date: String,
    pub updated_at: String,
    pub sessions: Vec<TranscriptSessionRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptDaySummary {
    pub date: String,
    pub session_count: usize,
    pub total_words: u64,
    pub total_duration_sec: u64,
    pub updated_at: String,
    pub file_path: String,
}

fn sanitize_date_key(date: &str) -> Result<String, String> {
    let trimmed = date.trim();
    if trimmed.len() == 10
        && trimmed.chars().enumerate().all(|(i, ch)| {
            if i == 4 || i == 7 {
                ch == '-'
            } else {
                ch.is_ascii_digit()
            }
        })
    {
        Ok(trimmed.to_string())
    } else {
        Err(format!("Invalid transcript date key (expected yyyy-mm-dd): {}", date))
    }
}

fn transcripts_dir(library_dir: &Path) -> PathBuf {
    library_dir.join("transcripts")
}

/// Appends or updates a Listen session inside `<Data Library>\transcripts\<yyyy-mm-dd>.json`.
/// Never overwrites prior sessions on the same service day; writes atomically via temp file + rename.
pub fn upsert_transcript_session(
    library_dir: &Path,
    session: TranscriptSessionRecord,
) -> Result<TranscriptDaySummary, String> {
    let date = sanitize_date_key(&session.date)?;
    let dir = transcripts_dir(library_dir);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create transcripts directory: {}", e))?;

    let target_path = dir.join(format!("{}.json", date));
    let mut daily = if target_path.exists() {
        let raw = fs::read_to_string(&target_path)
            .map_err(|e| format!("Failed reading {}: {}", target_path.display(), e))?;
        serde_json::from_str::<DailyTranscriptFile>(&raw).unwrap_or(DailyTranscriptFile {
            date: date.clone(),
            updated_at: chrono::Utc::now().to_rfc3339(),
            sessions: Vec::new(),
        })
    } else {
        DailyTranscriptFile {
            date: date.clone(),
            updated_at: chrono::Utc::now().to_rfc3339(),
            sessions: Vec::new(),
        }
    };

    if let Some(existing) = daily.sessions.iter_mut().find(|s| s.id == session.id) {
        *existing = session;
    } else {
        daily.sessions.push(session);
    }
    daily.updated_at = chrono::Utc::now().to_rfc3339();

    let json = serde_json::to_string_pretty(&daily)
        .map_err(|e| format!("Failed serializing transcript JSON: {}", e))?;
    let tmp_path = dir.join(format!("{}.json.tmp", date));
    fs::write(&tmp_path, json)
        .map_err(|e| format!("Failed writing temp transcript file: {}", e))?;
    if target_path.exists() {
        let _ = fs::remove_file(&target_path);
    }
    fs::rename(&tmp_path, &target_path)
        .map_err(|e| format!("Failed committing transcript file: {}", e))?;

    Ok(summarize_day(&daily, &target_path))
}

fn summarize_day(daily: &DailyTranscriptFile, path: &Path) -> TranscriptDaySummary {
    let total_words: u64 = daily.sessions.iter().map(|s| s.word_count).sum();
    let total_duration_sec: u64 = daily.sessions.iter().map(|s| s.duration_sec).sum();
    TranscriptDaySummary {
        date: daily.date.clone(),
        session_count: daily.sessions.len(),
        total_words,
        total_duration_sec,
        updated_at: daily.updated_at.clone(),
        file_path: path.to_string_lossy().to_string(),
    }
}

pub fn list_transcript_days(library_dir: &Path) -> Result<Vec<TranscriptDaySummary>, String> {
    let dir = transcripts_dir(library_dir);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let entries = fs::read_dir(&dir)
        .map_err(|e| format!("Failed reading transcripts directory: {}", e))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(daily) = serde_json::from_str::<DailyTranscriptFile>(&raw) {
                out.push(summarize_day(&daily, &path));
            }
        }
    }
    out.sort_by(|a, b| b.date.cmp(&a.date));
    Ok(out)
}

pub fn load_transcript_day(
    library_dir: &Path,
    date: &str,
) -> Result<Option<DailyTranscriptFile>, String> {
    let safe_date = sanitize_date_key(date)?;
    let path = transcripts_dir(library_dir).join(format!("{}.json", safe_date));
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed reading {}: {}", path.display(), e))?;
    let parsed = serde_json::from_str::<DailyTranscriptFile>(&raw)
        .map_err(|e| format!("Failed parsing {}: {}", path.display(), e))?;
    Ok(Some(parsed))
}
