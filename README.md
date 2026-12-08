# Jewel City Presenter

**Offline-first Windows church presentation app for Jewel City Church, Gombe** — combining EasyWorship's booth workflow, a dual-pass live audio-to-scripture pipeline, an agentic worship/sermon suite, OBS alpha lower thirds, and a LAN Phone/Tablet Remote.

## Documentation & Specs
- [PRD.md](./PRD.md) — Locked v1.1 architecture, full 18-translation registry, and acceptance criteria
- [docs/OPERATOR_CARD.md](./docs/OPERATOR_CARD.md) — Printable 1-page volunteer desk card (also printable in-app via **Settings → Print 1-Page Operator Card**)
- [specs/01-live-scripture-pipeline.md](./specs/01-live-scripture-pipeline.md) — Module 1: Capture → Transcribe → Detect (Pass A + Pass B) → Fetch → Project
- [specs/02-presentation-core.md](./specs/02-presentation-core.md) — Module 2: Songs, Schedules, 18-Translation Scripture Browser, Media, Jewel City Royal Theme, Multi-Monitor Outputs & Stage Display
- [specs/03-agentic-layer.md](./specs/03-agentic-layer.md) — Module 3: Lyric Following, Voice Commands, Sermon-to-Slides, Sermon Archive (Notes/Quizzes/3-5-7 Day Devotionals), OBS Lower Thirds
- [specs/04-architecture-and-stack.md](./specs/04-architecture-and-stack.md) — Tauri 2 + Rust Core, SQLite WAL, LAN WebSocket Bus, and Hardware/Licensing Constraints

---

## Quick Start

### 1. Run Immediately in Browser Preview Mode (Node.js)
```powershell
npm install
npm run dev
```
Open `http://localhost:1420` for the **Operator Deck**.
- **Main Output:** `http://localhost:1420/?view=output` (or press `F5`)
- **Stage Display:** `http://localhost:1420/?view=stage` (or press `F6`)
- **OBS Alpha Lower Thirds:** `http://localhost:1420/?view=obs`
- **Phone / Tablet Remote:** `http://localhost:1420/?view=remote`
- **Printable Operator Card:** `http://localhost:1420/?view=card`

### 2. Build the Native Windows `.exe` / `.msi` Installer (Tauri 2)
Install the one-time Windows native prerequisites:
```powershell
winget install --id Rustlang.Rustup -e
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```
Restart PowerShell, then run the release script:
```powershell
.\scripts\build-windows.ps1
# Or with native local whisper.cpp bindings (requires LLVM/Clang):
.\scripts\build-windows.ps1 -LocalWhisper
```
Installers are generated in `src-tauri\target\release\bundle\nsis\` and `src-tauri\target\release\bundle\msi\`.

---

## Bundled Offline Bibles (Zero Internet Required)
- **KJV** (66 books, 31,102 verses)
- **ASV 1901** (66 books, 31,102 verses)
- **BBE** (66 books, 31,104 verses)
- Plus full 18-translation registry including **Hausa, Yoruba, Igbo, Nigerian Pidgin**, and licensed English versions (**TPT, AMP, MSG, NIV, NLT, ERV, NKJV, ESV, NASB, WEB, NET**) via API.Bible or local JSON pack import.

## Run Tests & Build
```powershell
npm test
npm run build
```
