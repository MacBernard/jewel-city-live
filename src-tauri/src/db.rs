use rusqlite::{params, Connection, Result as SqlResult};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

pub struct Database {
    conn: Mutex<Connection>,
    pub db_path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditLogEntry {
    pub id: String,
    pub timestamp: String,
    pub transcript_snippet: String,
    pub reference: String,
    pub pass: String,
    pub confidence: f64,
    pub action: String,
    pub latency_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BibleVerseRow {
    pub translation_code: String,
    pub book_id: i32,
    pub book_name: String,
    pub chapter: i32,
    pub verse: i32,
    pub text: String,
}

impl Database {
    pub fn open(db_path: PathBuf) -> SqlResult<Self> {
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(&db_path)?;
        // WAL mode for crash & power-flicker safety during live church services
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS kv_store (
                namespace TEXT NOT NULL,
                key TEXT NOT NULL,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (namespace, key)
            );

            CREATE TABLE IF NOT EXISTS bible_translations (
                code TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT 'en',
                copyright TEXT NOT NULL DEFAULT 'Public Domain',
                is_bundled INTEGER NOT NULL DEFAULT 0,
                installed_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS bible_verses (
                translation_code TEXT NOT NULL,
                book_id INTEGER NOT NULL,
                book_name TEXT NOT NULL,
                chapter INTEGER NOT NULL,
                verse INTEGER NOT NULL,
                text TEXT NOT NULL,
                PRIMARY KEY (translation_code, book_id, chapter, verse)
            );

            CREATE INDEX IF NOT EXISTS idx_bible_lookup
                ON bible_verses (translation_code, book_name, chapter, verse);

            CREATE TABLE IF NOT EXISTS pipeline_audit_log (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                transcript_snippet TEXT NOT NULL,
                reference TEXT NOT NULL,
                pass TEXT NOT NULL,
                confidence REAL NOT NULL,
                action TEXT NOT NULL,
                latency_ms INTEGER NOT NULL
            );
            ",
        )?;

        Ok(Self {
            conn: Mutex::new(conn),
            db_path,
        })
    }

    pub fn get_collection(&self, namespace: &str) -> SqlResult<Vec<String>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT value_json FROM kv_store WHERE namespace = ?1 ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map(params![namespace], |row| row.get::<_, String>(0))?
            .collect::<SqlResult<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn upsert_item(&self, namespace: &str, key: &str, value_json: &str) -> SqlResult<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO kv_store (namespace, key, value_json, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(namespace, key) DO UPDATE SET
               value_json = excluded.value_json,
               updated_at = excluded.updated_at",
            params![namespace, key, value_json, now],
        )?;
        Ok(())
    }

    pub fn delete_item(&self, namespace: &str, key: &str) -> SqlResult<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "DELETE FROM kv_store WHERE namespace = ?1 AND key = ?2",
            params![namespace, key],
        )?;
        Ok(())
    }

    pub fn append_audit_log(&self, entry: &AuditLogEntry) -> SqlResult<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "INSERT OR REPLACE INTO pipeline_audit_log
             (id, timestamp, transcript_snippet, reference, pass, confidence, action, latency_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                entry.id,
                entry.timestamp,
                entry.transcript_snippet,
                entry.reference,
                entry.pass,
                entry.confidence,
                entry.action,
                entry.latency_ms
            ],
        )?;
        Ok(())
    }

    pub fn list_audit_log(&self, limit: i64) -> SqlResult<Vec<AuditLogEntry>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, timestamp, transcript_snippet, reference, pass, confidence, action, latency_ms
             FROM pipeline_audit_log
             ORDER BY timestamp DESC
             LIMIT ?1",
        )?;
        let rows = stmt
            .query_map(params![limit], |row| {
                Ok(AuditLogEntry {
                    id: row.get(0)?,
                    timestamp: row.get(1)?,
                    transcript_snippet: row.get(2)?,
                    reference: row.get(3)?,
                    pass: row.get(4)?,
                    confidence: row.get(5)?,
                    action: row.get(6)?,
                    latency_ms: row.get(7)?,
                })
            })?
            .collect::<SqlResult<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn backup_to(&self, destination: PathBuf) -> Result<String, String> {
        if let Some(parent) = destination.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::copy(&self.db_path, &destination).map_err(|e| e.to_string())?;
        Ok(destination.to_string_lossy().to_string())
    }
}
