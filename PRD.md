# Jewel City Presenter — Product Requirements Document (v1.8 · Gap Analysis + Dec 8 Field Round)

**Target Church:** Jewel City Church, Gombe
**Platform:** Windows 10/11 64-bit desktop application (`.exe`)
**App Name:** Jewel City Live
**Desktop Shell:** Tauri 2 (Rust backend + React/TypeScript frontend)
**Status:** Architectural decisions, 18-translation store, Quick-Find, operator experience, EasyWorship 7.4.0.7 migration (async scan fix landed), configurable Library Location, Module 1 live scripture pipeline (`whisper.cpp` + Pass A + Pass B), the Dec 7 EasyWorship/Pewbeam gap analysis locked (v1.7), and Benedict's Dec 8 field round locked (v1.8)

---

## 1. Locked Architectural Decisions

| Decision | Selection | Rationale |
| --- | --- | --- |
| **Desktop Shell** | **Tauri 2** (Rust core) | Smaller `.exe`, native Windows audio capture (`cpal`/WASAPI), clean Rust Whisper bindings (`whisper-rs`), embedded SQLite (`rusqlite`), native multi-monitor window management. |
| **App Name** | **Jewel City Presenter** (renamed from Jewel City Live, Dec 8, 2026, Benedict) | Official working and release title everywhere: titlebars, About, installer/exe name (`tauri.conf.json` productName), reports, operator card. The data folder (`Documents\Jewel City Live`), `jewel_city_live.db`, and backup files keep their names for continuity; backup restore accepts both names. |
| **Bible Translations** | **Full church translation set locked (Dec 6, 2026)** | **Confirmed English:** KJV, TPT, AMP, MSG, NIV, NLT, ERV, ASV, BBE. **Confirmed Nigerian Languages:** Hausa, Yoruba, Igbo, Nigerian Pidgin. **Recommended Additions:** NKJV, ESV, NASB, WEB, NET. Public-domain texts (KJV, ASV, BBE, WEB, plus rights-verified public-domain Hausa/Yoruba/Igbo editions) bundle offline; copyrighted versions fetch & cache via church-configured licensed Bible API keys (e.g., API.Bible) or local packs. Active translation is one keystroke away (`T`). |
| **Livestream / OBS Output** | **Fast-follow** (post-v1 core) | Verse projection and booth reliability come first; OBS alpha/lower-thirds and NDI follow on the same output engine. |
| **Booth Topology** | **Single booth PC, multi-monitor** | Operator console on Primary display, Fullscreen Main Output on Projector/LED display, Stage Display on Foldback display. Local WebSocket event bus already supports adding a second Stage PC over LAN later. |
| **Phone Remote** | **Phase 4** | Local WebSocket event bus is built in Phase 1 so the mobile remote plugs straight in during Phase 4. |
| **Layout** | **Right column stacked + Center-only Preview (Dec 7)** | Preview renders in the center area only; right column is a resizable vertical stack of **LIVE OUTPUT** (top) over always-visible **LIVE TRANSCRIPTION** (bottom); AI Pipeline tab is configuration-only; Single/Grid/List view modes per operator in Preview and Live Output. |
| **Library Location** | **User-configurable (`Documents\Jewel City Live` default)** | Resolved per logged-in Windows user at first run; holds SQLite DB, songs, media, backups, models, and logs. Only `config.json` stays in AppData. First launch offers to use an existing library or pick a folder, plus safe Move-Library with removable-drive warning — making booth PC setup copy-and-launch. |

---

## 2. Product Definition & Success Criteria

**Primary User:** Media operator in the booth running a single laptop/PC during:
- Sunday Service (8:30 AM)
- Monday School of the Spirit
- Wednesday Revelation Hour
- Friday Prayer Meeting

**v1 Acceptance Bar (judged in a real service):**
1. **Live Scripture Latency:** Quoted verse on screen within **3 seconds** of the preacher finishing the reference (cited or uncited) on a clean mixer feed.
2. **Hands-Free Sermons:** Operator never opens the Bible browser mid-sermon except to override or refine the AI.
3. **True Offline-First:** A full Sunday runs with **zero internet**. Every core function works offline; cloud AI degrades gracefully to offline/manual mode—never a crash or blank screen.
4. **Power-Flicker Resilience:** Schedule state and active service auto-persist to SQLite; restarting after a power flicker restores the exact schedule.
5. **Volunteer Adoption:** A new volunteer can run a full service after one rehearsal using keyboard shortcuts and the printed operator card.
6. **Quick-Find Speed:** A volunteer who knows EasyWorship lands on any verse keyboard-only, book to verse, in **under 5 seconds** with the exact keystroke rhythm (`Book` → `Space` → `Chapter` → `Space` → `Verse` → `Enter`).
7. **Operator Flow (v1.3):** From a cold start, a volunteer drags a song into the schedule, edits a scripture's text and colour on the schedule item without modifying the master library, previews it, and goes live using customizable shortcuts — surviving a panel layout they rearranged and saved themselves.
8. **Migration (v1.4):** The JCC EasyWorship 7.4.0.7 song library (`970` songs) imports offline with verse/chorus/bridge breaks and sequence intact, duplicate-skip by title, media (`62` images + `10` videos) copied & re-indexed with thumbnails, `.pptx` presentations supported where originals exist, and a dry-run + manual follow-up report for EW-internal presentations (`25` items). EasyWorship must be closed; Bible texts are never extracted from EasyWorship.
9. **Endurance:** Survives a 5-hour session (arrival, rehearsal, two services) without memory leaks or restarts.

---

## 3. Module Breakdown

Permanent specs live in [`specs/`](./specs/):

1. [`specs/01-live-scripture-pipeline.md`](./specs/01-live-scripture-pipeline.md) — Capture → Transcribe → Detect (Pass A offline regex + **Pass B2 offline local embeddings/vector index** + Pass B online Gemini) → Fetch → Project (operator-confirm, auto-project, **detection queue**) + Audit Log & Manual Fallback.
2. [`specs/02-presentation-core.md`](./specs/02-presentation-core.md) — Song Library + **Song Audio/Split Tracks**, Schedule Builder, Scripture Browser (18 translations), Media Library (+ transport controls), Jewel City Theme Engine (**Theme Designer + export/import**), **Lower Thirds & Text Overlays**, Stage Display, Multi-Monitor Output Engine, Operator Deck, Announcements & Urgent Alerts.
3. [`specs/03-agentic-layer.md`](./specs/03-agentic-layer.md) — Lyric Following, Sermon-to-Slides, Sermon Archive (Notes/Quizzes/3-5-7 Day Devotionals), Toggleable Voice Commands, Urgent Alert Broadcast, **First-Launch Guided Onboarding Tour**.
4. [`specs/04-architecture-and-stack.md`](./specs/04-architecture-and-stack.md) — Tauri 2 Rust core, SQLite schema, Local WebSocket Event Bus protocol, Pipeline Engine Trait Boundary, Local Vector Index per installed translation, Hardware & Licensing constraints.

---

## 4. Phased Build Plan

| Phase | Scope | Exit Bar |
| --- | --- | --- |
| **Phase 1: Foundation** | Tauri 2 shell, multi-monitor Output + Stage Display windows, local WebSocket event bus, SQLite store, bundled offline KJV Bible, Song Library, Schedule Builder, Media Library, Jewel City maroon/cream/gold Theme Engine, Operator Deck, Announcements & Alerts, and Pipeline Interface Stubs. | Runs a full Sunday service in manual mode with zero internet. |
| **Phase 2: The Agent** | WASAPI mixer capture + gain/health meter, local `whisper-rs`/`faster-whisper` + cloud Deepgram/Gemini audio engines, Pass A spoken-reference matcher + Pass B Gemini uncited-verse detector, operator-confirm toast + auto-project mode, audit log. | Live verse projection on clean mixer feed (<3 s latency). |
| **Phase 3: Agentic Depth** | Lyric following (confirm-before-turn), sermon-to-slides, sermon archive + notes/quizzes/devotionals, voice commands, OBS alpha/lower-thirds fast-follow. | Full Sunday + post-sermon devotional workflow. |
| **Phase 4: Ship & Remote** | Windows `.exe`/MSI installer, auto-updater, LAN Phone/Tablet Remote deck, operator quick-reference card, 5-hour endurance verification. | Packaged release ready for booth volunteers. |

---

## 5. Gap Analysis & Prioritized Fix List (v1.7 — Dec 7, 2026)

Audited in code against EasyWorship's feature surface and Pewbeam's AI pipeline. Work one task at a time and verify each in the packaged Windows installer while holding the pipeline interface boundary (`Pass B2` slots into the detection interface without touching capture, transcription, or rendering).

### P1 — Before the First Live Sunday
1. **Pass B2 offline semantic/paraphrase detection:** Local embedding model + vector index over every verse of every installed translation, sub-second and 100% offline (Pass B Gemini remains on top as the deeper online reasoning pass).
2. **Detection / Verse Queue:** Held AI detections queue up, can be previewed, reordered, and sent live (also covers EasyWorship-style verse stacking).
3. **Theme Designer + export/import:** Visual theme editor with live slide preview, plus exporting and importing themes as JSON files.
4. **Lower thirds and text overlays:** Name/title straps and topic straps projectable over any live content independently of the main slide flow.
5. **Song audio & split tracks:** Attach audio files to songs with transport controls, section auto-advance, and L/R split-track balance (instruments vs vocals).
6. **Onboarding tour:** First-launch guided tour walking a new volunteer through every panel of the console, restartable from Help.

### P2 — Right Behind Them
7. **Media transport controls:** Full play, pause, loop, and seek controls in both Preview and Live.
8. **Slide transitions:** Configurable slide fade per theme.
9. **Rich per-word formatting:** Bold, underline, size, and colour on selected words inside schedule item editors.
10. **Connection health & idle timeout:** Explicit connection-health status indicator and idle timeout protecting the hall PC.
11. **CCLI integration:** SongSelect search and licence usage reporting.

### P3 — Later / Optional Fast-Follows
12. **Watermark / persistent logo overlay** on outputs, **NDI output**, **OSC remote**, and **auto-update** (Ship phase).

---

## 6. Next Steps in Order (v1.8)

1. **Verify packaged-build fixes in the installed `.exe`:** Confirm library selection → Preview, black logo Output window, reliable close button, HTML5 drag-and-drop, and the newly fixed async EasyWorship importer scan (commit `9ff5b9a`).
2. **Prove EasyWorship migration on the real JCC library:** Close EasyWorship, run dry-run against `C:\Users\Public\Documents\Softouch\Easyworship\JCC`, verify song/media counts and verse breaks, execute real import, and handle manual follow-up presentations.
3. **Work the P1 gap-analysis list one task at a time** (starting with Pass B2 offline semantic detection or whichever P1 item Benedict selects next), verifying each in a rebuilt Windows installer.
4. **Live rehearsal:** Dual-display (`Extend` mode) dress rehearsal at Wednesday Revelation Hour, then Sunday 8:30 AM.
5. **Fold the Dec 8 field round (section 7) into the build order:** B19-B21 with the next installer, B22-B23 right behind them.

---

## 7. Dec 8 Field Round — Benedict's Issues & Additions (v1.8)

Straight from booth testing. Work these alongside the v1.7 gap list; items 1-3 and 5 are booth-reliability and go before anything else on the next build.

### B19 — Main Output window will not close (P1, booth-blocking)
On the primary screen the Main Screen window cannot be closed: clicking its close (X) does nothing, and there is no other visible way to dismiss it.
**Fix:** The Output window's close button must actually close it (and Alt+F4 must too). Closing the output window stops projection and clears the output monitor cleanly (returns to desktop, no black residue, no zombie renderer process). If the intent is for the output window to be console-managed, then the console needs an explicit **Close Output** action and the X must still work; either way "X does nothing" is the bug. Tauri note: a window created with `visible`/`skip_taskbar` options or with `on_window_event` intercepting `CloseRequested` and never resolving it will show exactly this behaviour — audit `OutputWindow`'s close path.

### B20 — Output window must behave like EasyWorship on the taskbar (P1)
EasyWorship shows ONE taskbar entry even though its main output is a separate hidden window. Jewel City Live shows two taskbar entries, and the extra one is a blank tile with no clue what it is, that also refuses to close.
**Fix:** Main Output and Stage Display windows must be **hidden from the taskbar** (`skip_taskbar: true`, `focusable: false` where supported) and must never steal focus on creation, move, or resize. Only the booth console stays in the taskbar. Kill the blank tile: a taskbar-hidden window needs no icon, but while any output window is taskbar-visible it must not render a blank unlabelled preview. Keep console-side controls (open/close/move output between displays) as the way to manage the windows.

### B21 — Drag-and-drop release is sticky on Detected Verses (P1, UX-blocking)
Dragging a scripture captured by AI from the Detected Verses panel (bottom-left of Live Transcription, projected during services) is hard to release: the item must be dragged around repeatedly before it drops, and near-misses don't feel forgiving.
**Fix:** Make drops land first-time: a generous drop-target hit area on the schedule and Preview with visual highlight on hover, a clear drag ghost that follows the pointer exactly (no offset drift), and a low drag-start threshold so intent is registered early. A drop anywhere outside a target must CANCEL cleanly (item returns to source) rather than dangling, and Esc should end a drag. Audit the Detected Verses card's drag handler specifically: custom pointer-event drags are the usual cause of the "wiggle before it releases" feel; prefer the native HTML5 DnD API the rest of the app already uses.

### B22 — Media library: load each category separately (P2, performance)
Media currently loads everything at once (music, images, videos, documents) behind a single view with a filter button, so first load is slow and images and videos load slower than they should.
**Fix:** Category-first loading. Opening Media shows the **Images** tab loading immediately (its items only); switching to Videos loads only videos, audio only audio, and so on. Each category loads on demand, never all at once; thumbnails lazy-load in batches within a category; remember the last category used. The existing filter control can stay on top of the active category, but must never trigger a full-library load.

### B23 — Web / Browser items: browse and project links from inside the app (new feature, P2)
Benedict wants to put links (e.g. a YouTube video) into the service and open them live from within the application, behaving like slides — a real browser surface, not a screenshot.
**Placement (Fo recommendation, confirmed with Benedict):** a dedicated **WEB tab in the left library rail, beside Media** — not inside Media. Media is for local files with transport controls; web items need an address bar, saved links, and live reload, and EasyWorship does exactly this with its own Web tab. Structure: URL bar + list of saved links (name + thumbnail), each addable to the schedule; when a web item goes live it renders in the Main Output as an embedded webview. YouTube links auto-convert to embed URLs (`youtube.com/embed/...`) so they project cleanly; other sites that refuse embedding (X-Frame-Options) show a clear in-output notice instead of a blank frame. Web items are online-only: offline, the item shows a "needs internet" notice and never freezes the output. Songs with a YouTube link can also reference it via the existing song-audio feature later, but the WEB tab is the home for it now.
