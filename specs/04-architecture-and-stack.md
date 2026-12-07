# Spec 04 — Architecture, Stack & Operational Constraints

---

## 1. System Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                      Tauri 2 Desktop App (.exe)                      │
│                                                                      │
│  ┌──────────────────────┐   Tauri IPC    ┌────────────────────────┐  │
│  │  React + TS Frontend │ ◄────────────► │   Rust Core Backend    │  │
│  │                      │                │                        │  │
│  │  • Operator Deck     │                │  • SQLite (rusqlite)   │  │
│  │  • Main Output Win   │◄── WebSocket ──┤  • Local Event Bus     │  │
│  │  • Stage Display Win │    (LAN-ready) │    (ws://127.0.0.1:    │  │
│  │                      │                │     17890)             │  │
│  └──────────────────────┘                │  • Display Manager     │  │
│                                          │  • Bible Store (KJV+)  │  │
│                                          │  • Pipeline Boundary   │  │
│                                          │    ├─ Capture (WASAPI) │  │
│                                          │    ├─ STT (Whisper/DG) │  │
│                                          │    └─ Detector (A + B) │  │
│                                          └────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
                                   │
                    (Optional LAN Subscribers)
                    ├─ Future Stage PC Display
                    ├─ Future OBS Browser Source (Alpha / Lower Thirds)
                    └─ Phase 4 Phone/Tablet Remote
```

---

## 2. Local Event Bus Protocol (`ws://127.0.0.1:17890` / LAN-bindable)

All presentation state changes are broadcast as typed JSON envelopes so every window and future LAN client stays in deterministic sync:

```ts
type BusEvent =
  | { type: "STATE_SYNC"; payload: LivePresentationState }
  | { type: "SLIDE_LIVE"; payload: { slide: RenderedSlide | null; nextSlide: RenderedSlide | null; itemTitle: string } }
  | { type: "OUTPUT_MODE"; payload: { mode: "live" | "black" | "clear" | "logo" } }
  | { type: "ALERT_UPDATE"; payload: { congregationAlert: AlertBanner | null; stageNote: StageNote | null } }
  | { type: "TIMER_UPDATE"; payload: { timer: StageTimer | null } }
  | { type: "PIPELINE_STATUS"; payload: PipelineStatus }
  | { type: "PIPELINE_DETECTION"; payload: VerseDetectionEvent };
```

When running in browser-only preview mode (`npm run dev` without Tauri), the frontend seamlessly uses a `BroadcastChannel("jewel-city-live-bus")` transport carrying the exact same `BusEvent` contract, so multi-window Main Output + Stage Display sync works even in plain browser testing.

---

## 3. SQLite Schema (Local-First)

Stored at `%APPDATA%\JewelCityLive\jewel_city_live.db` (with one-click backup to any church-owned folder):

- `songs` (`id`, `title`, `author`, `copyright`, `ccli_number`, `tags_json`, `sections_json`, `theme_id`, `created_at`, `updated_at`)
- `schedules` (`id`, `name`, `service_type`, `is_template`, `items_json`, `active_item_index`, `active_slide_index`, `updated_at`)
- `themes` (`id`, `name`, `is_default`, `config_json`, `updated_at`)
- `media_assets` (`id`, `name`, `folder`, `kind`, `file_path`, `thumbnail_path`, `duration_ms`, `created_at`)
- `bible_translations` (`code`, `name`, `language`, `copyright`, `is_bundled`, `installed_at`)
- `bible_verses` (`translation_code`, `book_id`, `book_name`, `chapter`, `verse`, `text`) + `bible_verses_fts` (FTS5 virtual table for instant keyword search)
- `pipeline_audit_log` (`id`, `timestamp`, `transcript_snippet`, `reference`, `pass`, `confidence`, `action`, `latency_ms`)
- `sermon_archives` (`id`, `service_date`, `service_type`, `title`, `preacher`, `series`, `transcript_json`, `projected_refs_json`, `generated_notes_md`, `generated_devotional_md`)
- `app_settings` (`key`, `value_json`) — API keys stored locally in settings (never hardcoded in source).

---

## 4. Hardware, Reliability & Licensing Constraints

- **Offline-First:** Zero internet required for songs, KJV scripture, schedules, themes, media, stage display, alerts, and Pass A / Whisper scripture detection.
- **Hall PC Baseline:** Windows 10/11 64-bit, 8 GB RAM minimum; NVIDIA/AMD mid-range GPU recommended for sub-second local Whisper (`small.en`), CPU mode supported as floor (`tiny.en` / `base.en`).
- **Audio Hardware Prerequisite:** Direct balanced/line feed from the hall mixing desk into a USB audio interface on the booth PC (never a laptop/room mic).
- **Licensing & Bundling (Locked Dec 6, 2026):**
  - **Public-domain offline bundle:** KJV, ASV, BBE, WEB (and rights-verified public-domain editions of Hausa, Yoruba, and Igbo Bibles) bundle directly inside the Windows installer.
  - **Licensed / API-cached translations:** TPT, AMP, MSG, NIV, NLT, ERV, NKJV, ESV, NASB, NET, and modern Hausa/Yoruba/Igbo/Pidgin translations fetch and cache locally through a licensed Bible text provider (API.Bible) using church-configured API keys, or load from church-licensed local JSON packs.
  - Verify copyright status per language edition before bundling; at least one complete offline set (KJV + public-domain English pack) ships unconditionally so detection and projection never depend on internet access.
  - Worship lyrics projected publicly should be covered under Jewel City's CCLI-type church copyright license.
