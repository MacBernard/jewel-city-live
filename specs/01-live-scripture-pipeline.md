# Spec 01 — Module 1: The Live Scripture Pipeline

> **The Boundary Rule:** The pipeline exposes **one clean interface** (`AudioIn → TranscriptEvent → VerseDetectionEvent → ProjectionCommand`). Every capture, transcription, and detection backend is a swappable plugin behind this boundary. The UI never depends directly on Deepgram, Whisper, or Gemini.

---

## 1. Five-Stage Pipeline Architecture

```
[Mixer Audio Input]
        │  (Stage 1: Capture — WASAPI / cpal, 16 kHz mono PCM)
        ▼
[Audio Frame Stream + Signal Health]
        │  (Stage 2: Transcribe — Offline whisper-rs OR Online Deepgram / Gemini Audio)
        ▼
[Rolling Transcript Stream (partial + final segments)]
        │  (Stage 3: Detect — Pass A Offline Regex/Spoken Parser + Pass B Online Gemini Uncited Matcher)
        ▼
[VerseDetectionEvent { ref, confidence, pass, snippet }]
        │  (Stage 4: Fetch — Local SQLite Scripture Store: KJV bundled + cached translations)
        ▼
[Rendered Themed Scripture Slide(s)]
        │  (Stage 5: Project — Operator-Confirm Toast [default] OR Auto-Project → Event Bus → All Outputs)
        ▼
[Main Screen + Stage Display + Audit Log]
```

---

## 2. Stage Specifications

### Stage 1: Capture
- **Source:** Any Windows WASAPI input device; defaults to a direct line-in / USB audio interface from the hall's mixing desk (never a room mic).
- **Audio format:** Resampled internally to 16 kHz, 16-bit mono PCM (native Whisper/Deepgram format) with 20–30 ms framing and energy-based VAD (Voice Activity Detection).
- **Booth Telemetry:** Input gain slider, real-time RMS/peak level meter (dBFS), clipping warning, and signal-health indicator (`Good`, `Low Signal`, `Clipping`, `Disconnected`).

### Stage 2: Transcribe
- **Trait:** `TranscriptionEngine` (`start(audio_rx) -> transcript_tx`, `stop()`, `engine_id()`, `is_offline()`).
- **Offline Engine (Windows First-Class):** `whisper-rs` (`whisper.cpp` bindings with optional CUDA/Vulkan GPU acceleration and CPU fallback). Model selectable in Settings (`tiny.en`, `base.en`, `small.en`, `medium.en`).
- **Online Engine:** Deepgram Nova-3 WebSocket streaming or Gemini Live/Audio API.
- **Failover:** If online engine disconnects or times out (>2.5 s), automatically fall back to local Whisper without dropping audio frames or crashing the UI.
- **Language Roadmap:** English first; **Hausa, Yoruba, Igbo, and Nigerian Pidgin** transcription follow the exact same `TranscriptionEngine` interface as later milestones.
- **First-Class Console Visibility (v1.2):** The transcription view is an always-visible section of the Operator Console: live transcript feed, incoming detections with one-key `Y`/`N` approve or dismiss, Listen On/Off toggle, and the active engine's status (online or offline-ready) remain visible regardless of which library tab is selected.

### Stage 3: Detect
- **Pass A — Offline Sub-Second Reference Matcher (`<50 ms`):**
  - Parses canonical, abbreviated, and spoken forms:
    - `"John 3:16"`, `"John three sixteen"`, `"John chapter 3 verse 16"`
    - `"First Corinthians 13 verse 4 to 7"`, `"1 Cor 13:4-7"`, `"Second Timothy two fifteen"`
    - `"Psalm 23"`, `"Psalms twenty-three verse one"`, `"Song of Solomon 2:4"`, `"Revelation 21:4"`
  - Handles STT homophones and preacher phrasing (`"Romans chapter eight from verse one"`, `"turn your Bibles to Genesis chapter one verse twenty-six"`).
  - Always works 100% offline.
- **Pass B — Online Gemini Translation-Aware Uncited Scripture Detector:**
  - Triggered on finalized transcript chunks (rolling 25–40 second window) when Pass A finds no explicit citation.
  - Matches spoken wording against the verse text across **every configured translation** (not just one), because the preacher may quote from KJV, TPT, AMP, MSG, NIV, NLT, ERV, ASV, BBE, or Nigerian-language translations.
  - Returns `{ book, chapter, verseStart, verseEnd, detectedTranslation, confidence, reasoning }`.
  - **Silence Discipline:** Below configured confidence threshold (default `0.78`), stay silent—never guess loudly on screen.
  - Offline degradation: skipped silently when offline; Pass A continues uninterrupted.

### Stage 4: Fetch
- Resolves normalized `(book_id, chapter, verse_start, verse_end)` against the local scripture store holding Jewel City's full translation set:
  - **Bundled offline (public domain):** KJV, ASV, BBE, WEB (plus rights-verified public-domain Hausa, Yoruba, and Igbo editions).
  - **Cached locally via licensed provider (API.Bible / local pack):** TPT, AMP, MSG, NIV, NLT, ERV, NKJV, ESV, NASB, NET, Hausa, Yoruba, Igbo, Nigerian Pidgin.
- Active translation is **one keystroke away (`T`)** even while projecting live scripture.
- Applies active Scripture Theme pagination rules (max lines/characters per slide, verse-number formatting, reference footer).

### Stage 5: Project
- **Operator-Confirm Mode (Default):** Shows a high-visibility toast on the Operator Deck with verse preview, confidence badge, and one-key controls (`Enter` / `Y` = Approve & Go Live, `Backspace` / `N` = Dismiss, `↑/↓` = Next/Previous verse).
- **Auto-Project Mode (Configurable per service):** Directly pushes high-confidence detections (`>= autoThreshold`) to Main Output + Stage Display while keeping a one-key Undo/Clear (`Esc`).
- **Audit Log:** Every detection logged to SQLite (`timestamp`, `transcript_snippet`, `reference`, `pass`, `confidence`, `action: accepted | dismissed | auto_projected | overridden`) for tuning thresholds against real Jewel City services.
- **One-Keystroke Manual Fallback:** `Ctrl+K` (or `/`) focuses instant reference jump (`"rom 8 28"` → `Enter` → Live in <1 second).
