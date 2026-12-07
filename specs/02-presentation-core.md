# Spec 02 — Module 2: The Presentation Core

> **Design Principle:** Zero cloud dependency, zero account requirement, muscle memory familiar to EasyWorship operators, rock-solid for a 5-hour Sunday service.

---

## 1. Core Feature Specifications

### 1.1 Song Library
- **Fields:** `id`, `title`, `author`, `copyright`, `ccli_number`, `tags[]`, `default_theme_id`, `sections[]` (`Verse 1`, `Chorus`, `Pre-Chorus`, `Bridge`, `Tag`, `Ending`), `created_at`, `updated_at`.
- **Capabilities:**
  - Instant full-text search across title, author, lyrics, and tags.
  - Visual section editor with automatic stanza splitting (blank-line or `[Chorus]` header detection).
  - Plain-text / `.txt` / `.usr` / OpenLyrics bulk import so Jewel City's existing EasyWorship song catalog migrates smoothly.
  - One-click add to Schedule or direct Go Live.

### 1.2 Schedule Builder & Drag-and-Drop Everywhere (v1.3)
- **Drag-and-Drop Everywhere:** Drag songs, scriptures, slides, and media straight from their libraries into the Schedule (at any position), reorder inside the Schedule by dragging, or drop straight onto the **Preview** monitor.
- **Non-Destructive Schedule Item Editing:** A scripture placed on the schedule is editable on that schedule item (wording, verse range, and text colour override) without touching the master Bible library text.
- **Templates:** Save, load, duplicate, and reuse weekly templates (*Sunday 8:30 AM*, *Monday School of the Spirit*, *Wednesday Revelation Hour*, *Friday Prayer Meeting*).
- **Crash & Power-Flicker Recovery:** Every schedule edit and active-item pointer persists immediately to SQLite so a sudden power cut restarts straight into the exact service schedule.

### 1.3 Scripture Browser & EasyWorship Quick-Find (Locked Dec 6, 2026)
- **EasyWorship Exact Quick-Find Flow:** One focused keyboard-first input available directly inside both the **Scripture Browser** and the **`Ctrl+K` Quick Jump** box:
  - **`Book` mode:** Typing letters autocompletes the canonical book live (`"gen"` → `Genesis`, `"1 co"` → `1 Corinthians`, `"ps"` → `Psalms`). Pressing **`Space`** accepts the book and advances to `Chapter` mode.
  - **`Chapter` mode:** Typing digits selects the chapter (clamped/validated against the book's chapter count). Pressing **`Space`** (or `:`) accepts the chapter and advances to `Verse` mode.
  - **`Verse` mode:** Typing digits selects the verse (or range e.g. `4-7`), showing live verse text. Pressing **`Enter`** projects Live immediately.
  - **Controls:** A visible `Book / Chapter / Verse` mode indicator shows the active stage; **`Backspace`** on an empty stage steps back a level (`Verse` → `Chapter` → `Book`); **`Escape`** clears back to `Book` mode.
  - The mouse picker (Book list, Chapter grid, Verse list) stays right alongside it, synchronized to the exact same state.
- **Keyword Search:** Instant offline search across all bundled/cached Bible translations.
- **Full Jewel City Translation Set (Locked Dec 6, 2026):**
  - **Confirmed English:** KJV, The Passion Translation (TPT), Amplified (AMP), The Message (MSG), NIV, New Living Translation (NLT), Easy-to-Read (ERV), American Standard Version (ASV), Bible in Basic English (BBE).
  - **Confirmed Nigerian Languages:** **Hausa, Yoruba, Igbo, Nigerian Pidgin** (first-class alongside English).
  - **Recommended Additions:** NKJV, ESV, NASB, World English Bible (WEB), NET Bible (NET).
  - **Bundling & Licensing:** Public-domain texts (KJV, ASV, BBE, WEB, plus rights-verified public-domain Hausa/Yoruba/Igbo editions) bundle offline with the installer. Copyrighted translations fetch and cache locally through a licensed Bible text provider (API.Bible) using church-configured API keys or church-provided local JSON packs.
- **One-Keystroke Translation Switching (`T`):** Switch live projected scripture between installed translations instantly without losing verse position.
- **Navigation:** Live `Next Verse` / `Previous Verse` stepping while projecting scripture without leaving the slide deck.

### 1.4 Media Library
- Local media directory (`%APPDATA%\JewelCityLive\media` or user-configured folder) indexed in SQLite.
- Supports images (PNG, JPG, WebP) and motion video backgrounds (MP4, WebM) organized into folders (`Motion Loops`, `Sermon Series`, `Announcements`, `Church Branding`).
- Preview thumbnails, one-click Go Live, or assign as slide/theme background.

### 1.5 Jewel City Theme Engine
- Themes stored as clean JSON objects in SQLite (exportable/importable).
- Per-slide-type styling (`song`, `scripture`, `slide`, `announcement`):
  - Font family, size, weight, text shadow/outline
  - Text color, accent color, reference badge color
  - Alignment (left/center/right, vertical top/middle/bottom), safe-area margins
  - Background (solid, gradient, image, or motion video loop + overlay scrim opacity)
- **Factory Default Theme — *Jewel City Royal*:**
  - Deep Maroon (`#4A0E1E` → `#260710`), Warm Cream text (`#FBF7F0`), Royal Gold accents (`#D4AF37`), crisp high-contrast serif/sans typography readable from the back row of the hall.

### 1.6 Multi-Monitor Output Engine & Stage Display
- **Booth Topology (v1):** Single booth PC with multi-monitor output:
  - **Operator Window:** Control deck on the primary monitor.
  - **Main Output Window:** Borderless fullscreen window targeting the selected projector/LED display (`1920x1080` or native resolution) with smooth crossfade transitions.
  - **Stage Display Window:** Second borderless fullscreen window for the preacher/worship team displaying:
    - Large current slide text + active scripture reference
    - Next slide preview (dimmed/boxed)
    - Live digital clock + optional service countdown timer
    - Stage-only operator message / urgent alert banner
- **Fast-Follow (Phase 3):** OBS Alpha-Channel / Lower-Thirds browser source served directly from the local event-bus HTTP/WebSocket endpoint.

### 1.7 Operator Deck & Keyboard-First Controls
- Dual-pane **Preview** (left) + **Live Output** (right) monitors, slide grid, schedule sidebar, library dock.
- **Core Keyboard Shortcuts:**
  - `Right` / `Space` / `Down`: Next slide (or next verse when on Scripture)
  - `Left` / `Up`: Previous slide (or previous verse)
  - `Enter`: Send Preview item to Live
  - `B` or `F1`: Black screen toggle
  - `C` or `F2`: Clear text (keep background)
  - `L` or `F3`: Show Church Logo screen (Jewel City branding)
  - `Esc`: Clear active alert or clear text
  - `Ctrl+K`: Instant Scripture / Song quick-jump overlay
  - `F5`: Toggle Main Output fullscreen window
  - `F6`: Toggle Stage Display fullscreen window

### 1.8 Announcements & Urgent Alerts
- **Announcement Loops:** Timed auto-advancing slide groups (pre-service / post-service loops).
- **Urgent Alert Broadcast:** One-click ticker/banner (e.g., *"Black Toyota Camry ABC-123-XY blocking the exit"*, *"Nursery parent #14 needed"*) pushed instantaneously over the event bus to **Main Output** and **Stage Display** simultaneously, with optional auto-clear timer.

### 1.9 EasyWorship 7 Migration Importer (PRD v1.4)
- **Offline, Read-Only Source Access:** Reads EasyWorship 7 (verified against build 7.4.0.7, active SQLite 3 database directory `v6.1\Databases\Data\`) from an editable folder path defaulting to `C:\Users\Public\Documents\Softouch\Easyworship\JCC`. Never modifies the live EasyWorship folder.
- **EasyWorship Closed Guard:** Checks Windows process list (`EasyWorship*`, `EWHelper*`) via `ew_check_process` and blocks execution until EasyWorship is closed to prevent SQLite lock contention or partial reads.
- **Dual-Dialect RTF Song Parser (`Songs.db` + `SongWords.db`):**
  - Reads `song` (`rowid, title, author, copyright, tags`) and `word` (`song_id, words`) without SQL collation filtering (avoiding EW's custom `UTF8_U_CI` collation) and using 64-bit integer row IDs.
  - Handles both EW2009-migrated songs (blank `\par` separators with `Verse 1` / `Chorus 1` headers) and EW7-native songs (`\sdslidemarker` slide breaks + ignorable destinations such as `{\*\sdfsreal 60}`, `{\*\sdfsdef 60}`, `{\*\sdasfactor 1}`), plus Windows-1252 `\'xx` and Unicode `\uNNNN?` escapes.
  - Dry-run preview shows total songs, songs ready to import, sample parsed sections/sequences, and case-insensitive duplicate-title skips (against both existing Jewel City Live songs and duplicates inside EasyWorship).
- **Media Copy & Thumbnail Re-Index (`Media.db` + `Resources\`):** Copies all images (`<images>` → `Resources\Images\`) and videos (`<videos>` → `Resources\Videos\`) into Jewel City Live's local `%APPDATA%\...\media\ew_import\` library, copies available EasyWorship posterframe thumbnails, serves them via Tauri's `asset://` protocol, and flags legacy `.wmv` videos for optional H.264 `.mp4` conversion.
- **Presentations (`Presentations.db` + `PresentationLayouts.db`):** Where original `.pptx` files exist on disk, renders slides offline to 1080p `.png` images via Windows PowerPoint COM automation into the media library; any EasyWorship-internal conversion (`.ewpx` or database-only `file_based = 0` presentations) is placed on a downloadable Markdown **Manual Follow-Up Report**.
- **Scripture Exclusion:** Intentionally never extracts Bible texts from EasyWorship's store; Jewel City Live uses its own 18-translation scripture store.

### 1.10 Configurable Data Library Location & Safe Relocation
- **Config-Only AppData Split:** Only lightweight configuration (`config.json` storing `libraryPath`) resides in `%APPDATA%\com.jewelcity.live\`.
- **Default Data Library Path:** Defaults to `<Documents>\Jewel City Live` resolved per logged-in Windows user at first run (e.g. `C:\Users\bened\Documents\Jewel City Live`) containing `jewel_city_live.db` (songs, schedules, themes, audit logs), `media\`, `backups\`, and `models\`. One-time automatic migration copies any legacy AppData database/media safely on first run.
- **First-Launch Picker & Copy-and-Launch (`library_probe_folder` + `library_select_folder`):** On first launch (when `first_run_confirmed` is not yet set in AppData `config.json`), prompts the operator to use the default library folder, connect an existing pre-copied library folder without overwriting it, or pick another folder — making moving to the church booth PC a copy-and-launch job rather than a migration project. Also available anytime in Settings via **Use Existing Folder**.
- **Safe Move-Library Action (`library_move`):** Validates non-nested absolute destination without overwriting an existing DB, checkpoints WAL and copies SQLite via SQLite Online Backup API (`PRAGMA integrity_check == ok`), copies and verifies `media\`, `backups\`, and `models\`, rewrites stored media/theme URLs (plain + percent-encoded `asset.localhost`), hot-swaps the active DB handle & Tauri `asset_protocol_scope`, atomically updates `AppData\config.json`, and cleans up the old location only after verification succeeds.
- **Removable Drive Protection (`library_check_drive`):** Uses Windows `GetDriveTypeW` + USB bus check for non-`C:` fixed volumes + UNC detection to warn prominently if the active or chosen destination folder sits on a removable/USB/network drive, requiring explicit confirmation before moving onto removable media.


