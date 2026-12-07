use rusqlite::{backup::Backup, params, Connection, Result as SqlResult};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

struct DbInner {
    conn: Connection,
    db_path: PathBuf,
}

pub struct Database {
    inner: Mutex<DbInner>,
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

fn open_and_init_connection(db_path: &Path) -> SqlResult<Connection> {
    if let Some(parent) = db_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let conn = Connection::open(db_path)?;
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
    Ok(conn)
}

impl Database {
    pub fn open(db_path: PathBuf) -> SqlResult<Self> {
        let conn = open_and_init_connection(&db_path)?;
        Ok(Self {
            inner: Mutex::new(DbInner { conn, db_path }),
        })
    }

    #[allow(dead_code)]
    pub fn current_path(&self) -> PathBuf {
        self.inner.lock().expect("db lock poisoned").db_path.clone()
    }

    pub fn get_collection(&self, namespace: &str) -> SqlResult<Vec<String>> {
        let guard = self.inner.lock().expect("db lock poisoned");
        let mut stmt = guard.conn.prepare(
            "SELECT value_json FROM kv_store WHERE namespace = ?1 ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map(params![namespace], |row| row.get::<_, String>(0))?
            .collect::<SqlResult<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn upsert_item(&self, namespace: &str, key: &str, value_json: &str) -> SqlResult<()> {
        let guard = self.inner.lock().expect("db lock poisoned");
        let now = chrono::Utc::now().to_rfc3339();
        guard.conn.execute(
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
        let guard = self.inner.lock().expect("db lock poisoned");
        guard.conn.execute(
            "DELETE FROM kv_store WHERE namespace = ?1 AND key = ?2",
            params![namespace, key],
        )?;
        Ok(())
    }

    pub fn append_audit_log(&self, entry: &AuditLogEntry) -> SqlResult<()> {
        let guard = self.inner.lock().expect("db lock poisoned");
        guard.conn.execute(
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
        let guard = self.inner.lock().expect("db lock poisoned");
        let mut stmt = guard.conn.prepare(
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

    /// Performs a crash-safe SQLite Online Backup to `destination` and verifies integrity.
    pub fn backup_to(&self, destination: PathBuf) -> Result<String, String> {
        if let Some(parent) = destination.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let guard = self.inner.lock().expect("db lock poisoned");
        let _ = guard.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

        let mut dest_conn =
            Connection::open(&destination).map_err(|e| format!("Failed to open backup target: {}", e))?;
        {
            let backup = Backup::new(&guard.conn, &mut dest_conn)
                .map_err(|e| format!("Failed to initialize SQLite backup: {}", e))?;
            backup
                .run_to_completion(100, Duration::from_millis(25), None)
                .map_err(|e| format!("SQLite online backup failed: {}", e))?;
        }
        // Verify copied database integrity before returning
        let integrity: String = dest_conn
            .query_row("PRAGMA integrity_check;", [], |row| row.get(0))
            .map_err(|e| format!("SQLite integrity check failed: {}", e))?;
        if integrity.to_lowercase() != "ok" {
            return Err(format!("Backup integrity check failed: {}", integrity));
        }
        Ok(destination.to_string_lossy().to_string())
    }

    /// Reopens the live database handle against `new_db_path` (closing the previous file handle cleanly).
    pub fn reopen_at(&self, new_db_path: PathBuf) -> Result<(), String> {
        let mut guard = self.inner.lock().expect("db lock poisoned");
        let _ = guard.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        let new_conn = open_and_init_connection(&new_db_path)
            .map_err(|e| format!("Failed to open relocated database {}: {}", new_db_path.display(), e))?;
        guard.conn = new_conn;
        guard.db_path = new_db_path;
        Ok(())
    }

    /// Rewrites stored path prefixes inside `kv_store` (e.g. `media_assets` & `themes`) after moving the library.
    pub fn rewrite_kv_replacements(
        &self,
        namespaces: &[&str],
        replacements: &[(String, String)],
    ) -> Result<usize, String> {
        if replacements.is_empty() {
            return Ok(0);
        }
        let guard = self.inner.lock().expect("db lock poisoned");
        let mut updated_rows = 0usize;
        for ns in namespaces {
            let mut stmt = guard
                .conn
                .prepare("SELECT key, value_json FROM kv_store WHERE namespace = ?1")
                .map_err(|e| e.to_string())?;
            let rows: Vec<(String, String)> = stmt
                .query_map(params![ns], |row| Ok((row.get(0)?, row.get(1)?)))
                .map_err(|e| e.to_string())?
                .collect::<SqlResult<Vec<_>>>()
                .map_err(|e| e.to_string())?;

            for (key, val) in rows {
                let mut next = val.clone();
                for (from, to) in replacements {
                    if !from.is_empty() && next.contains(from.as_str()) {
                        next = next.replace(from.as_str(), to.as_str());
                    }
                }
                if next != val {
                    guard
                        .conn
                        .execute(
                            "UPDATE kv_store SET value_json = ?1 WHERE namespace = ?2 AND key = ?3",
                            params![next, ns, key],
                        )
                        .map_err(|e| e.to_string())?;
                    updated_rows += 1;
                }
            }
        }
        Ok(updated_rows)
    }
}
