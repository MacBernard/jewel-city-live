# Jewel City Live — Product Requirements Document (v1.6 · Pipeline Instructions Locked)

**Target Church:** Jewel City Church, Gombe
**Platform:** Windows 10/11 64-bit desktop application (`.exe`)
**App Name:** Jewel City Live
**Desktop Shell:** Tauri 2 (Rust backend + React/TypeScript frontend)
**Status:** Architectural decisions, translations, Quick-Find, operator experience, EasyWorship 7.4.0.7 migration, configurable Library Location, and Module 1 live scripture pipeline (with compiled `whisper.cpp` offline engine + Pass B Gemini feature flag) built & verified (Dec 7, 2026)

---

## 1. Locked Architectural Decisions

| Decision | Selection | Rationale |
| --- | --- | --- |
| **Desktop Shell** | **Tauri 2** (Rust core) | Smaller `.exe`, native Windows audio capture (`cpal`/WASAPI), clean Rust Whisper bindings (`whisper-rs`), embedded SQLite (`rusqlite`), native multi-monitor window management. |
| **App Name** | **Jewel City Live** | Official working and release title. |
| **Bible Translations** | **Full church translation set locked (Dec 6, 2026)** | **Confirmed English:** KJV, TPT, AMP, MSG, NIV, NLT, ERV, ASV, BBE. **Confirmed Nigerian Languages:** Hausa, Yoruba, Igbo, Nigerian Pidgin. **Recommended Additions:** NKJV, ESV, NASB, WEB, NET. Public-domain texts (KJV, ASV, BBE, WEB, plus rights-verified public-domain Hausa/Yoruba/Igbo editions) bundle offline; copyrighted versions fetch & cache via church-configured licensed Bible API keys (e.g., API.Bible) or local packs. Active translation is one keystroke away (`T`). |
| **Livestream / OBS Output** | **Fast-follow** (post-v1 core) | Verse projection and booth reliability come first; OBS alpha/lower-thirds and NDI follow on the same output engine. |
| **Booth Topology** | **Single booth PC, multi-monitor** | Operator console on Primary display, Fullscreen Main Output on Projector/LED display, Stage Display on Foldback display. Local WebSocket event bus already supports adding a second Stage PC over LAN later. |
| **Phone Remote** | **Phase 4** | Local WebSocket event bus is built in Phase 1 so the mobile remote plugs straight in during Phase 4. |
| **Library Location** | **User-configurable (`Documents\Jewel City Live` default)** | Resolved per logged-in Windows user at first run; holds SQLite DB, songs, media, backups, and models. Only `config.json` stays in AppData. First launch offers to use an existing library or pick a folder, plus safe Move-Library with removable-drive warning — making booth PC setup copy-and-launch. |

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

1. [`specs/01-live-scripture-pipeline.md`](./specs/01-live-scripture-pipeline.md) — Capture → Transcribe → Detect (Pass A offline + Pass B online) → Fetch → Project + Audit Log & Manual Fallback.
2. [`specs/02-presentation-core.md`](./specs/02-presentation-core.md) — Song Library, Schedule Builder, Scripture Browser, Media Library, Jewel City Theme Engine, Stage Display, Multi-Monitor Output Engine, Operator Deck, Announcements & Urgent Alerts.
3. [`specs/03-agentic-layer.md`](./specs/03-agentic-layer.md) — Lyric Following, Sermon-to-Slides, Sermon Archive (Notes/Quizzes/3-5-7 Day Devotionals), Toggleable Voice Commands, Urgent Alert Broadcast.
4. [`specs/04-architecture-and-stack.md`](./specs/04-architecture-and-stack.md) — Tauri 2 Rust core, SQLite schema, Local WebSocket Event Bus protocol, Pipeline Engine Trait Boundary, Hardware & Licensing constraints.

---

## 4. Phased Build Plan

| Phase | Scope | Exit Bar |
| --- | --- | --- |
| **Phase 1: Foundation** | Tauri 2 shell, multi-monitor Output + Stage Display windows, local WebSocket event bus, SQLite store, bundled offline KJV Bible, Song Library, Schedule Builder, Media Library, Jewel City maroon/cream/gold Theme Engine, Operator Deck, Announcements & Alerts, and Pipeline Interface Stubs. | Runs a full Sunday service in manual mode with zero internet. |
| **Phase 2: The Agent** | WASAPI mixer capture + gain/health meter, local `whisper-rs`/`faster-whisper` + cloud Deepgram/Gemini audio engines, Pass A spoken-reference matcher + Pass B Gemini uncited-verse detector, operator-confirm toast + auto-project mode, audit log. | Live verse projection on clean mixer feed (<3 s latency). |
| **Phase 3: Agentic Depth** | Lyric following (confirm-before-turn), sermon-to-slides, sermon archive + notes/quizzes/devotionals, voice commands, OBS alpha/lower-thirds fast-follow. | Full Sunday + post-sermon devotional workflow. |
| **Phase 4: Ship & Remote** | Windows `.exe`/MSI installer, auto-updater, LAN Phone/Tablet Remote deck, operator quick-reference card, 5-hour endurance verification. | Packaged release ready for booth volunteers. |

---

## 5. Locked Next Steps (v1.6 — Dec 7, 2026)

1. **Prove the migration on the real library:** Close EasyWorship. Run the EasyWorship 7.4.0.7 importer against `C:\Users\Public\Documents\Softouch\Easyworship\JCC` in dry-run first, spot-check verse/chorus order and media counts, execute the real import, and work through EW-internal presentations on the Manual Follow-Up Report.
2. **Light up the AI pipeline (Module 1 complete):** Native WASAPI selectable input device + live gain/dBFS meter + signal health, compiled `whisper.cpp` (`whisper-rs`) offline streaming engine with in-app model downloader (`tiny.en` / `base.en` / `small.en` / `medium.en`), Pass A offline spoken/written reference matcher, Pass B Gemini translation-aware detector (all 18 translations, silent until Gemini API key is pasted in Booth Settings), confirm-to-project (`Y`/`N` + per-service auto-project), and SQLite/CSV audit log. **Prerequisites:** paste Gemini API key from `aistudio.google.com` in Booth Settings; use laptop mic for testing today and direct mixer line-in on Sunday.
3. **Leave dev mode:** Download and install the GitHub Actions-built Windows `.exe` / `.msi` installer (now compiled with `--features local-whisper`) on the booth PC and copy-and-launch the portable `Documents\Jewel City Live` data library folder.
4. **The live rehearsal:** Run a full service on dual displays (`Extend` mode) at Wednesday Revelation Hour as the dress rehearsal, then Sunday 8:30 AM.
