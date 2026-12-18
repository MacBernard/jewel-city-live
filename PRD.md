# Jewel City Presenter — Product Requirements Document (v1.42 · + Dec 18 Fix List Stage D B53d: Shift+Enter Starts a New Slide)

**Target Church:** Jewel City Church, Gombe
**Platform:** Windows 10/11 64-bit desktop application (`.exe` / `.msi`)
**App Name:** Jewel City Presenter (renamed from Jewel City Live, Dec 8, 2026)
**Desktop Shell:** Tauri 2 (Rust backend + React 19 / TypeScript / Tailwind CSS v4 frontend)
**Status:** v1.15 (Dec 10, 2026) — adds Benedict's Dec 10 field round (`B34`): web-link live-output embed fix, on-screen lower-thirds panel, window-state memory, one-row tab strip, live theme previews. — Core presentation console, EasyWorship 7.4.0.7 migration, 18-translation Bible store, Pass A + **Pass B2 offline semantic/paraphrase detection** + Pass B Gemini, **Pewbeam-style Live Transcript** with 1-click `Online` / `Offline` switching, Book+Chapter auto-queueing, Daily Transcript History & exports, Slide Auto-Fit, full-stack Audit (`docs/AUDIT.md`) + Wave 1 & Bug 17 live-Sunday hardening, Jewel City Presenter brand rename (`a66c718`), Benedict's Dec 8 field round (`B19`–`B23`) locked, and the **offline Strong's Word Study lexicon** (§12, `df00470`+).

---

## 1. Locked Architectural Decisions

| Decision | Selection | Rationale |
| --- | --- | --- |
| **Desktop Shell** | **Tauri 2** (Rust core) | Smaller `.exe`, native Windows audio capture (`cpal`/WASAPI), native Rust Whisper bindings (`whisper-rs` / `whisper.cpp` with GGML AVX2/FMA Release optimization), embedded SQLite (`rusqlite`), native multi-monitor window management. |
| **App Name & Brand** | **Jewel City Presenter** (renamed from Jewel City Live, Dec 8, 2026, Benedict) | Official working and release title everywhere: titlebars, About, installer/exe name (`tauri.conf.json` productName), reports, operator card. Transparent blue Diamond logo chip in titlebar; Sanctuary Midnight background on standby logo screen. On Dec 11, 2026 the data folder, database and backup names were renamed too (`Documents\Jewel City Presenter`, `jewel_city_presenter.db`, `jewel_city_presenter_backup_*.db`); the app auto-migrates a legacy `Jewel City Live` folder and DB on first launch, and backup restore accepts both names. |
| **App Chrome vs. Output Theme** | **Neutral dark/blue console chrome; Maroon/Gold reserved for projected output & logo** | Keeps operator console crisp and readable in a dim booth while preserving Jewel City's royal maroon/gold identity on Main Output, Stage Display, and OBS lower thirds. |
| **Bible Translations** | **Full church translation set locked (Dec 6, 2026)** | **Confirmed English:** KJV, TPT, AMP, MSG, NIV, NLT, ERV, ASV, BBE. **Confirmed Nigerian Languages:** Hausa, Yoruba, Igbo, Nigerian Pidgin. **Recommended Additions:** NKJV, ESV, NASB, WEB, NET. Public-domain texts (KJV, ASV, BBE, WEB, plus rights-verified public-domain Hausa/Yoruba/Igbo editions) bundle offline; copyrighted versions fetch & cache via church-configured licensed Bible API keys (e.g., API.Bible) or local packs. Active translation is one keystroke away (`T`). |
| **Live Transcription Modes** | **1-click `Online` (Gemini Audio / Deepgram) + `Offline` (`whisper.cpp`)** | **Online** runs at 0% local CPU with dynamic Gemini Flash model auto-discovery (`/v1beta/models`), 2s live chunk streaming (or <300ms WebSocket with Deepgram Nova-3), and permissive `-56 dBFS` VAD for quiet laptop mics. **Offline** runs 100% locally via `whisper-rs` with poison-safe RAM-cached `WhisperContext`, adaptive noise-floor VAD, 90s load watchdog, runtime AVX2/FMA check, and strict single-worker gating. |
| **Livestream / OBS Output** | **Fast-follow** (OBS Alpha Lower Thirds live; NDI planned) | Verse projection and booth reliability come first; transparent OBS browser-source lower thirds (`?view=obs`) are live on the same output engine. |
| **Booth Topology** | **Single booth PC, multi-monitor** | Operator console on Primary display, Fullscreen Main Output on Projector/LED display, Stage Display on Foldback display. Local WebSocket event bus already supports adding a second Stage PC over LAN later. |
| **Phone Remote** | **Phase 4** | Local WebSocket event bus is built in Phase 1 so the mobile remote plugs straight in during Phase 4. |
| **Layout** | **Right column stacked + Center-only Preview + Docked Detected Verses** | Preview renders in the center area only; left column stacks **Service Schedule** over **Detected Verses** (with 2-line verse preview and 1-click `Present` / `+ Queue`); right column stacks **LIVE OUTPUT** over always-visible Pewbeam-style **LIVE TRANSCRIPT** (4-bar audio meter, `MM:SS` timer, 1-click `Online`/`Offline` toggle, bottom-anchored streaming phrase pill, collapsible `Diag` bar); AI Pipeline tab is configuration-only; Single/Grid/List view modes per operator in Preview and Live Output. |
| **Library Location** | **User-configurable (`Documents\Jewel City Presenter` default)** | Resolved per logged-in Windows user at first run; holds SQLite DB, songs, media, backups, models, transcripts, and logs (`logs\transcription_pipeline.log`). Only `config.json` stays in AppData. First launch offers to use an existing library or pick a folder, plus safe Move-Library with removable-drive warning — making booth PC setup copy-and-launch. |

---

## 2. Product Definition & Success Criteria

**Primary User:** Media operator in the booth running a single laptop/PC during:
- Sunday Service (8:30 AM)
- Monday School of the Spirit
- Wednesday Revelation Hour
- Friday Prayer Meeting

**v1 Acceptance Bar (judged in a real service):**
1. **Live Scripture Latency:** Quoted verse on screen within **3 seconds** of the preacher finishing the reference (cited or uncited) on a clean mixer feed.
2. **Hands-Free Sermons:** Operator never opens the Bible browser mid-sermon except to override or refine the AI; mentioning a Book + Chapter without a verse (e.g., *"Genesis 8"*) auto-queues verse 1 into the schedule without hijacking the live projector.
3. **True Offline-First:** A full Sunday runs with **zero internet**. Every core function (Bible browser, Pass A regex, Pass B2 offline semantic vector index across 124,329+ verses, Offline Whisper, songs, media, schedule) works offline; cloud AI degrades gracefully to offline/manual mode—never a crash or blank screen (`AppErrorBoundary` recovery guard).
4. **Power-Flicker Resilience:** Schedule state, active service, and daily append-only transcripts auto-persist to disk/SQLite; restarting after a power flicker restores the exact schedule.
5. **Volunteer Adoption:** A new volunteer can run a full service after one rehearsal using keyboard shortcuts and the printed operator card.
6. **Quick-Find Speed:** A volunteer who knows EasyWorship lands on any verse keyboard-only, book to verse, in **under 5 seconds** with the exact keystroke rhythm (`Book` → `Space` → `Chapter` → `Space` → `Verse` → `Enter`).
7. **Operator Flow (v1.3):** From a cold start, a volunteer drags a song into the schedule, edits a scripture's text and colour on the schedule item without modifying the master library, previews it, and goes live using customizable shortcuts — surviving a panel layout they rearranged and saved themselves.
8. **Migration (v1.4):** The JCC EasyWorship 7.4.0.7 song library (`970` songs) imports offline with verse/chorus/bridge breaks and sequence intact, duplicate-skip by title, media (`62` images + `10` videos) copied & re-indexed with thumbnails, `.pptx` presentations supported where originals exist, and a dry-run + manual follow-up report for EW-internal presentations (`25` items). EasyWorship must be closed; Bible texts are never extracted from EasyWorship.
9. **Endurance:** Survives a 5-hour session (arrival, rehearsal, two services) without memory leaks, layout jitter, or restarts.

---

## 3. Module Breakdown

Permanent specs live in [`specs/`](./specs/), and the full forensic audit lives in [`docs/AUDIT.md`](./docs/AUDIT.md):

1. [`specs/01-live-scripture-pipeline.md`](./specs/01-live-scripture-pipeline.md) — Capture (WASAPI + WebAudio up to `16x` / `+24 dB` gain) → Transcribe (`Online` Gemini Audio / Deepgram Nova-3 + `Offline` `whisper.cpp`) → Detect (Pass A offline spoken-mode regex + **Pass B2 offline local semantic/paraphrase vector index** + Pass B online Gemini) → Fetch → Project (operator-confirm, auto-project, **Detected Verses queue + Book+Chapter auto-queue**) + Daily Transcript History (`.txt`/`.md`/`.srt`), Audit Log & Simulator.
2. [`specs/02-presentation-core.md`](./specs/02-presentation-core.md) — Song Library + **Song Audio/Split Tracks**, Schedule Builder, Scripture Browser (18 translations + book-boosted concept search), Media Library (+ category-first loading & transport controls), **Web / Browser Tab** (`B23`), Shared Slide Auto-Fit & Balanced Line Wrap, Jewel City Theme Engine (**Theme Designer + export/import**), **Lower Thirds & Text Overlays**, Stage Display, Multi-Monitor Output Engine, Operator Deck, Announcements & Urgent Alerts.
3. [`specs/03-agentic-layer.md`](./specs/03-agentic-layer.md) — Lyric Following (forward tie-break & raw-margin guard), Sermon-to-Slides, Sermon Archive (Notes/Quizzes/3-5-7 Day Devotionals), Toggleable Voice Commands (with optional wake word + Pewbeam-style `"give me KJV"` / `"next verse"` / `"previous verse"`), Urgent Alert Broadcast, **First-Launch Guided Onboarding Tour**.
4. [`specs/04-architecture-and-stack.md`](./specs/04-architecture-and-stack.md) — Tauri 2 Rust core, SQLite schema, Local WebSocket Event Bus protocol, Pipeline Engine Trait Boundary, Local Vector Index per installed translation, Hardware & Licensing constraints.

---

## 4. Phased Build Plan

| Phase | Scope | Status & Exit Bar |
| --- | --- | --- |
| **Phase 1: Foundation** | Tauri 2 shell, multi-monitor Output + Stage Display windows, local WebSocket event bus, SQLite store, bundled offline Bibles (KJV/ASV/BBE/WEB), Song Library, Schedule Builder, Media Library, Jewel City Theme Engine, Operator Deck, Announcements & Alerts, EasyWorship 7.4.0.7 importer. | **Shipped** — Runs a full Sunday service in manual mode with zero internet. |
| **Phase 2: The Agent** | WASAPI + WebAudio capture (`16x` gain, adaptive VAD, 10 Hz stabilized meter), `Online` Gemini Audio (dynamic Flash model discovery, 2s live streaming) + Deepgram Nova-3 + `Offline` `whisper.cpp` (GGML AVX2/FMA Release, RAM cache, 90s watchdog, runtime SIMD check), Pass A + Pass B2 (124,329+ verses offline) + Pass B Gemini, Pewbeam-style Live Transcript + Detected Verses cards + Book+Chapter auto-queue, Daily Transcript History & exports, Audit Log. | **Shipped & Hardened (`a50ef35`)** — Live verification in progress on booth PC (`i5-6200U`). |
| **Phase 3: Agentic Depth** | Lyric following (confirm-before-turn), sermon-to-slides, sermon archive + notes/quizzes/devotionals, natural & wake-guarded voice commands, OBS alpha/lower-thirds. | **Core Shipped** — Full Sunday + post-sermon devotional workflow ready for rehearsal. |
| **Phase 4: Ship & Remote** | Windows `.exe`/MSI installer (GitHub Actions CI), LAN Phone/Tablet Remote deck, operator quick-reference card, Wave 2 polish, 5-hour endurance verification, auto-updater. | **CI Installers Live** — Field-round fixes (`B19`–`B23`) & endurance next. |

---

## 5. Gap Analysis & Prioritized Status (v1.8 — Dec 8, 2026)

Audited in code against EasyWorship's feature surface, Pewbeam's AI pipeline, and our full-stack forensic audit ([`docs/AUDIT.md`](./docs/AUDIT.md)).

### Shipped Since v1.7 ✅
- ✅ **Pass B2 offline semantic/paraphrase detection:** Hybrid BM25 + rarity-aware + order-of-appearance local vector index across all 4 bundled Bibles (`124,329` verses, `<30 ms` offline) + incremental indexing for downloaded translations.
- ✅ **Pewbeam-style Live Transcript & Detected Verses Queue:** Bottom-anchored streaming phrase pill with pulsing live dot, 4-bar audio meter, `MM:SS` session timer, 1-click `Online` / `Offline` toggle pill, collapsible `Diag` strip, 10 Hz jitter-free meter + 2.5s quiet hysteresis, Book+Chapter auto-queueing, and 1-click `▶ Present` / `+ Queue` Detected Verses cards with 2-line Bible text previews.
- ✅ **Daily Transcript History & Exports (Item 15):** Append-only daily transcript persistence across multiple Listen sessions with `.txt`, `.md`, and `.srt` exports.
- ✅ **Slide Auto-Fit & Balanced Line Wrap (Item 17):** Shared layout engine tested on long verses (Esther 8:9) at `1366×768` and `1920×1080`, plus `SlideCanvas` `ResizeObserver` DPI scaling.
- ✅ **Live-Sunday Safety Hardening (Wave 1 + Bugs 13–17):** Dynamic Gemini Flash model discovery (eliminating HTTP 404), permissive Online VAD for quiet laptop mics, 250 ms WASAPI→WebAudio settle + `getUserMedia` retry, GGML AVX2/FMA Release `whisper.cpp` with poison-safe RAM cache, 90s watchdog, runtime AVX2 capability check, verbatim Tauri error reporting, strict single-worker gate, `AppErrorBoundary` white-screen protection, and sandboxed feed `<iframe>`s.
- ✅ **Brand Rename (`a66c718`):** Renamed to **Jewel City Presenter** across titlebars, installer/exe metadata, reports, and operator card; transparent titlebar Diamond logo chip and Sanctuary Midnight standby screen.
- ✅ **Countdown / Timer Alerts:** EasyWorship-style pre-service countdown driven from the Stage Timer card, projectable to the Main Output full-screen or as a corner overlay over live content, with a live remaining readout and a pulsing `TIME UP` alert at expiry in the console, on Stage Display, and on the projector; display mode (Off / Corner / Full) persists across restarts.
- ✅ **AI Quick Content Slides:** New “Quick Content” tab in Agentic Studio: a short brief (announcements, welcome, programs) becomes clean themed presentation slides via Gemini (max 6 words per heading, 30 per body), with deterministic offline line-split fallback, preview, and one-click Add All to Schedule.

### P1 — Before the First Live Sunday
- **Dec 8 Field Round booth blockers (Section 7):** `B19` (Output window close), `B20` (EasyWorship-style single taskbar entry), `B21` (smooth Detected Verses drag-and-drop release).
1. **Theme Designer + export/import:** Visual theme editor with live slide preview, plus exporting and importing themes as JSON files.
2. **Lower thirds and text overlays:** Name/title straps and topic straps projectable over any live content independently of the main slide flow.
3. **Song audio & split tracks:** Attach audio files to songs with transport controls, section auto-advance, and L/R split-track balance (instruments vs vocals).
4. **Onboarding tour:** First-launch guided tour walking a new volunteer through every panel of the console, restartable from Help.

### P2 — Right Behind Them
- **Dec 8 Field Round additions (Section 7):** `B22` (Media library per-category lazy loading), `B23` (dedicated **WEB** tab for embedded YouTube/web links).
5. **Wave 2 Audit Refinements (`docs/AUDIT.md`):** Deferred until Online & Offline live transcription are confirmed smooth on the booth PC.
6. **Media transport controls:** Full play, pause, loop, and seek controls in both Preview and Live.
7. **Slide transitions:** Configurable slide fade per theme.
8. **Rich per-word formatting:** Bold, underline, size, and colour on selected words inside schedule item editors.
9. **Connection health & idle timeout:** Explicit connection-health status indicator and idle timeout protecting the hall PC.
10. **CCLI integration:** SongSelect search and licence usage reporting.

### P3 — Later / Optional Fast-Follows
11. **Watermark / persistent logo overlay** on outputs, **NDI output**, **OSC remote**, **generic non-AVX2 CI artifact**, and **auto-update** (Ship phase).

---

## 6. Next Steps in Order (v1.8)

1. **Fold the Dec 8 field round (Section 7) into the immediate build order:** Land `B19`–`B21` (Output window close, single taskbar entry, smooth Detected Verses drag-release) next, followed by `B22`–`B23` (per-category Media loading & dedicated WEB tab).
2. **Confirm Online + Offline live transcription on build `a50ef35`+:** Verify `Online` (`Gemini Audio`) streaming every ~2 s with `In gated > 0` and live Pass A / Pass B2 detections (Psalm 23, Hebrews 7:26, Ephesians 1:4–5, Genesis 8 auto-queue), and verify `Offline` (`tiny.en`) stability with `CPU SIMD check: avx2=true`.
3. **Work remaining P1 gap-analysis items one at a time** (Theme Designer, Lower Thirds, Song Audio/Split Tracks, Onboarding Tour) and decide on Wave 2 (`docs/AUDIT.md`) once Online + Offline live tests are verified.
4. **Live rehearsal:** Dual-display (`Extend` mode) dress rehearsal at Wednesday Revelation Hour, then Sunday 8:30 AM.

---

## 7. Dec 8 Field Round — Benedict's Issues & Additions (v1.8)

Straight from booth testing. Work these alongside the v1.7 gap list; items 1-3 and 5 are booth-reliability and go before anything else on the next build.

### B19 — Main Output window will not close (P1, booth-blocking)
On the primary screen the Main Screen window cannot be closed: clicking its close (X) does nothing, and there is no other visible way to dismiss it.
**Fix:** The Output window's close button must actually close it (and Alt+F4 must too). Closing the output window stops projection and clears the output monitor cleanly (returns to desktop, no black residue, no zombie renderer process). If the intent is for the output window to be console-managed, then the console needs an explicit **Close Output** action and the X must still work; either way "X does nothing" is the bug. Tauri note: a window created with `visible`/`skip_taskbar` options or with `on_window_event` intercepting `CloseRequested` and never resolving it will show exactly this behaviour — audit `OutputWindow`'s close path.

### B20 — Output window must behave like EasyWorship on the taskbar (P1)
EasyWorship shows ONE taskbar entry even though its main output is a separate hidden window. Jewel City Presenter shows two taskbar entries, and the extra one is a blank tile with no clue what it is, that also refuses to close.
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


---

## 8. Dec 8 Evening Round — Feeds, Themes, Text Controls (v1.9)

Straight from Benedict after testing the `Feeds` stub (`+ Feed`, Media tab). Feeds first, themes right behind; B28 merges into the Item 17 auto-fit brief already queued for Antigravity.

### B24 — A web feed must open as a real, browsable page (P1, feeds-blocking)
Today a feed item only stores a link and a name; clicking it as a slide opens nothing. Benedict wants to BROWSE it: clicking the feed slide opens the website live, and he can scroll within the slide and move around the page.
**Fix:** A web feed, in Preview and when projected live, renders an embedded interactive browser — operator scroll, click and navigation inside the slide, mirrored on the Main Output. The address stays editable; page state holds while the item is live. YouTube and embeddable sites project directly; sites that refuse embedding show a clear in-output notice instead of a blank frame. Offline shows a "needs internet" notice, never a freeze. Keep feed webviews sandboxed (no page scripts reaching app state).

### B25 — Device feeds: cameras and external video inputs (P1, new capability)
Feeds are not web-only. Like EasyWorship, any video source feeding the PC becomes a feed that goes live as easily as a media item:
- **Built-in webcam and USB cameras.**
- **HDMI / USB-C capture devices** (HDMI-to-USB capture cards), including Thunderbolt docks.
- **Phone-as-camera over USB** (a phone in webcam mode appears to Windows as a standard UVC camera).
**Spec:** `+ Feed` offers a source picker listing detected video devices (name, resolution, fps); a device feed is added once and reused like any library item; going live keeps latency low and steady. A device unplugged mid-service fails safe with a clear notice (black or last frame, never a crash of the output). Enumeration in Rust (DirectShow/Media Foundation) or the webview's device APIs — pick one path and stick to it.

### B26 — Right-click → Copy on scripture and song text (P2)
Right-clicking a scripture (browser, schedule item, preview or live text) or a song offers **Copy** (text to clipboard). Scripture also gets **Copy reference** (e.g. `John 3:16 (KJV)`). Keyboard equivalents welcome (Ctrl+C with a selection).

### B27 — Wider font list in the Theme Designer — Arial Black named (P2)
The font picker is too thin. Add a proper Windows font set with **Arial Black** called out by name, plus Arial, Calibri, Cambria, Candara, Constantia, Corbel, Georgia, Impact, Segoe UI (incl. Semibold/Black), Tahoma, Times New Roman, Trebuchet MS, Verdana. Fonts must resolve safely on any booth PC (bundle where licence allows, fall back cleanly elsewhere). Custom font-file upload can follow later.

### B28 — Theme auto-fit, arrangement and text-position control (P1 — merges into the Item 17 auto-fit brief)
**Shipped Dec 9 (~10:30 AM WAT round), Benedict's field asks:** (1) **Margins in the theme editor** — per item type, Top margin / Bottom margin / Side margins sliders (0–15/18%), applied live on `SlideCanvas` (defaults keep today's 6.5/8% spacing). (2) **Footer control** — per item type: Default (each item's own footer line, e.g. the scripture reference) / **No footer** / Custom text; new song, announcement and presentation slides no longer force a "Jewel City Church Gombe" footer. (3) **Auto-Resize to Fit toggle** — On = EasyWorship-style fitting: long slides shrink to fit (existing Item 17 heuristic + fitted cache) and short slides **grow toward filling the slide** (up to 1.35× the theme size or the rule's max font), so a lone verse reads big and a 4-verse slide still fits; Off = the theme's fixed font size, no resizing. All three live in `ThemeEditorModal` with the preview reflecting margins, footer mode and fitting.
Still open from the deep brief: song balanced multi-slide auto-break and per-element placement beyond margins/alignment.
Current auto-fit/resize feels disorganised. The bar is EasyWorship:
- **Scripture slides:** structured arrangement — the book and reference render as their own positioned section, separate from the verse body (which can be multi-verse and paginated).
- **Songs:** long content auto-breaks into multiple slides that fit the screen, balanced (no cut words, no widows), instead of one whole overflowing slide.
- **Inside the theme editor, control of how text sits:** fit mode (shrink-to-fit vs fixed size), font size, line spacing, padding/margins, per-element placement (title, body, translation tag, footer) and a live preview of the fitting result.
This is the deep version of the Item 17 auto-fit/auto-arrangement prompt Benedict is queuing for Antigravity — fold this detail into that brief rather than building it twice.

### B29 — Tab restructure: Agentic Studio under Settings; new Presentation tab (P2)
The library rail currently has: Scripture, Songs, Media, Themes, Alerts & Stage, AI Pipeline, Transcripts, Agentic Studio. Benedict's call, Dec 8 evening:
- **Agentic Studio is not a tab.** Move it under **Settings** (it is tooling/configuration, not a service-run library), reachable from there and anywhere it is currently launched.
- **Replace it with a Presentation tab.** The software has no presentation section today. The Presentation tab is a first-class section for slide-deck content: imported PowerPoint (`.pptx`) decks (including the EasyWorship manual-follow-up presentations), Sermon-to-Slides decks produced by the agentic layer, and advert/announcement decks — each addable to the schedule and presentable with the same slide navigation, theming and view modes as songs and scriptures.
**Acceptance:** Agentic Studio lives under Settings and opens with no feature loss; the rail shows Presentation in its place; a `.pptx` deck lands in Presentation, adds to the schedule, and projects slide by slide.


## 9. Dec 9 Morning Round — Theme Editor & Deck Archive (v1.10)

Field feedback Dec 9 ~9:55 AM WAT, after the `64bb4dd` build was installed on the booth PC (screenshot-verified: Themes tab editor, Presentation tab, Scripture Manage screen).

### B30 — EasyWorship-style Theme editor: full formatting + live-preview modal (P1)
The Themes tab inline editor was cramped and thin: no bold/italic/underline, no justified alignment, colours hard to reach, and settings had to be re-edited per item after placing it in the schedule. Benedict's ask: an EasyWorship-style "Edit Theme" popup with everything in one place and a live preview of what is being set up.
**Shipped (Dec 9):** new `ThemeEditorModal.tsx`. Per item type (Scripture / Song / Slide / Announcement): font family (full 16-font list incl. Arial Black), size slider (28–96px), alignment Left / Center / Right / **Justified**, position Top / Middle / Bottom, **Bold / Italic / Underline** toggles, Text colour + Accent colour pickers, theme-wide Background start/end colours, Text Shadow and UPPERCASE-title toggles — with a **live sample-slide preview** rendering heading/body/footer in the active rule's exact styling (background gradient, alignment, position, weight, colour, shadow). The inline editor is replaced by an "Edit Theme" launcher; Save commits via `onUpdateTheme`. Model: `ThemeStyleRule.align` widened to include `"justify"`, new optional `italic` / `underline` flags; `SlideCanvas` applies both to slide bodies.

### B31 — Presentation deck archive (P1)
The Presentation tab only offered creation surfaces; decks disappeared once added to a schedule. Benedict: "it does not have the archive of what has been created."
**Shipped (same round):** generated Sermon-to-Slides decks save with "Save deck to archive" into a persisted `presentations` collection (`SavedDeck`: id, name, slides, timestamps; loaded on boot alongside `sermon_archives`). A "Saved decks" card on the Presentation tab lists every saved deck (name, slide count, saved date) with **Add to schedule** (rebuilds schedule items via `sermonSlidesToScheduleItems`) and delete.

### Translations — how the locked translations unlock (answered, no build needed)
Scripture › Manage shows KJV/WEB/ASV/BBE loaded (4/18); NIV, NLT, AMP, MSG, ERV show "NEEDS API KEY"; TPT "UNAVAILABLE". Both unlock routes already exist in the app:
1. **API.Bible key (free):** api.bible (American Bible Society) carries NIV, NLT, AMP, MSG, ERV and more behind a free non-commercial tier. Register at api.bible, enable the wanted versions in the API.Bible dashboard, then paste the key in Settings — the API.Bible key field already exists there, and the Manage cards fetch live from it.
2. **Local JSON pack:** public-domain translations import with the JSON button (format: array of books with `chapters[][]`).
TPT is not on the API.Bible standard catalog — publisher clearance (Broadstreet Publishing) or a church JSON pack is the only route.

## 10. Dec 9 Round 2 — Theme Margins, Footer & Auto-Fit Controls (v1.11)

Benedict's Dec 9 ~10:26 AM WAT round (voice notes), folded into B28 as above.

### B32 — Margin, footer and auto-fit controls in the theme editor (P1)
- **Margins:** `ThemeStyleRule` gains optional `marginTopPct` / `marginBottomPct` / `marginXPct` (defaults 6.5 / 6.5 / 8, so existing themes render unchanged until edited). `SlideCanvas` uses them for the content box; sliders in `ThemeEditorModal`.
- **Footer:** `ThemeStyleRule.footerMode` (`default` | `none` | `custom`) + `footerText`. `SlideCanvas` hides the footer on `none`, replaces it with `footerText` on `custom`. New slides in the EasyWorship editor and Sermon-to-Slides church-name-only footers start empty.
- **Auto-Resize to Fit:** `ThemeStyleRule.autoFit` (default on). Off pins the body to the theme's fixed size (ignores the fitted cache and shrink heuristic). On keeps Item 17 fit-down and adds grow-to-fill for short content, capped by `maxFontSizePx` when set, else 1.35× the theme size.
**Acceptance:** themes unchanged by default; the three controls appear per item type with live preview; a multi-verse scripture fits without overflow and a single-verse scripture fills its space.
**Follow-up fix (same day):** the live output kept a slide snapshot from Go Live, so saving a theme never restyled what was already projecting — Benedict's "saved but it doesn't take effect" report. `OperatorDeck` now re-renders the live item's slides in place whenever themes, theme assignments or library data change, preserving the operator's slide position (one-off media pushes keep their snapshot). Second gap found the same hour: quick-find Go Live lives are `preview-*` override items outside schedules, and the first fix missed them — that was why scriptures stayed stale while schedule-based songs updated; the rebuild now resolves the live item from schedules or the preview override, with a renderer regression test (`themeReflection.test.ts`) locking in that a saved theme edit reaches scripture slides. Also clarified: each item type follows its own DEFAULT THEME PER ITEM TYPE dropdown — song slides follow the Songs dropdown, which was still on Jewel City Royal in the field screenshot.

## 11. Dec 9 Evening Round — Theme Font Size Controls Auto-Fit (v1.12)
Field feedback: moving the theme font-size slider (up or down) appeared to do nothing on scriptures, songs and presentations. Root cause: the Auto-Fit engine capped text at the theme size and shrank long content to whatever fits, so any slider position at or above the natural fit size changed nothing. Fix (B33), anchored on the Item 17 requirement "fit-down only from the theme max, split rather than shrink":
- Content that fits at the theme size renders exactly at the theme size (was already true).
- Shrink is capped at 20% below the theme size; anything that would shrink deeper now splits across slides instead (was: shrink all the way to the 30/32/36 readable floor before splitting).
- Unsplittable leftovers (single giant line/word) still fall back to the readable minimum.
- The fit box now measures against the theme's own margins (B28 sliders) instead of hardcoded 8%/6.5%, so margin settings affect fitting the same way SlideCanvas pads (CSS resolves padding % against box width; the measurer mirrors that).
- Fit cache key versioned to v2 and now carries font size, min/max bounds and margins, so every theme edit re-fits instead of serving stale chunks.
- Regression tests (themeFontControl.test.ts): theme size renders exactly when content fits; raising the theme size raises fitted sizes via splitting; the 20% shrink floor; margins change the measured box. 97/97 tests.
Still true: per-item manual font size (EasyWorship editor) and per-item Auto-Fit Off override the theme for that item by design; imported presentation/media snapshots keep their frozen look.

---

## 12. Dec 9 Night Round — Offline Strong's Word Study (v1.14)

**Shipped ✅** A complete offline Greek & Hebrew lexicon (word study) with zero network dependence and zero API keys:

- **Data (public-domain, ships with the app):** `scripts/build_lexicon.py` compiles the KJV with inline Strong's tags (all **31,102 verses**, **326,681** `[H####]/[G####]` references) and the Strong's Hebrew/Greek dictionary (**12,040 entries**: original word, transliteration, part of speech, definition, KJV renderings) into two gzipped bundles in `public/lexicon/` (~2.6 MB total). The regex-based extractor survives the source repo's JSON escaping defects, and a data-integrity test pins the verse count, spot verses (Gen 1:1, John 3:16), and famous entries (H430, G26, G5485).
- **Store (`src/lib/lexiconStore.ts`):** on-demand `fetch` + `DecompressionStream` loading with in-memory verse index and a sorted search index; Strong's-number canonicalization (`h0430` → `H430`), word-tap token parsing (multi-ref words like `created[H1254][H853]` keep both references), and transliteration/definition/full-text search.
- **UI (new `Lexicon` dock tab, `src/components/LexiconView.tsx`):** browse any verse book/chapter/verse with tagged words underlined (amber = Hebrew OT, blue = Greek NT); tap a word for its full entry (original script with correct right-to-left Hebrew rendering, transliteration, part of speech, definition, KJV renderings); or search the dictionary directly (`H430`, `G26`, `agape`, `grace`). First open unpacks the bundles once, then everything is instant and offline.
- Tests: `116/116` green including the new lexicon suite; production build clean.

---

## 13. Dec 10 Morning Field Round (v1.15)

Benedict's five issues from the booth (screenshots 612–614), all fixed:

1. **WEB tab YouTube → Main Output showed Error 153** ✅ Root cause: `parseFeedEmbed`'s YouTube-ID regex required exactly 11 characters, but Shorts IDs can be shorter (the tested link `youtube.com/shorts/0WbBuQ-Yrs` is 10), so the RAW Shorts URL went into the output iframe and YouTube rejected it. The parser now accepts variable-length IDs (stops at `&`, `?` or path end), so every Shorts / watch / live / youtu.be link projects through the proper `youtube.com/embed/<id>` URL. Thumbnail previews inherit the same fix. Pinned by new unit tests.
2. **Lower Thirds panel half cut off screen** ✅ The popup opened leftward (`right-0`) from a button at the toolbar's left edge, pushing ~250px off-screen. It now opens rightward (`left-0`) with a viewport clamp, fully visible at any window size.
3. **App always reopened small; now remembers last window state** ✅ The launcher no longer shows the window until its saved geometry is applied: last size + position + maximized/fullscreen/minimized are recorded on close (`window-state.json` in AppData) and restored on launch; normal bounds are tracked continuously so a window closed while minimized still reopens at its last on-screen spot; first launch opens full-size (maximized). This also prevents the half-off-screen console seen in the field screenshots.
4. **Top library tab strip wrapped into two rows** ✅ Header is now a single row: tabs never wrap, extra tabs scroll horizontally with a slim hidden-until-hover scrollbar instead of stacking.
5. **Empty space under each theme's Edit button** ✅ Replaced with a live preview: four mini slides (Scripture, Song, Slide, Announcement) rendered by the same output engine with the selected theme's own rules, each captioned with the active spec (font · size · weight · alignment), so the panel shows exactly what the theme currently holds.

Tests: 135/135 green (incl. new Shorts-embed suite), production build clean, all four UI fixes verified in a headless browser at 1366×768.

### 13.1 — Top toolbar + Error 153, round two (same morning)

Benedict clarified the two-row complaint was the **main toolbar** (brand, service selector, Quick Jump, output controls, Listen, Main Screen, Stage, view + settings buttons), not the library tab strip fixed above — and Error 153 persisted on a correctly-formed embed URL. Two further fixes:

- **Main toolbar stays on one row** ✅ the app header itself had `flex-wrap`; it is now a single non-wrapping row with horizontal scroll as a safety valve, and the center control group no longer wraps. Verified at 1366×768: all three groups on one 48px row, no overflow.
- **Error 153 root cause #2** ✅ the output iframe stamped `referrerPolicy="no-referrer"`. YouTube's player refuses to play when it cannot verify the embedding origin from the Referer (the well-documented Error 153 "video player configuration error" in WebView/iframe contexts). The output iframe now sends the standard `strict-origin-when-cross-origin` referrer.

### 13.2 Dec 10 second wave: scripture trace + keyboard navigation (v1.16)

Benedict's follow-up round (Thu Dec 10, ~8:00 AM WAT), all UI-verified in headless Chrome at 1366x768:

1. Schedule -> Scripture trace: clicking any scripture item on the schedule (single or double click) switches the dock to the Scripture tab and jumps it to that item's exact book, chapter and verse range (e.g. Ephesians 4:18 -> Ephesians, chapter 4, verse 18 selected). Implemented as a `scriptureFocusRequest` prop (ref + nonce) from OperatorDeck applied by effect in LibraryDock; the cursor/anchor are seeded to the traced verse so keyboard arrows continue from there.
2. Open book highlighted solid blue like the selected chapter (`bg-blue-600 font-bold text-white` in both the book browser and the Boost-Book search list), and the book list auto-scrolls to keep the open book visible.
3. Keyboard verse selection (EasyWorship-style): the verse list is focusable; plain ArrowDown/ArrowUp moves the selection one verse (collapsing the range); Shift+ArrowDown/ArrowUp extends the range from a fixed anchor. Each move auto-previews the resulting range and scrolls it into view. Pure logic in `src/lib/verseNav.ts` with 6 unit tests.
4. Dock tab order rearranged: Songs, Scripture, Presentation, Media, Web, Themes, then Lexicon, Alerts & Stage, AI Pipeline, Transcripts.

Tests: 141 passed (135 previous + 6 new verseNav). Build clean.

### 13.3 Dec 10 evening round: verse jump + song trace + delete confirm (v1.17)

Benedict's field round 3 (Thu Dec 10, ~6:20 PM WAT), all UI-verified in headless Chrome:

1. Verse now jumps into view: whenever the selection lands on a different verse start (schedule trace, typed reference like "Genesis 1:10", search hits), the selected verse auto-scrolls into view so it is never hidden below the fold. Verified with Romans 8:28-30 (verse 28 lands visible).
2. Song trace from schedule: clicking a song item on the schedule (single or double click) switches to the Songs tab, selects + scrolls to that song in the library list (same blue highlight as previewed), and clears the songs filter so the song is visible.
3. Delete confirmation: the trash button on every song row and media card is now a two-step confirm. First click arms it (turns into a red "Confirm?" button, 4-second auto-reset), the second click actually deletes. A mistaken click can no longer wipe a song or media asset silently.

### 13.7 Dec 11: theme background images and videos (v1.21)

**Feedback (Benedict, Dec 11 ~9:30 AM WAT):** the theme editor only lets you change background colours to solid/gradient, but each theme should also allow images or videos as the background design.

**Shipped:** the `ThemeBackground` schema already carried `kind: "image" | "video"` + `mediaSrc` + `scrimOpacity` and SlideCanvas already projected image (cover) and looping muted video backgrounds (v1.18 object-media work); the missing piece was the theme editor UI. The B30 Edit Theme modal now has a **Solid / Gradient / Image / Video** background-kind switcher: Image and Video reveal a **media-library picker** (filtered to that asset type, resolved through the active Data Library path) plus a custom URL/path field, and a **Background Dim (0–85%)** scrim slider for readability over busy media. The live preview renders the real image/video layer behind the sample slide; Gradient-only keeps the End-colour picker. The theme preset chips on the Themes tab still show their gradient, so a media theme is recognisable by name in the list.

**Verified live (puppeteer, 1366×768):** Themes tab → Edit Theme opens; Image kind shows the picker and a typed URL renders in the live preview (`img` loaded); Video kind shows the picker and the "plays muted and loops" note; switching back to Gradient restores the End colour. Component tests cover all four kinds, empty-library wording, the scrim control, and the resolved media URL. Tests: 146 passed (5 new). Build clean.

### 13.6 Dec 10 final round: Bible picker fix + per-word colour (v1.20)

**Feedback (Benedict, Thu Dec 10, ~9:35 PM WAT):** after regenerating the API.Bible key, the editors still list only 4 translations though the account grants more; and he wants (a) the B38 Save-button pattern extended to the other "new item" editors, starting with songs, and (b) per-word/phrase colouring — highlight a word or phrase inside a song body, presentation body or scripture wording and change only that piece's colour, like his screenshot.

**Root cause of the 4-translation picker:** the key was never the problem. With a valid key, `matchApiBiblesToCatalog` matches the account's bibles and `applyApiBibleCatalog` (bibleStore.ts:270) marks matched entries `ready_to_download`, but every Bible select in the app rendered only `listInstalledTranslations()` — the matched-but-not-installed translations never appeared anywhere.

**Shipped (B39 + B40):**
1. **Bible picker shows all 18 with a key:** the new-scripture editor's translation dropdown now renders `getBibleSelectOptions(hasBibleApiKey)` — installed first (ready), then matched API.Bible translations marked "enter key / download", then needs-key, then unavailable. `bibleActivation.ts` (new) shares key-state detection + a re-render tick; the Settings API.Bible save now refreshes every open picker. The editor's badge also states the real store status (`N installed · catalog ready with your key` / `Offline only — 4 bundled`).
2. **Save button on the New Song editor:** same B38 pattern — centered **Save** stores a new song in the Songs Library only; **Save to Schedule** stays the primary action for schedule use; library edits read **Save to Library**. Clicking outside/X with real song content (non-preset lyrics or a typed title) opens the same Save / Discard / Keep editing prompt; untouched preset songs still close directly.
3. **Per-word/phrase colour (InlineFormatBar):** in the presentation editor body, the song section lyrics box and the scripture wording box, selecting a word or phrase pops a floating toolbar (Selection: B U Colour). **Colour** wraps the selection in `[color=#HEX]…[/color]` rich markup and the on-canvas preview renders the styled span immediately (`renderRichSlideText`); **B/U** wrap bold/underline. The markup strips cleanly to plain text everywhere plain text is shown (search, storage, slide bodies on the operator deck honour it in live output).

**Verified live (puppeteer, 1366×768):** New Song opens (a hooks-order crash on open was found and fixed — refs moved above the early return); Save stores library-only and closes; guard triggers on the title input; lyrics toolbar wraps `Amazing [color=#F5C542]grace[/color] how sweet the sound` and the preview renders the styled span; scripture wording toolbar wraps identically; the editor's translation dropdown lists all 18 (installed first, TPT last); presentation Save/toolbar/guard regression intact. Tests: 141 passed. Build clean.

### 13.5 Dec 10 late night: Save button + click-outside guard (v1.19)

**Feedback (Benedict, Dec 10 ~7:58 PM WAT):** the New Presentation modal has no plain Save button (only "Add to Schedule", which also saves to the library), and clicking outside the modal closes it and silently loses everything the operator prepared.

**Shipped (commit 683a275):**
1. **Save (center)**: the new-presentation editor footer gains a centered **Save** button that stores the deck in the Presentation Library only — nothing is added to the schedule.
2. **Save to Schedule**: the primary button is renamed **Save to Schedule** (was "Add to Schedule") and does both (library master + schedule item). Edit labels corrected: a library-master edit reads **Save to Library** (was "Save Schedule Item"); a temporary schedule edit keeps "Save Schedule Item".
3. **Click-outside guard**: clicking the backdrop or X with real editor content opens a **Save / Discard / Keep editing** prompt instead of silently discarding. Save in the prompt performs the footer's save (library-only for new decks). An untouched modal (preset title, subtitle and starter slide only) still closes directly.

**Verified live (puppeteer):** library-only Save leaves the schedule empty and grows the library; guard appears on backdrop and X; Keep editing keeps the modal; guard Save stores library-only and closes; empty modal closes directly. Tests: 141 passed. Build clean.

### 13.4 Dec 10 night round: Presentation Library + two-edit rule (v1.18)

Benedict's field round 4 (Thu Dec 10, ~7:00 PM WAT), all UI-verified in headless Chrome at 1366x768:

1. **Presentation Library** (the complaint: "presentation only existed in the schedule — no library to trace back to"): every presentation deck saved through the + New → New Presentation editor is now persisted in a real library collection (`jewel_presentations`, localStorage-backed like Songs/Media). The Presentation tab shows a **Presentation Library** list (name, slide count, "custom deck" chip, updated date) instead of only the "add a slide/presentation" prompt; an empty state explains + New → New Presentation. Any schedule item created from the editor links to its deck (upsert by `presentationId`), so nothing is ever schedule-only again.
2. **PowerPoint-style slide composition**: each slide carries **header, body and footer** sections, plus **Object Media** — an image or video placed *beside the text* as its own entity (library media picker, Left/Right placement), or a **background image** (Cover/Contain/Fill sizing). Rendering honours the composition in the slide grid preview, main output and OBS lower thirds; header/footer render per-slide with the deck's theme, and object media never covers the text.
3. **Two-edit rule**: clicking the pencil on a **schedule row** edits the *temporary schedule copy only* (badge: "Temporary schedule edit · the library master stays untouched"), while clicking **Edit on a library row** edits the *library master* and updates every schedule copy still linked to it (badge: "Editing the library master · linked schedule items update"). A copy that has been individually edited (`deckEdited`) is detached: master edits no longer overwrite it. Verified live: master "MASTER 2" synced to the schedule copy; after a temporary "SCHEDULE ONLY" edit, a later master "MASTER 3" left the copy untouched.

Tests: 141 passed. Build clean.

## 13.8 Dec 11 Evening Field Round (v1.22) — B37 booth-console fixes

**All five of Benedict's Dec 11 ~4:52 PM WAT items, fixed, UI-verified at 1366×768, 146/146 tests.**

1. **Quick Jump / weekly-activity dropdown overlap (fixed at the layout root).** Measured live: the schedule `<select>` could not shrink below its widest option's min-content width ("Friday Prayer Meeting"), so it overflowed its header group and painted under the Quick Jump button (select right edge 452px vs Quick Jump left 387px at 1366×768). Added `min-w-0` to the select so it truncates instead: now 244–345px with Quick Jump at 387px, zero overlap; wrapper raised to `relative z-30` defensively for WebView2 in-page popup layering.
2. **Lower third rendering behind live content.** The name/title/topic strap in the live output window and the OBS overlay window had no stacking rank, so slide content could paint over it. Both straps now carry explicit `z-30`.
3. **Green READY pill (answer: not needed).** The top-right connection badge showed a permanent green "READY" when everything was healthy. It is now hidden entirely while online and appears only for the problem states it exists for: DEGRADED (red, engine not responding) and OFFLINE (amber). Healthy top-right is clean.
4. **AI Pipeline mic quality indicator overlapping the mic name selector.** Same root cause as #1: the mic `<select>` overflowed its flex space under the health badge when the Windows device name was long. Added `min-w-0` so it truncates; badge and selector no longer collide.
5. **Search clear deselects Book/Chapter/Verse (whole-Bible search).** Clearing the Quick-Find search with the X button **or Escape** now also clears the selected Book, Chapter, and Verse (new `onClear` wiring from QuickFindBar into the Scripture tab), so the next search runs across the entire Bible with no book boost and the results header reads "Whole-Bible results (N hits · concept-normalized)". Selecting any book still re-enables the soft boost: "Boosting Psalms first, then rest of Bible". Verified live: John (default) → Psalms boost → X clear → whole-Bible → Psalms again → Escape → whole-Bible.

*Verified live (puppeteer, 1366×768): header select 244–345 vs Quick Jump at 387 (no overlap); boost/clear/boost cycle correct on both X and Escape; READY pill absent when healthy; mic select truncates. `npm run build` green, 146/146 tests.*

## 13.9 Dec 11 Follow-up (v1.23) — lower-thirds panel + duplicate button

**Benedict's follow-up ~6:26 PM WAT: "lower third is still hidden" + "remove the service duplicate button".**

1. **Lower Thirds panel hidden — real cause found.** Benedict's earlier "displaying behind" was not the strap on the output; it was the Lower Thirds & Text Overlays popover itself. Measured live: the popover (320×249px, `absolute top-full`) is anchored inside the booth header, whose `overflow-x-auto` (added in the B34 round-2 header fix) clips everything past the header's 48px bottom edge — only a 4px sliver of the panel ever showed. Fix: the Tag button now captures its own screen position at click time and the popover renders `position: fixed` right below the button, escaping the header's clipping (fixed elements are not clipped by overflow ancestors without transforms). Verified: panel fully visible at 932×44→293 with the duplicate gone and all B37 fixes intact.
2. **Service duplicate button removed.** The Copy button beside the weekly-activity selector ("Duplicate current service template", added unasked in the Dec 8 rename round `a66c718`) is removed together with its now-unused handler and icon import.

*146/146 tests, build green, UI verified at 1366×768.*

## 13.10 Dec 11 Follow-up 2 (v1.24) — Quick-Find clear keeps the lists, drops only the highlight

**Benedict's clarification ~6:45 PM WAT: clearing the search should "deselect the book, chapter and the verses" in the sense of removing the blue highlights only, "not wipe out them blank".**

Redone: the B37 clear no longer resets selectedBook/chapter/verse state (which blanked the Chapters and Verses columns). It now sets a `selectionDeselected` flag that suppresses only the highlight styling on the book, chapter and selected-verse range, while the browsed book's chapter list and the chapter's verse list stay fully populated. Search behaviour unchanged: after a clear the next keyword search spans the whole Bible (`preferredBook` decoupled as `boostBook`), and the results header says so. The highlight re-arms on any new selection: clicking a book or chapter, clicking or arrow-navigating verses, a Quick-Find reference sync or go-live, a free-text reference, or tracing a schedule scripture item. Verified live: after clear, 0 highlighted rows with the full chapter list (Ch 21 for John) and verse rows still on screen; selecting Psalms 23 re-highlights and repopulates. 146/146 tests, build green.

## 13.11 Dec 11 Night Round (v1.25) — B38: web links beyond YouTube + song editor popup

**Benedict's Dec 11 ~8 PM WAT report: "the web only open youtube link and doesn't open any other link" + the song Edit button not loading the song into the edit popup.**

1. **Any web link now projects, not only YouTube.** Root cause: web items were rendered inside an `<iframe>`; YouTube has a purpose-built embed that survives that, but most other sites refuse to be framed (X-Frame-Options / CSP `frame-ancestors`), so the live output stayed black. Fix: while a non-YouTube web item is live, the Main Output window itself navigates to the real page (new Rust command `set_output_web`, scheme-checked http/https only); the deck drives the trip and navigates the output back to the console UI the moment the live item changes, remembering the app URL for the return. The output window also re-evaluates on remount, so a recreated output window recovers on its own. YouTube links keep the clean embed; MJPEG/HLS/video feeds keep their native renderers. The Web tab now says it plainly on non-YouTube links: they open fullscreen on the projector as a real page when you go live. Note: the small preview box in the deck can still look blank for sites that block embedding; the projector shows the real page once live.
2. **Song editor is now a true popup with the song preloaded.** Every song row's Edit button (and New Song) opens a centred modal dialog (fixed overlay with scrim, Escape or click-outside cancels) holding Title / Author / Copyright and the song's full lyrics preloaded, so any song under the Songs tab can be properly edited; blank lines between sections still split into slides on save.

*Verified live (puppeteer, 1366×768): Edit on "Amazing Grace" opens the "Edit Song" popup with the song loaded (569-char lyrics), Escape closes back to the list, New Song opens empty; the Web tab shows the non-YouTube hint. 146/146 tests, `npm run build` green.*

## 13.12 Dec 11 Night Round 2 (v1.26) — B39: per-item theme model

**Benedict's Dec 11 ~8:40 PM WAT request: every new song / presentation / scripture / anything added should carry the default theme already set for its type, but when editing an item from the Songs or Presentation tab the popup must show the settings that item carries, and any edit must be strictly for that selected item.**

Implemented as the EasyWorship-style **inherit-unless-overridden** model:

1. **Songs tab popup shows and sets the theme the song carries.** The song editor popup now has a Theme row listing every theme plus the default option labelled "Follow Themes tab default (<assigned name>)". Editing a song opens it on the theme that song carries (its own override, or the default when none); picking a theme there saves it to **that song only** (`song.themeId`), and songs left on default keep following the Themes tab. Live rendering and the song preview already honour the per-song theme; a master save flows it to linked schedule copies exactly like the rest of the two-edit rule.
2. **Presentation decks can now carry their own theme.** `PresentationDeck` gained `themeId`; the deck master editor's existing Theme Preset select now opens showing what the deck carries and persists back into the deck; adding the deck to a schedule stamps that theme onto the schedule copy at onset, and master saves keep linked (non-edited) copies in step. The per-copy item editor can still override one occurrence.
3. **Scriptures and media** already ride the Themes tab default at onset (created without an override) and can be overridden per item from their editors; unchanged.

*Verified live (puppeteer, 1366×768): Amazing Grace's popup shows the Theme row with the default option resolved to "Jewel City Royal (Factory Default)", an override pick saved and reopened correctly and was restored; the deck master editor's Theme Preset select is present with "Default Theme for Kind". 146/146 tests, `npm run build` green.*

### 13.13 B40 — One Editor for Create and Edit (Dec 11, 2026)

**Rule (Benedict): the edit interface must always be the same interface as the create interface, for songs and for presentations.**

- Songs: the Songs tab's **Edit** button now opens the same rich EasyWorship song editor used by the schedule's New menu (section tagging, per-section styling, live WYSIWYG preview, audio & split tracks, Theme select). The old simple "Edit Song" popup is removed; New Song in the Songs tab also opens the rich editor, blank.
- A library song edit shows header **Edit Song (Library Master)**, preloads that song's title, author, copyright, sections, audio and its B39 theme; saving updates the library master only and never touches the schedule ("Save to Library" button).
- Presentations already shared one interface (New Presentation and Edit Presentation Deck both open the presentation editor); B40 also fixes a B39 gap where a brand-new presentation saved its theme preset for the item but not onto the deck master itself — new decks now carry their themeId.

### 13.14 B41 — WYSIWYG Rich Text Editor (Dec 11, 2026)

**Rule (Benedict): formatting must show as the formatted text itself, never as markup characters in the editor, and the selection toolbar's size/colour controls belong to the slide title, not the body.**

- **New `RichTextEditor` component** replaces the plain textareas for slide bodies, section lyrics and slide titles everywhere Benedict listed: new song, new presentation, edit song, edit presentation, and edit scripture wording (both the EasyWorship-style editor and the schedule item editor). Bold, Underline, Colour and a new Highlight (background) button format **only the selected words**, never the whole body. No `[size=…]`/`[color=…]`/`[bg=…]`/`**`/`__` codes are ever shown while typing.
- **Size S/L/XL moved to the title toolbar only**, per Benedict's instruction; the body toolbar carries Bold / Underline / Colour / Highlight.
- **Per-word colour and highlight** in bodies: select any word or portion, apply colour or a highlight background to just that span. New `[bg=#HEX]` markup renders as a rounded background on the projected slide and in previews.
- **Serialization stays compatible:** the editor stores the same markup the projector already rendered ([color=], [size=], [bg=], **, __), so existing decks, live output, thumbnails and printouts are unchanged. SlideCanvas renders formatted headings at all three heading sites; deck titles, list labels and thumbnails strip markup for plain contexts.
- **Tests:** 155 passed (146 existing + 9 new round-trip/highlight tests in `src/lib/__tests__/richText.test.tsx`; jsdom dev dependency added).


### 13.15 B42 — Legacy Markup Compatibility (Dec 12, 2026)
**Rule (Benedict): a deck saved by any earlier version must project correctly, codes never visible.**

Found after the booth install of B41: decks saved by the pre-B41 editor store title markup in uppercase
(e.g. `[SIZE=1.25][SIZE=0.8]OFFERING[/SIZE][/SIZE]`), and the projector preview's plain-text fast path only
recognised lowercase tokens, so the preview printed the raw codes while the editor showed clean text.

Shipped (src/lib/richText.tsx, src/lib/slideAutoFit.ts):
- `normalizeRichMarkup`: collapses adjacent same-kind nested tags (innermost wins) and doubled closers,
  case-insensitively, at the entry of `renderRichSlideText` and `markupToHtml`.
- Fast path and `hasRichMarkup` (auto-fit measurer) are now case-insensitive.
- `scrubStrayTokens` strips unmatched opener/closer fragments from plain text segments, so malformed
  legacy markup can never render literally in the preview or editor.
- No deck needs re-saving: old uppercase markup projects clean immediately.
- 6 new tests (uppercase nested, uppercase colour, stray closer, round-trip); 161 tests pass; build green.

### 13.16 B43 — Theme Editor Redesign + Per-Slide Media & Background (Dec 12, 2026)
**Rule (Benedict): every theme function already works, but the arrangement is ordinary and unprofessional — everything is horizontal; and the presentation editor has no function to add an image or video to a slide or change the slide's background.**

Shipped (src/components/ThemeEditorModal.tsx, src/components/EasyWorshipEditorModal.tsx):

Theme editor redesigned into a three-pane console layout (was one flat horizontal column):
- **Left rail** — theme name, Close, and a vertical "Styles for" item-type navigator (Scripture / Song / Slide / Announcement), each as a labelled card with a description of what it styles, replacing the horizontal tabs.
- **Middle column** — grouped section cards instead of a flat stack: **Background** (2×2 background-kind option cards with descriptions, media picker, dim, colours), **Text** (font, size, bold/italic/underline/shadow/uppercase), **Layout & Footer** (alignment, position, title/footer placement, footer mode and text, margins, auto-fit), **Transition** (fade + duration). Every control from the old layout is preserved, handlers unchanged.
- **Right column** — the live preview pane, unchanged.
- The rail notes what is theme-wide (background) versus per-item-type (text, layout, footer, transition).

Presentation editor (New / Edit Presentation) gained a **per-slide Media & Background panel**, as a right-hand column beside each slide's text fields:
- **Slide background** — None (follows theme) / Image / Video segmented control; Image or Video reveals a media-library picker (filtered by kind, resolved via `resolveMediaAssetUrl` + library path, `mediaRelativePath` saved for booth-PC portability) plus a custom path field, and a "Remove background (use theme)" reset. Data model and renderer were already in place since B37 (`DeckSlide.mediaSrc`/`mediaKind`); B43 wires the editor UI to them. Text keeps PowerPoint semantics: projected over the background media.
- **Insert media beside text** — PowerPoint-style object media (image or video) placed left or right of the text with a Side control (Text right / Text left), same library picker + custom path + remove. Uses `DeckSlide.objectMediaSrc`/`objectMediaKind`/`objectMediaSide`; SlideCanvas renders it at 40% width with the text wrapping beside it.
- Slide chips already showed a media icon; the active slide's media is now set and cleared from one visible panel.

Verification: 161 tests pass; `npm run build` green; live puppeteer check — theme editor renders the rail + section cards with the Song card selectable, presentation editor shows the panel and a pasted image path renders in the slide preview (b43_theme.png, b43_slide.png).

### 13.17 B44 — Media Layout Editor, Custom Standby Logo & Web Embed Fallback (Dec 12, 2026)

Requested by Benedict (screenshot of booth PC: "www.bible.com refused to connect" on a Web-tab slide).

**Media layout editing (right-click any image or video in the Media tab):**
- New context menu on media cards: "Edit layout (stretch, zoom, position)" opens MediaLayoutModal; "Set as default logo (F3 screen)" and, when active, "Reset logo to built-in diamond".
- MediaLayout saved on the MediaAsset itself (domain.ts): fit ("contain" | "stretch" | "cover"), zoom (0.5x-3x), posX/posY focal point (0-100%). Every schedule the asset is dropped into presents it that way.
- MediaLayoutModal shows a live 16:9 preview, Fill mode buttons (Fit / Stretch / Crop fill with plain-language hints), Zoom slider 50-300%, Horizontal/Vertical position sliders, Reset to default, Cancel, Save layout.
- slideRenderer threads asset.layout into RenderedSlide.mediaLayout; SlideCanvas applies objectFit (stretch -> CSS fill), objectPosition and transform scale to the live image/video (feeds and documents unaffected).

**Custom standby logo (F3):**
- The built-in blue diamond artwork is untouched and remains the default; the override only swaps what the standby screen shows.
- lib/logoOverride.ts stores the chosen media (image or looping muted video) under jcl_v1_logo_override; SlideCanvas logo mode renders it in place of the diamond mark, keeping the "JEWEL CITY PRESENTER / WORD & SPIRIT" text; reset restores the diamond.

**Web links refusing to load (root cause: site-side, not a bug):**
- Sites send X-Frame-Options/CSP frame-ancestors and refuse to be embedded in ANY app: Google Search results and www.bible.com will never load inside the Web tab; YouTube works because watch URLs are auto-converted to clean embeds.
- SlideCanvas feed slides now show a subtle bottom strip on fullscreen embeds: "Blank or 'refused to connect'? That site blocks embedding." with an Open in browser button (opens the real URL in the operator's browser).
- Web tab already carried the non-YouTube warning; guidance stands: use direct links or YouTube links for reliable live projection.

**Verification:** 161/161 vitest tests, tsc clean, vite build green; puppeteer E2E on the preview build: right-click menu renders, layout editor opens and saves {fit:"cover",posX:50,posY:50} to the asset, logo override writes jcl_v1_logo_override, menu then offers "Reset logo to built-in diamond".

### 13.21 B48 — Right-Column Shrink Clamp: Media & Background Panel Body Restored (Dec 12, 2026)

Benedict's field report on B47, with an Operator Deck screenshot from the booth PC (a two-slide presentation): the Media & Background panel header bar rendered, but its entire body (Slide background / Media beside text) was gone — "still a problem with the right column, especially the media and background".

**Root cause:** B47's `min-h-0` made the right column a bounded, scrollable flex column, but its direct children still carried the default `flex-shrink: 1`. In the real booth window the titlebar makes the viewport ~30px shorter than the test browser's 768px, so the column's content overflowed and flex **shrank the children to fit instead of scrolling**. The Media & Background card has `overflow-hidden`, so its automatic minimum size is 0 and it collapsed to ~12px: header only, 220px of panel body clipped out of view, and no scrollbar anywhere to find it. The B47 verification ran at 768px without a titlebar, where the content fit and the shrink path never executed — the bug survived the E2E.

**Fix:** `shrink-0` on every direct child of the right column (header row, preview wrapper, preview caption, the Media & Background card, and the Slides in this Item strip). The column now scrolls instead of squeezing its cards.

E2E verified at 1366×736 with two slides (reproducing Benedict's screenshot): the panel card holds its full 255px (header 33.5px + body 220px), the column's scrollHeight is 801 vs clientHeight 559, and the scrolled view shows the complete panel (both segmented sections, hints) plus the thumbnail strip (b48_panel.png). 161/161 vitest tests, production build green.

### 13.20 B47 — Presentation Editor Layout Balance + Scroll Containment (Dec 12, 2026)

Benedict's field feedback on B46: the left-column settings (presentation header, text settings, main content) were chunked up and shifted to one side, and when inserting an image there was nowhere to select the image ("it's hidden, I cannot scroll down"). He asked for a comprehensive review of everything in the presentation editor.

Root causes found and fixed:

1. **Scroll containment (the "cannot scroll down" bug)** — the modal body grid bounded both columns, but the grid items lacked `min-h-0`. In CSS grid an item's default min-height is its content height, so the row grew past the modal, the grid clipped the overflow, and neither column's `overflow-y-auto` ever engaged: content below the fold (the Media & Background image pickers, the thumbnail strip) was simply unreachable. Both columns now carry `min-h-0` and each scrolls independently inside the modal.
2. **Empty 300px phantom column (the "chunked to one side" bug)** — the slide editor's inner grid reserved `lg:grid-cols-[minmax(0,1fr)_300px]` but its second column held nothing, squeezing the heading/body/footer editors into the left ~330px of a ~630px column while the right side sat empty. The phantom column is removed; the heading, body and footer editors now use the full card width (verified 612px of a 636px card), and the body editor grew from 4 to 6 rows.
3. **Wider modal** — `max-w-5xl` (1024px) → `max-w-6xl` (1152px); the 1366px booth window has room for it.
4. **Dead Object Media section removed from the Style card** — the inspector still carried a B37-era "Object Media (beside text)" section whose "Pick from library" button switched to a media tab that is not rendered in presentation mode (a dead control, and a duplicate of the B46 panel). Removed, along with the now-unreachable `objectPickMode` state and branch.
5. **Background Override → Background Style** — relabelled, and in slide/presentation modes the `image` kind is dropped there (per-slide images belong in the Media & Background panel; a whole-item image background belongs in the theme), with a hint line pointing at the panel. Song/scripture modes keep all four kinds.
6. **Consistent card headers** — the Presentation Slides and Style & Background cards now use the same header-bar pattern as the B46 Media & Background panel (title bar with controls, body below).

E2E verified (puppeteer, dev server, dark theme): editor opens; heading/body/footer editors span the full card width; the Style card shows the new header, no Object Media section, and Background Style limited to Inherit/Solid/Gradient; the left column scrolls fully to its bottom (239/239px); the right column fits with `min-h-0` in place (bottom within 16px at 1366×768). 161/161 vitest tests, production build green.

### 13.19 B46 — Media & Background Panel Redesign + Preview Anti-Squash (Dec 12, 2026)

Benedict's field feedback on B45: the panel worked but looked unprofessional, the control order was poor, and setting a background image squashed the live preview.

**1. Panel redesigned** (both New and Edit flows, still under the live preview in the right column):
- Proper card with a header bar: "Media & Background" title plus a `Slide N` chip naming the slide being edited; sections separated by a rule.
- **Slide background**: full-width segmented control `None / Image / Video` (taller 11px semibold buttons, blue active state with shadow). When None: a hint line "No override yet. This slide follows the theme background." When Image/Video: media-library select, a 12-asset thumbnail quick-pick strip (same pattern as the theme editor), and the custom path field now lives behind a "Use a custom path or URL instead" toggle link — it is hidden by default and, when a library asset is chosen, stays empty instead of dumping the resolved `asset.localhost` URL into the box. The old "Remove background (use theme)" button is gone: the None chip is the removal.
- **Media beside text**: same segmented control now leads with `None` (clearing object media), so the old "Remove inserted media" button is gone too. Position control relabelled to `Media left / Media right` (previously the confusing "Text right / Text left"), labelled "Position", on one row; then the same library select + thumbnail strip + custom-path toggle.

**2. Preview anti-squash**: the live-preview wrapper in the right column gained `shrink-0`. Previously the column is a flex container, and when the panel below grew (background picked → more controls), flex shrank the preview canvas below its 16:9 height. Verified: the canvas now holds 390×219 (16:9) both before and after a background image is applied.

E2E verified (puppeteer, dev server): panel under preview, background Image from library applied, preview aspect stays 1.778 with and without background, custom-path hidden by default and empty when a library asset is chosen, Position toggle visible, object media renders in the preview (background cover layer + contained object image). 161/161 vitest tests, production build green.

### 13.18 B45 — Media & Background Panel Under the Preview + Preview Fixes (Dec 12, 2026)

Requested by Benedict after field use of B43 (screenshots): the per-slide panel felt "chunked" squeezed into the left column, the None chip stayed highlighted when a Video/Image background was chosen, and an inserted object image showed nothing in the preview.

- **Panel moved under the live preview** — the Media & Background panel (controls unchanged: background None/Image/Video, library picker + path + remove; object media Image/Video, side control, picker, remove) now renders in the right column directly beneath the LIVE WYSIWYG preview, in both New and Edit presentation flows. The left column keeps only slide text fields.
- **None-state fix** — the active check for None is now `!mediaKind && !mediaSrc`, so once an Image or Video background is chosen the None chip de-highlights; it highlights again only when the background is removed.
- **Object media visible in preview (root cause fix)** — the editor's draft ScheduleItem mapping dropped `objectMediaSrc/RelativePath/Kind/Side`, so the 1:1 WYSIWYG preview never received them and inserted media rendered nowhere. The draft now carries all object-media fields; the save path already did.
- **Open crash guard** — on first open of New Presentation the slide list initializes after first render, and the moved panel read `customSlides[safePreviewIdx]` unguarded; the panel now renders only once the current slide exists (error boundary was catching the render).

Verification: 161/161 vitest tests; vite build green; puppeteer E2E (verify_b45.js): editor opens without error, panel header found under the right-column preview (`lg:col-span-5`), after selecting Video background the None chip is inactive, choosing the library image for object media renders it in the preview column (b45_editor.png).
### 13.22 B49 — +Verse/+Chorus Slide-Loss Fix (Dec 13, 2026)

Benedict reported: "+VERSE OR +CHORUS BUTTONS … add the slides but immediately something undoes the adding", in both Edit and Create-New song flows.

**Root cause:** in `OperatorDeck.tsx` the song-editor master state fabricated `editingItem` with a fresh id (`item-${crypto.randomUUID()}`) on every render, so `EasyWorshipEditorModal`'s init effect (keyed on `editingItem.id`) refired each re-render and reset `songSections` from the saved song, wiping the slides the buttons had just added.

**Fix:** a stable id for the editor session — `item-song-master-${editingSongMaster.id}`. The init effect now runs once per open. Create-New was immune in jsdom (React state identity held) but Benedict reported it failing on the booth PC; the stable id covers both paths regardless.

### 13.23 B50 — Full Functional/Logical Audit (Dec 13, 2026)

Benedict asked for a thorough review of every logic function, tested to the smallest unit. Three audit test waves were added (72 new unit tests; suite now 236 tests / 31 files, all green; `tsc --noEmit` clean); no behavior was changed except the one real defect found:

- **Fix — API.Bible chapter parsing (format 2).** `parseApiBibleChapterText`'s plain-number branch assigned verse text positionally (slice per marker, in order), so a single undetectable verse marker shifted every later verse into the wrong slot for the rest of the chapter (verse 4's text landing on verse 3, and so on). It now keys text by the real verse number in a map, merges repeated verse numbers instead of emitting duplicate rows, and pads gaps with empty strings — the same guarantees the bracketed `[N]` format already had.

**Wave 1 — presentation + interaction core (22 tests):** countdown readout formats (`getCountdownReadout` zero/short/long branches), verse arrow navigation across slides and items (`computeArrowVerseSelection` boundary clamping and cross-item walk), shortcut combo matching (`eventToShortcutCombo`, `matchesShortcut`, `normalizeKeyName` case/shift), verse-number attachment to scripture text (`attachVerseNumbers` ranges, superscripts, line breaks), and the slide auto-fit engine (`fitTextToSlideBox` exact/boundary cases, `wrapParagraphBalanced` balance checks, `autoFitAndSplitSlideText` split-then-fit invariant, oversized words landing alone, theme style overrides applied to rendered slides, song/schedule slide builders with metadata lines and group splitting).

**Wave 2 — scripture reference engine (24 tests):** book-name normalization and abbreviations, `Book|Chapter|Verse`/`Book Chapter:Verse`/ranges parse with bounds, clamping and multi-space tolerance, `extractScriptureReferences` dedupe/normalization across transcript text, spoken-number verses excluded ("song of solomon" spoken forms), `getVerseRange` out-of-bounds → empty, `stepVerse` forward/backward across chapter and book boundaries (Gen 10 → John 1:1, back to Gen 10), typed-verse alias forms (`is 53:5`), Quick-Find stage machine and verse clamps, and the bible-store catalog normalization + translation fallback to installed packs.

**Wave 3 — infrastructure + library + history (26 tests):** API.Bible chapter parsing (bracketed, plain-number with gaps, repeated verse merge, markerless fallback), Detected Verses history (same-ref stacking counts, same-event status transitions not double-counted, live status never downgraded by a later dismissed repeat, newest-first ordering, ref key normalization, archive-ref merge without duplicates), transcript history (human durations, SRT timestamps, word counts, session record duration clamp, SRT cue non-overlap and empty-segment skip), church backup round-trip + foreign-file rejection + schema-version gate, remote-command PIN gate (empty pin allows all; configured pin must match), connection health classification (online/offline/degraded incl. 90s signal-age window and idle-stop anchor on last activity), media library (kind classification by mime/extension/URL scheme, relative-path prefix stripping with unsafe-input rejection, path joining in the library's own separator style, YouTube/web-feed embed parsing incl. muted YouTube embeds, URL scheme safety, asset normalization folder/kind inference and legacy-drive fallback, thumb resolution), lexicon helpers (Strong-number normalization `h430 → H430`, tagged-text parsing, gzip magic detection), and operator layout clamp (percentage ranges and view-mode fallbacks).

**Also audited by read with no defects found:** operator deck schedule mutations (append selects last, remove clamps selection, reorder bounds-checked), go-live handlers (preview/live sync, translation switch re-projection, projected-refs dedupe), pipeline settings load/save merge, Gemini API-key validators (timeout, offline fallback, `isPassBArmed` strict gate requiring checkedKey match), dynamic Flash model discovery/caching and 404/400 transparent retries, sermon artifact generator (Gemini path with 25s abort + offline markdown fallbacks for notes/quiz/3-5-7-day devotionals), Rust module surface (db kv/audit/backup, library dir resolution + legacy migration, displays, event bus, EW importer, audio capture gate/resample, whisper bridge, transcripts, remote server).

E2E verified: 236/236 vitest tests (161 prior + 75 new across waves 1–3), production build clean, `tsc --noEmit` clean.

### 13.24 B51 — UI/UX Professional Polish Wave (Dec 13, 2026)

Full visual audit of every screen and modal in a live browser session (all 10 library tabs, Settings modal scrolled end to end, Quick Jump, Edit Theme, tour) at the booth resolution. Every defect found was a professional-polish issue, not a functional one:

- **Onboarding tour no longer traps the console.** The welcome copy said "or Skip at any time" but the only skip control was a 16px X icon. There is now a visible **Skip tour** button in the footer, **Escape** closes the tour, and clicking the dark backdrop closes it too. All three paths mark the tour done so it does not reappear.
- **Settings modal closes on Escape** (previously only the X worked).
- **Quick-Find placeholders de-jargoned.** `"gen" ␣ "1" ␣ "26" ↵` (typographic space/enter glyphs) replaced with plain wording — "Quick-Find: gen 1 26 then Enter" — in the Scripture tab bar, Quick Jump modal and compact bar; the alias-match pill now reads "→ Book" instead of the ␣ glyph.
- **Verse pane header no longer clips its buttons.** The hint line was shortened ("Click verse · Shift+Click range · ↑↓ move") so **+ Schedule** and **Go Live** stay fully visible at booth width.
- **Presentation tab no longer advertises unfinished work** — the "native slide rendering … is coming" line is replaced with what actually happens: import from the Media tab and the slides appear here ready to add.
- **Transcripts empty state speaks human** — the dev path `transcripts\<yyyy-mm-dd>.json` is replaced with "Every Listen session is saved automatically by service day, ready to view, copy or export."
- **AI Pipeline wording** — idle status "Pipeline idle (manual & Pass A simulator ready)" now reads "Pipeline idle — click Listen to start live monitoring"; the Pass B2 stats readout says "translations" instead of the cryptic "tr"; the Whisper Model label row gained spacing so the size no longer collides with the label.
- **Lexicon legend stays on one line** (Amber = Hebrew (OT) · Blue = Greek (NT) no longer wrap mid-phrase).
- **Edit Theme Close is a real button** (bordered pill instead of bare text).

### 13.25 B52 — UX Behaviour Wave: Save-to-Library Defaults & Library Go-Live (Dec 13, 2026)

From Benedict's UX review of how controls should behave per entry point:

- **Save-to-library checkbox now defaults by where the edit came from.** A brand-new song starts checked (as before), an edit opened from the main library starts checked (label: "Save changes to Song Library"), and an edit opened on the schedule starts unchecked (non-destructive, label unchanged). Previously library edits also started unchecked, so a Save from the library silently discarded the operator's changes unless the box was re-ticked by hand.
- **Presentations gained the missing library-sync checkbox.** The editor footer had promised "changes save only to this schedule item unless library sync is checked", but presentation edits had no such control. Schedule edits to a deck that belongs to a library master now offer "Also update master Presentation Library" (default off); when checked, the save publishes to the deck master and its other unedited schedule copies, matching the song behaviour.
- **Presentations go live straight from the Presentation Library.** Every library card (custom decks and sermon-to-slides decks) now carries **Go Live** and **Preview** buttons placed ahead of Add to schedule; Go Live pushes the deck to the live output immediately with no schedule detour, and Preview loads it into the Preview panel — the same preview-override path songs, scripture and media already use.
- **Icon/function audit.** A live sweep of every tab enumerated every icon-only button in the console: all carry descriptive tooltips (guided tour, lower thirds, panel layout, dark mode, booth settings, preview/live view modes, audio and transcript refresh). Zero unnamed icon buttons found; the deck card action order is now Go Live → Preview → Add to schedule → Edit → Delete, primary action first.
- **Tests:** 5 new jsdom tests lock the defaults (new song checked / schedule edit unchecked / library edit checked / deck schedule edit unchecked with box shown / deck library edit shows no box). 241 total across 32 files, all green; tsc clean.

## 13.26 Dec 18 B53 (v1.39) — Fix-List Stage A: Per-Item Slide Margins + Song Auto-Fit Persistence

Benedict's Dec 18 review (~4:06 AM WAT) listed seven fixes; Stage A (his "please let's proceed with the fix", approved ~4:30 AM WAT) covers items 2 and 3.

- **Per-item slide margins (item 2):** `SlideStyleOverride` gains `marginTopPct`, `marginBottomPct`, `marginLeftPct`, `marginRightPct` (0–40%). `mergeStyleRule` merges all four onto the kind rule (per-side values win over the shared side margin when both are set), so song, scripture and presentation slides all honour an item's own padding. The EasyWorship editor modal's Style & Background panel gains a four-column margin slider row (Top / Bottom / Left / Right, 0–30%, step 0.5); the value label shows the resolved theme rule's own default, and a "Theme" chip clears the per-item override so the item returns to the theme's margin. `cleanStyleOverride` carries the four fields so unsaved/no-op saves never leak stale margin state.
- **Song auto-fit persistence (item 3):** the `Song` master now stores `autoFit` and its own `styleOverride`. The editor's load path falls back to the master Song's auto-fit (and manual font override) when the schedule item carries none, so a library edit reopened from the popup shows exactly what is saved — toggling Auto-fit off and saving now stays off. Both master-save paths (audio save and library save) persist `autoFit` + `styleOverride` on the master; the OperatorDeck library-song opener passes them through; schedule-item saves are unchanged (item auto-fit keeps behaving as before, per-B52 defaults intact).
- **Auto-fit uses the margins:** `computeUsableSlideArea` prefers `marginLeftPct`/`marginRightPct` over the shared side margin and `marginBottomPct` over the shared bottom margin, so a 12% top margin actually costs fitting headroom the moment it is set.
- **Housekeeping:** the B50 backup-path test pinned the write date (2026-12-13) into an expected filename; it now computes the date like the function does, so the suite stops failing on the calendar.
- **Tests:** 7 new tests (3 unit: theme merge / usable-area math / rendered-theme margins driving the fit; 4 jsdom: master auto-fit OFF shows OFF via the fallback / explicit item OFF / library save persists `autoFit` + margin / schedule save carries the margin without touching the master / new song stays ON with theme default margins — 6 jsdom scenarios in the modal file). 250 total across 34 files, all green; tsc clean.

## 13.27 Dec 18 B53b (v1.40) — Fix-List Stage B: Theme Margins Reach Projected Songs + Theme Editor Reset

Stage B of Benedict's Dec 18 fix list (his "please let's proceed with the fix", approved ~4:54 AM WAT) covers items 6 and 7.

- **Item 6 — theme margins on songs:** the end-to-end live repro proved the theme editor's margins DO reach projected songs, but only while a song follows the SONGS theme assignment. The pin was the master Song's stored `themeId`, which outranked the assignment everywhere: `slideRenderer.ts` resolved the song theme as `item.themeId ?? masterSong?.themeId`, and the Songs Library preview passed `song.themeId` as the same pin. Any song edited before Dec 14 therefore stayed locked to its legacy theme no matter what the operator saved on the Songs assignment, which read as "theme margins don't apply to songs". Fixes: (1) `slideRenderer.ts` now resolves `pickTheme("song", item.themeId)` — a song follows the SONGS theme assignment unless THIS schedule item explicitly picked a theme in the editor; (2) the Songs Library live preview does the same (`resolveThemeForKind("song", themes, themeAssignments)`, the master pin argument dropped); (3) the library song editor no longer seeds `themeId` from the master, so its theme dropdown starts at "Default Theme for Kind" and a plain re-save of an old song self-heals the legacy pin. New test `b53bSongTheme.test.ts` pins both directions: the SONGS assignment wins over a master song's stored themeId, and a schedule item's explicit theme override still wins over the assignment.
- **Item 7 — theme editor Reset:** the dead footer Reset button is now **Reset to Defaults** at the left of the footer (Cancel and Save Theme stay on the right). It restores the SELECTED item type's style rule — text, layout/footer and transition settings, everything except the shared background — to `JEWEL_CITY_ROYAL_THEME`'s factory values inside the draft, and nothing commits until **Save Theme** is pressed, so trying Reset is safe. New test `b53bThemeReset.test.tsx` verifies a Song rule edited to Margin Top 15% + custom text colour snaps back to the factory 6.5% margin and default colour on Reset, with the other item types and the shared background untouched.
- Suite: 253 tests green across 36 files (3 new), tsc clean.

## 13.29 Dec 18 B53d (v1.42) — Fix-List Stage D: Shift+Enter Cuts Text and Starts a New Slide (Item 5)

**Fix-list item 5.** Pressing Shift+Enter inside song lyrics (or a custom slide's body) cuts the text at the caret and starts a new slide immediately after; the caret lands at the start of the new slide. Plain Enter still inserts a line break.

- New `splitEditableAtCaret(el, providedRange?)` in `richText.tsx`: splits the contentEditable's DOM at the caret. Both halves are serialized through `htmlToMarkup`, so bold, underline, colour and size markup survive on both sides. The before-half is trimmed of trailing whitespace, the after-half starts clean, and the live caret is re-anchored to the end of the remaining content.
- `RichTextEditor` gains two optional props: `onShiftEnterSplit(before, after)` (intercepts Shift+Enter) and `focusOnMount` (the freshly split editor takes focus with the caret at its first character).
- Song editor: a cut inside a section creates the new section right after it, carrying the current section's tag, so a cut inside Verse 1 continues Verse 1. The editor jumps to and focuses the new section.
- Custom slides: a cut inside the body creates a new slide carrying the heading, footer and style override; media stays on the first slide.
- Switching the trigger to Ctrl+Enter later is a one-line change in `RichTextEditor`'s keydown handler.
- Tests: `b53dSplitCaret.test.tsx` (4) cover mid-text split, formatting preservation on both halves, caret-at-start, and no-selection null. Suite 266/266 across 38 files, tsc clean.

## 13.28 Dec 18 B53 (v1.41) — Fix-List Stage C: Startup Speed + Automatic Song Section Detection

- **Item 1 findings — why Scripture felt slow at startup:** the Scripture UI was gated behind a single `kjvReady` flag that only flipped after `ensureBundledLoaded()` finished awaiting KJV, then ASV + BBE + WEB, then every cached SQLite/localStorage Bible pack. On a machine under disk pressure (Windows paging on a nearly-full disk) that chain stretches into seconds, which read as "chapters take long to load". A second contributor: the Pass B2 semantic index fired an automatic build right after boot and again 60 ms after every translation load, tokenizing whole translations on the main thread. Chapter lookups themselves were never the bottleneck; they are pure memory reads once a translation is loaded.
- **Fix 1a — KJV-first boot:** boot now loads KJV alone, flips the Scripture UI ready immediately, and loads ASV/BBE/WEB plus the cached packs in the background. A new translation-load subscription bumps a store version so the translation buttons and the preview-slide memo refresh as each background load lands.
- **Fix 1b — deferred index build:** `passB2SemanticIndex.deferIndexing(15000)` holds automatic index builds for 15 seconds past boot so the first paint is not interrupted by a full-translation tokenize pass; explicit builds (tests, first-query fallback) still run on demand. The disk-low slowdown itself is mostly OS-level paging; these two changes remove the app's own boot-time bursts that made it worse.
- **Item 4 — automatic verse/chorus detection:** new `src/lib/songSections.ts` `detectSongSections()` splits pasted lyrics on blank lines. Explicit markers keep their names (Verse, Chorus, Refrain/Hook, Bridge, Pre-Chorus, Tag, Intro, Outro/Coda, Ending, optional numbers, `V1`/`C1`/`B2` abbreviations). Unmarked blocks that repeat an earlier block become the chorus (a repeat of an explicitly named section reuses that name); remaining unmarked blocks number as verses in order; a marker line with no lyrics is skipped; a bare single-letter line is never a marker.
- **Editor hook:** the song editor's Song Sections card gains a **Paste lyrics** panel: paste the full song, press **Detect sections**, and the detected sections replace the editor's sections (manual + tag buttons still work; Cancel discards).
- Tests: `b53cSongSections.test.ts` (9 cases: explicit markers with repeats, repeat-as-chorus, auto numbering, aliases/abbreviations, marker-only skip, single block, blank input, explicit-repeat reuse, bare-letter safety). Suite: 262 tests green across 37 files; tsc clean.
- **Item 5 (Shift+Enter starts a new slide)** awaits the operator's Shift-vs-Ctrl confirmation before implementation, per the standing confirm-before-build arrangement.
