# Jewel City Live â€” Full-Stack Forensic Code Audit & Remediation Plan

**Audited Commit:** `5404736` (`main`)  
**Scope:** Complete line-by-line audit of all TypeScript/React frontend files (`src/`), AI & Agentic subsystems (`src/lib/pipeline/`, `src/lib/agentic/`, `AgenticPanel.tsx`, `PipelinePanel.tsx`), and the entire Rust/Tauri backend (`src-tauri/src/`, `tauri.conf.json`, `capabilities/default.json`, `Cargo.toml`).

---

## 1. Honest Professional Verdict

> [!WARNING]
> **Verdict: Impressive feature ambition and strong offline-first foundations, NOT yet hardened for unattended live Sunday AI/LAN deployment.**
>
> As an offline manual church presenter (Bible Quick-Find, EasyWorship library import, Song/Schedule projection, basic local Whisper), the core app is close to production quality. However, **the AI/Agentic features, LAN remote/OBS architecture, and security boundaries currently contain real, repeatable failure modes** that *will* trigger false projections, silent AI failures, accidental blackouts, or transcript data loss during a live church service if shipped as-is.

### Subsystem Readiness Scorecard

| Subsystem | Grade | Honest Assessment |
| --- | :---: | --- |
| **Manual Bible / Songs / Schedule Core** | **B+** | Solid offline KJV/ASV/BBE/WEB store, fast Quick-Find, good EW7 migration core; hurt by `Ctrl+C` clearing live screen, DPI `SlideCanvas` scaling, and editor reset bugs. |
| **AI Scripture Detection (Pass A / B / B2)** | **C-** | Great architecture concept, but Pass A false-triggers on everyday English (`"is"`, `"am"`, `"he"`), drops verses on punctuation, Pass B starves `gemini-2.5-flash` thinking tokens, and online STT breaks on any selected WASAPI device. |
| **Agentic Studio (Voice, Lyrics, Slides, Archive, OBS)** | **D+** | Multiple critical loopholes: wake-word `"Jewel City"`/`"media"` triggers mid-sermon blackouts, lyric follower `+0.12` math cancels its own guard, empty archives hallucinate whole sermons, editing archives corrupts text, and OBS overlay is dead in production builds. |
| **Native Rust Audio & Whisper Engine** | **C** | Good single-instance mutex, adaptive VAD, and 90s watchdog; undermined by unbounded `mpsc` channel, unsupported 24-bit `I32` church mixers, leaked `spawn_blocking` threads, and unsynchronized `transcripts.rs` writes. |
| **Security & LAN Networking** | **F** | Unauthenticated `0.0.0.0:17890` WebSocket lets any hall Wi-Fi device hijack the projector via `STATE_SYNC`; `csp: null` + `$APPDATA/**` scope + unsandboxed `<iframe>` XSS + PowerShell smart-quote command injection + plaintext API keys. |
| **Architecture & Maintainability** | **C-** | Heavy god-components (`OperatorDeck.tsx` at 3,762 lines, `EasyWorshipEditorModal.tsx` at 2,353 lines) are actively causing stale-closure data loss, form wipes, and 10â€“30 Hz full-app re-render storms. |

---

## 2. Tier 1 â€” Critical Showstoppers (Fix Before Live Sunday Use)

### AI & Agentic Critical Loopholes

#### 1. Pass A False-Triggers on Common English Words (`is`, `am`, `he`) & Drops Verses on Punctuation
- **Where:** [bibleParser.ts](../src/lib/bibleParser.ts#L41-L89), [normalizeSpokenNumbers](../src/lib/bibleParser.ts#L145-L218), [parseScriptureReference](../src/lib/bibleParser.ts#L223-L255)
- **What Breaks Live:**
  1. `CANONICAL_BOOKS` registers everyday 2-letter words as book aliases: `"is"` (Isaiah), `"am"` (Amos), `"he"` (Hebrews), `"re"`, `"la"`, `"ho"`, `"na"`, `"pm"`, `"pro"`, `"act"`, `"song"`, `"job"`. Combined with `normalizeSpokenNumbers` (`"one"` / `"first"` â†’ `"1"`), and `REFERENCE_REGEX` matching only the **first** hit with **no chapter/verse bounds check**:
     - *"The service is 9:30"* â†’ matches `is 9:30` â†’ **`Isaiah 9:30`** at **`confidence: 0.96`** â†’ exceeds the `0.90` threshold and **auto-projects a non-existent verse** live!
     - *"The Lord is one"* (Deut 6:4) â†’ `"is 1"` â†’ **`Isaiah 1:1`** (and returns immediately in `pipelineRunner.ts:245-254`, blocking Pass B2/Pass B from ever detecting Deut 6:4).
     - *"He first loved us"* (1 John 4:19) â†’ `"he 1"` â†’ **`Hebrews 1:1`**.
     - *"This is one point from Romans 8:28"* â†’ stops at `"is 1"` and misses `Romans 8:28`.
  2. **Punctuation breaks spoken references:** `tok = tokens[i].replace(/[^a-z0-9:.-]/g, "")` keeps trailing `.` while `cleanWord` strips it, failing `cleanWord === tok` (line 169). Whisper/Deepgram punctuated output `"John chapter three verse sixteen."` fails to convert `"sixteen."` and emits **`John 3:1`**. Commas (`"Romans chapter 8, verse 28"`) fail `REFERENCE_REGEX` and drop the verse to **`Romans 8:1`**. Single-chapter ranges (`"Jude 24-25"`) truncate to `Jude 1:24`, and `"Jude verse 24"` returns `null`.
- **Solution:** Separate **typed Quick-Jump aliases** from **spoken Pass A aliases** (never allow 2-letter English stopwords `is/am/he/re/la/ho/na/pm/pro` in spoken mode; require explicit `chapter`/`verse`/`:` for ambiguous words like `job`/`mark`/`song`/`act`). Strip trailing punctuation before `WORD_NUMBERS` lookup, allow commas between chapter and `verse`, iterate `matchAll`, and validate `(book, chapter, verseStart, verseEnd)` against `bibleStore` bounds before accepting any match.

#### 2. `gemini-2.5-flash` Thinking Tokens Starve `maxOutputTokens` (Silent Pass B & Gemini Audio Failure)
- **Where:** [passBGemini.ts](../src/lib/pipeline/passBGemini.ts#L71-L100), [transcriptionEngines.ts](../src/lib/pipeline/transcriptionEngines.ts#L370-L391), [sermonToSlides.ts](../src/lib/agentic/sermonToSlides.ts#L154-L176), [sermonArchive.ts](../src/lib/agentic/sermonArchive.ts#L110-L119)
- **What Breaks Live:** `gemini-2.5-flash` enables internal thinking by default, and thinking tokens count toward `maxOutputTokens`. Setting `maxOutputTokens: 160` (Pass B) or `256` (Gemini Audio) without `thinkingConfig: { thinkingBudget: 0 }` causes the model to burn its token budget on reasoning (`finishReason: "MAX_TOKENS"`), returning empty text or truncated JSON that `catch` silently discards as `null`, while adding 1â€“5s latency.
- **Solution:** Add `thinkingConfig: { thinkingBudget: 0 }` to `generationConfig` on all low-latency Gemini calls (`passBGemini`, `GeminiAudioEngine`, `sermonToSlides`, `sermonArchive`), bump `maxOutputTokens` (`256` Pass B / `512` Audio / `4096` Slides & Devotionals), and add `AbortController` timeouts (`6-8s` Pass B, `10s` Audio, `20s` Studio) so flaky church Wi-Fi never deadlocks `passBInFlight`.

#### 3. Voice Commands Can Black Out or Hijack the Screen Mid-Sermon
- **Where:** [voiceCommands.ts](../src/lib/agentic/voiceCommands.ts#L9-L109), [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L999-L1045)
- **What Breaks Live:**
  1. **Wake-word loophole (`line 59`):** Uses `"jewel city"` (the church's own name!) and `"media"`, and captures `(.+)$` across the rest of the sentence while lines 89â€“106 only anchor `$` (not `^`). *"At Jewel City we will never go back"* â†’ fires `prev`. *"Tell media don't put a black screen"* â†’ immediately executes **`black`** on the sanctuary projector with zero confirmation and zero undo!
  2. **Prefix collisions (`line 71`):** `rawTarget.startsWith(phrase)` matches `"change to network"` â†’ `NET`, `"change to passionate"` â†’ `TPT`, `"switch to websites"` â†’ `WEB`, `"change to messages"` â†’ `MSG`.
  3. **Wrong translation switch (`OperatorDeck.tsx:1034-1040`):** Requesting an uninstalled translation (`HAU`, `NIV`) logs `"Switch Bible â†’ HAU"` while silently calling `handleCycleTranslation(1)` to a completely different Bible.
  4. **Simulator fires live commands (`OperatorDeck.tsx:1371`):** `handleSimulateTranscript` calls `module3TranscriptRef.current(seg)` without excluding `seg.engine === "Simulator"`.
- **Solution:** Use a distinct non-sermon wake phrase (`"booth command"` / `"operator"`), anchor commands strictly (`^...$`) within â‰¤5 words after the wake phrase, remove `"go back"`, replace `.startsWith` with exact word matching, never cycle translations when a requested translation isn't installed, exclude `Simulator`, and gate destructive actions (`black`/`clear`/`logo`) behind a live toast with instant Undo or confirmation.

#### 4. Lyric Follower Math Bug, Partial Thrashing & Out-of-Bounds Blank Screen
- **Where:** [lyricFollower.ts](../src/lib/agentic/lyricFollower.ts#L76-L126), [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L1047-L1066), [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L3261-L3266)
- **What Breaks Live:**
  1. **Broken anti-flip-flop math (`lines 97 & 115`):** Line 97 adds `+0.12` to `score` for `i === currentSlideIndex + 1`, then line 115 checks `if (bestScore < currentScore + 0.12)`. The `+0.12` cancels itself out! Any exact tie (such as auto-split slides or repeated refrains) jumps immediately on line 1.
  2. **Runs on unstable partials (`OperatorDeck.tsx:1048`):** Unlike voice commands, lyric follow does not check `seg.isFinal`, causing flickering suggestions and premature auto-advances.
  3. **Backward chorus jump (`line 99`):** Strict `>` from index `0` makes `Chorus #1` always beat `Chorus #2` on ties, jumping backward from a Bridge.
  4. **Stale suggestion blanks live screen (`OperatorDeck.tsx:597-608, 3261`):** `pushLive` and `stepLive` never clear `lyricSuggestion`. Clicking a stale "Advance Slide" (`targetSlideIndex: 6`) after switching to a 2-slide scripture sets `liveSlideIndex = 6` â†’ `liveSlides[6] === undefined` â†’ **blank live screen**.
- **Solution:** Compare raw scores against `currentScore + 0.12` before adding tie-breaking forward bias; prefer nearest forward slide on ties; require `seg.isFinal` (or 2 consecutive consistent partials) + â‰¥3 content tokens; clear `lyricSuggestion` in `pushLive`/`stepLive`/mode-off and clamp `targetSlideIndex` to `liveSlides.length - 1`.

#### 5. WASAPI Device Name Breaks Online STT in Tauri + Broken Offline Failover Race
- **Where:** [PipelinePanel.tsx](../src/components/PipelinePanel.tsx#L116-L126), [audioCapture.ts](../src/lib/pipeline/audioCapture.ts#L210), [pipelineRunner.ts](../src/lib/pipeline/pipelineRunner.ts#L126-L203), [transcriptionEngines.ts](../src/lib/pipeline/transcriptionEngines.ts#L235-L277)
- **What Breaks Live:**
  1. Selecting any specific mixer in Tauri stores the WASAPI display name (`"Line In (Realtek...)"`). Switching to Deepgram or Gemini Audio passes that string to WebView2 `getUserMedia({ audio: { deviceId: { exact: name } } })`, throwing `OverconstrainedError` every time.
  2. When Deepgram fails over to Offline Whisper, `failoverToOffline()` never stops `this.capture` (leaving Web Audio competing with WASAPI), never subscribes to `pipeline://telemetry`, and has no `failoverInFlight` guard â€” so `onerror` + `onclose` spawn **two concurrent Whisper failovers**.
- **Solution:** Route Rust WASAPI PCM into online engines inside Tauri (or map WASAPI name â†’ browser `MediaDeviceInfo.label` with `{ ideal }` fallback). Add a `failoverInFlight` + `runGeneration` guard, set `this.stopped = true` before `onFailoverNeeded`, stop `this.capture`, and route failover through `startWithEngine(new OfflineWhisperEngine())`.

#### 6. Sermon Archive Hallucination on Empty Transcript + Self-Corrupting Transcript Editor + Stale Closure Resurrection
- **Where:** [AgenticPanel.tsx](../src/components/AgenticPanel.tsx#L148-L191), [AgenticPanel.tsx](../src/components/AgenticPanel.tsx#L619-L637), [sermonArchive.ts](../src/lib/agentic/sermonArchive.ts#L87)
- **What Breaks Live:**
  1. Saving an archive with no transcript stores a 114-char placeholder string (`"Recorded service transcript. Paste or dictate..."`). Because `114 >= 30`, Gemini runs on the placeholder and **hallucinates an entire sermon, study guide, 6-question quiz, and 5-day devotional**.
  2. Editing the transcript `<textarea>` (`lines 619-634`) concatenates a synthetic header (`"Transcript (X chars) â€” ... Projected Scriptures: ..."`) into `value` and saves the entire `e.target.value` back into `transcriptText` â€” **duplicating the header on every single keystroke**!
  3. `handleGenerateArtifact` closes over `selectedArchive` across an async Gemini call, resurrecting deleted archives or overwriting edits.
- **Solution:** Store `""` for empty transcripts and use HTML `placeholder`; separate the metadata header from `<textarea>` and add an explicit `"Transcript"` tab alongside `"Notes" | "Quiz" | "Devotional"`; merge generated artifacts by `archiveId` via functional `setSermonArchives(prev => ...)`.

#### 7. OBS Alpha Lower Thirds & LAN `/stage` + `/obs` Are Completely Dead in Production
- **Where:** [AgenticPanel.tsx](../src/components/AgenticPanel.tsx#L101-L104), [remote_server.rs](../src-tauri/src/remote_server.rs#L32-L66), [eventBus.ts](../src/lib/eventBus.ts#L39-L56)
- **What Breaks Live:**
  1. `AgenticPanel.tsx:103` generates `http://tauri.localhost/?view=obs` in production builds, which external OBS Studio cannot resolve.
  2. `remote_server.rs:34-35` advertises `/stage` and `/obs` on port `17891`, but `spawn_mobile_remote_http` (`lines 55-66`) discards the HTTP request line and **always returns the Phone Remote HTML** on every path.
  3. `eventBus.ts:39-41` only connects WebSocket when `isTauriRuntime() === true`, so external browsers/OBS/Stage PCs (`isTauriRuntime() === false`) **never connect to `ws://...:17890`** and stay blank forever.
- **Solution:** Parse HTTP request paths in `remote_server.rs` and serve real transparent `/obs` and `/stage` HTML pages; pull `obs_url` from `tauriGetRemoteInfo()` in `AgenticPanel.tsx`; connect WebSocket in `eventBus.ts` for `?view=obs|stage|remote` regardless of `isTauriRuntime()`.

---

### Security, Live Projection & Data-Loss Showstoppers

#### 8. Unauthenticated LAN WebSocket Lets Any Wi-Fi Device Hijack the Sanctuary Projector
- **Where:** [event_bus.rs](../src-tauri/src/event_bus.rs#L40-L96), [lib.rs](../src-tauri/src/lib.rs#L652), [backupAndRemote.ts](../src/lib/backupAndRemote.ts#L23-L52)
- **What Breaks Live:**
  - Port `17890` binds unconditionally to `0.0.0.0:17890` with zero authentication and no `Origin` check (CSWSH).
  - PIN defaults to `""` (open to everyone on church Wi-Fi), and even when set, PIN validation happens **only in `OperatorDeck.tsx`** for `REMOTE_COMMAND`. Any LAN device can send a forged `{"type":"STATE_SYNC", ...}` directly to `ws://<booth-ip>:17890` â€” `event_bus.rs:88-93` overwrites `latest_state` and rebroadcasts it straight to the sanctuary projector!
  - Worse, `event_bus.rs:93` rebroadcasts incoming `REMOTE_COMMAND` frames (containing the operator's plaintext `pin`) to **every connected client**.
- **Solution:** Bind `127.0.0.1` by default unless LAN remote is explicitly enabled; **never** accept `STATE_SYNC` from external WS clients (only trusted local `bus_publish`); validate `Origin` + server-side session token/rate-limited PIN in `event_bus.rs`; never rebroadcast credentialed commands.

#### 9. Disabled CSP + Overbroad File Scope + Unsandboxed `<iframe>` XSS + PowerShell Smart-Quote Injection + Path Traversal
- **Where:** [tauri.conf.json](../src-tauri/tauri.conf.json#L26-L32), [SlideCanvas.tsx](../src/components/SlideCanvas.tsx#L60), [SlideCanvas.tsx](../src/components/SlideCanvas.tsx#L184-L190), [ew_importer.rs](../src-tauri/src/ew_importer.rs#L1427-L1432), [ew_importer.rs](../src-tauri/src/ew_importer.rs#L1552-L1561), [library.rs](../src-tauri/src/library.rs#L796-L813), [media_index.rs](../src-tauri/src/media_index.rs#L166-L182)
- **What Breaks Live:**
  1. `tauri.conf.json` sets `"csp": null` and `assetProtocol.scope: ["$APPDATA/**", "$DOCUMENT/**", "$RESOURCE/**"]`, exposing `%APPDATA%\com.jewelcity.live\config.json` (plaintext API keys) and all user documents to any WebView. Secondary display windows share full privileged capabilities in `capabilities/default.json` and release builds ship with `"devtools"` enabled (`Cargo.toml:22`).
  2. `parseFeedEmbed` / `SlideCanvas.tsx:184` renders arbitrary unvalidated URLs (`javascript:`, `data:text/html,...`) in an **unsandboxed `<iframe>`**, and `SlideCanvas.tsx:60` interpolates unquoted `bg.mediaSrc` into CSS `url(...)`. Combined with #8 (forged `STATE_SYNC`), any device on church Wi-Fi gets full code execution + local file read inside the booth PC's WebView2!
  3. `ew_importer.rs:1552` and `library.rs:799` build PowerShell `-Command` strings escaping only ASCII `'`, missing Windows PowerShell 5.1 Unicode smart quotes (`â€™` `\u{2019}`), enabling OS command injection (and breaking church files like `Godâ€™s Grace.pptx`).
  4. `ew_importer.rs:1429` joins untrusted `m.filename` from `Media.db` without stripping path separators/`..`; `media_index.rs:166-181` skips `..` checks on its absolute-path and `/media/` branches.
  5. API keys are stored plaintext in both `localStorage` and `%APPDATA%\config.json` and sent in `?key=` URL query strings.
- **Solution:** Enforce strict `csp` and scope `assetProtocol` exclusively to `<library_dir>/media`; restrict capabilities to `"main"` window and debug-gate `devtools`; enforce `http:`/`https:` allowlist + `sandbox` on feed `<iframe>`; pass PowerShell paths via env vars (never string interpolation); canonicalize/strip `..` in `ew_importer.rs` and `media_index.rs`; move Gemini keys to `x-goog-api-key` header and DPAPI/Credential Manager storage (never `localStorage` in Tauri).

#### 10. Concurrent Transcript Writes Can Wipe an Entire Service Day + Library Move Drops `transcripts/`
- **Where:** [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L1087-L1135), [transcripts.rs](../src-tauri/src/transcripts.rs#L71-L116), [library.rs](../src-tauri/src/library.rs#L704-L758)
- **What Breaks Live:**
  1. Every final utterance fires an unqueued `flushActiveTranscriptSession(false)` with **no Rust mutex**. Concurrent writes race on the same `<date>.json.tmp` and call `fs::remove_file(&target_path)` before `fs::rename`. If a racing read fails `serde_json::from_str`, `transcripts.rs:84` executes `.unwrap_or(empty)` and **permanently overwrites the entire day's earlier services**.
  2. `move_library_safely` (`library.rs:704, 755`) only moves `["media", "backups", "models"]` â€” **completely omitting `transcripts/` and `logs/`**, stranding all saved sermon transcripts whenever an operator relocates their Data Library.
  3. Same non-atomic `remove_file`-before-`rename` race exists in `library.rs:151-154, 193-196` (`config.json`).
- **Solution:** Debounce & serialize transcript flushes in `OperatorDeck.tsx` (clearing ref only after `await` succeeds); add a `Mutex<()>` in `AppState`, quarantine unparseable JSON instead of wiping it, use unique temp files + Win32 `MoveFileExW(MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)`; include `"transcripts"` and `"logs"` in `move_library_safely` and quiesce active writers before moving.

#### 11. `Ctrl+C` Clears the Live Sanctuary Screen + `SlideCanvas` Clips Auto-Fit on 720p / DPI-Scaled Projectors
- **Where:** [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L1480-L1488), [SlideCanvas.tsx](../src/components/SlideCanvas.tsx#L27), [SlideCanvas.tsx](../src/components/SlideCanvas.tsx#L95-L103)
- **What Breaks Live:**
  1. Lines 1480â€“1488 match `|| e.key.toLowerCase() === "b" / "c" / "l"` without checking `!e.ctrlKey && !e.metaKey && !e.altKey`. Selecting text in the Live Transcript pane and pressing **`Ctrl+C`** immediately clears the congregation screen live!
  2. `SlideCanvas.tsx:27` hardcodes `scaleFactor = scale === "fullscreen" ? 1 : ...` while `slideAutoFit.ts:332` outputs 1080p-normalized pixel sizes. On a 720p projector or a 1080p screen at 150% Windows DPI scaling (`1280Ã—720` CSS px), auto-fitted text renders **1.5Ã— too large and clips** against `overflow-hidden`.
- **Solution:** Require `!e.ctrlKey && !e.metaKey && !e.altKey` on bare single-letter hotkeys and respect `shortcutMap`. Use `ResizeObserver` (or CSS `cqh`) in `SlideCanvas` to compute `scaleFactor = containerHeight / 1080` dynamically for every thumbnail, monitor, 720p, DPI-scaled, and 4K display.

#### 12. Native Audio/Whisper: Unbounded `mpsc` Latency Spiral, Unsupported 24-Bit Mixers (`I32`), and Leaked Loader Threads
- **Where:** [lib.rs](../src-tauri/src/lib.rs#L411-L469), [audio_capture.rs](../src-tauri/src/audio_capture.rs#L122-L155), [audio_capture.rs](../src-tauri/src/audio_capture.rs#L265-L355), [stt_whisper.rs](../src-tauri/src/stt_whisper.rs#L857-L952)
- **What Breaks Live:**
  1. **Unbounded `mpsc::channel()` (`lib.rs:469`):** Queues thousands of chunks during 5â€“60s model load (flooding VAD calibration) and grows unboundedly whenever CPU inference lags real-time, causing multi-minute transcript lag.
  2. **24-bit/32-bit mixers fail (`audio_capture.rs:340-345`):** Only `F32`, `I16`, `U16` are handled; pro church USB mixers exposing `SampleFormat::I32` hit `_ => &[f32]`. Plus `err_fn` never emits `"disconnected"`, resampling has no anti-aliasing filter or phase carryover, and the real-time WASAPI callback acquires a `Mutex` and emits IPC at 50â€“100 Hz.
  3. **Leaked threads & orphaned capture (`stt_whisper.rs:857-944`, `lib.rs:411-438`):** Watchdog timeout cannot cancel native `spawn_blocking` C++ load (permanently holding up to 1.5 GB RAM), worker exit leaves WASAPI capture running indefinitely, and `audio_start_capture` sleeps 3s *under mutex* then spawns a duplicate worker anyway if the old one was mid-inference.
- **Solution:** Use a bounded ring/sync channel (`try_send`, discarding frames before `READY` and shedding oldest on lag); handle `I32`, emit `"disconnected"` on error, use `AtomicU32` for gain + throttled 10 Hz telemetry off the RT thread, and use a filtered stateful resampler; stop `running` flag when worker exits and make `audio_start_capture` async with single-flight worker lifecycle control.

---

## 3. Tier 2 â€” High-Severity Defects (Quality, Data Integrity & UX)

| # | Area | Exact Location | Confirmed Defect & Fix |
| --- | --- | --- | --- |
| **H1** | **Pass B2 Index** | [passB2Semantic.ts](../src/lib/pipeline/passB2Semantic.ts#L855-L921), [L1063-L1067](../src/lib/pipeline/passB2Semantic.ts#L1063-L1067), [L1638-L1751](../src/lib/pipeline/passB2Semantic.ts#L1638-L1751) | Concurrent `Re-index` wipes shared arrays mid-async-build; mid-build queries produce `NaN` (`conceptIdf` empty); sync `buildIndexSync()` and uncapped `"lord"`/`"god"` browser searches freeze the main thread across 45k+ verses. **Fix:** Build into a detached index and swap atomically; move indexing to a Web Worker; intersect posting lists smallest-first. |
| **H2** | **Pass B2 Semantics** | [passB2Semantic.ts](../src/lib/pipeline/passB2Semantic.ts#L165-L219), [L515-L538](../src/lib/pipeline/passB2Semantic.ts#L515-L538), [L641-L687](../src/lib/pipeline/passB2Semantic.ts#L641-L687) | Destructive mappings (`maketh`/`lie`/`lies` â†’ `"rest"`, `sound` â†’ `"soundmind"`, `continually` â†’ `"cease"`, `need`â†’`"lack"` vs `needs`â†’`"need"`), `code > 127` glues `\u00A0`/`â€¦` into words, and Hausa hooked letters `É“/É—/Æ™` get stripped. **Fix:** Replace single-word conflations with multi-word phrase rules; use `/\p{L}|\p{N}/u` + Hausa hook transliteration. |
| **H3** | **Pass B Validation** | [passBGemini.ts](../src/lib/pipeline/passBGemini.ts#L103-L135), [pipelineRunner.ts](../src/lib/pipeline/pipelineRunner.ts#L301-L308) | `verseEnd` isn't checked for `NaN` or clamped to chapter verse count (`John 3:16-99`); `confidence` isn't clamped to `[0,1]`; `matchedTranslation` is dropped; Pass B fires even when key is marked `INVALID KEY`. **Fix:** Clamp `verseEnd` & `confidence`, pass `matchedTranslation`, gate on key validity / 401 backoff. |
| **H4** | **Sermon-to-Slides** | [sermonToSlides.ts](../src/lib/agentic/sermonToSlides.ts#L60-L85), [L195-L235](../src/lib/agentic/sermonToSlides.ts#L195-L235) | Gemini non-string `body` crashes `slideRenderer.ts:494`; hallucinated refs (`John 99:99`) pass regex without `bibleStore` bounds check; offline parser turns short points containing `"is 1"`/`"he 1"` into fake scripture slides. **Fix:** Validate Gemini JSON schema & `bibleStore` bounds; require â‰¥75% block coverage for pure-scripture offline slides. |
| **H5** | **Detected Verses** | [detectedVersesHistory.ts](../src/lib/detectedVersesHistory.ts#L43-L67), [L128-L152](../src/lib/detectedVersesHistory.ts#L128-L152), [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L918-L976) | Re-detecting + dismissing an already-`live` verse downgrades it to `dismissed`; dismissed false positives leak into Sermon Archives; single-slot `pendingDetection` orphans prior detections; `persistSchedule` closes over stale `schedules` and clobbers detections. **Fix:** Track `everLive`; filter `status === "live"` for archive export; convert `persistSchedule` to functional updater; queue pending detections. |
| **H6** | **Editor & Batch Import Data Loss** | [EasyWorshipEditorModal.tsx](../src/components/EasyWorshipEditorModal.tsx#L237-L405), [L573-L636](../src/components/EasyWorshipEditorModal.tsx#L573-L636), [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L2742-L2747) | `EasyWorshipEditorModal` `useEffect` depends on `[songs, media]`, **wiping all imported presentation slides & unsaved edits** immediately on file import; split slides collide `safePreviewIdx` with pre-split `songSections`/`customSlides`; `onAddMedia` stale closure drops files `1..(N-1)` on batch import. **Fix:** Remove `songs`/`media` from init effect; separate `activeSourceIdx` from `activePreviewSlideIdx`; batch `setMedia(prev => ...)`. |
| **H7** | **Rich Markup & Auto-Fit** | [slideAutoFit.ts](../src/lib/slideAutoFit.ts#L80), [L334-L499](../src/lib/slideAutoFit.ts#L334-L499), [StageWindow.tsx](../src/views/StageWindow.tsx#L160), [ObsOverlayWindow.tsx](../src/views/ObsOverlayWindow.tsx#L107) | Auto-fit strips `[size=1.55]`/`**bold**` before measuring and can split mid-tag; Stage, OBS, Remote, and list rows leak raw `[color=...]`/`**` markup; double-clicking schedule items & Editor preview omit `outputResolution`. **Fix:** Make auto-fit markup-aware; strip/render rich markup on Stage/OBS/Remote; thread `outputResolution` everywhere. |
| **H8** | **Performance & Session Pollution** | [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L995-L997), [L1105-L1145](../src/views/OperatorDeck.tsx#L1105-L1145), [L2797](../src/views/OperatorDeck.tsx#L2797), [LibraryDock.tsx](../src/components/LibraryDock.tsx#L1883-L1903) | 10â€“30 Hz `setTelemetry` re-renders all 3,762 lines of `OperatorDeck` + re-joins `sessionTranscriptLines`; every spoken sentence triggers `O(NÂ²)` disk rewrite + full directory re-read in `TranscriptHistoryPanel`; Simulator pollutes `sessionTranscriptLines`; switching dock tabs unmounts `AgenticPanel` and wipes unsaved slides/outlines. **Fix:** Isolate telemetry/transcript pane; debounce transcript writes; exclude Simulator; lift or CSS-hide `AgenticPanel` state. |
| **H9** | **Media, Backup & API.Bible** | [mediaLibrary.ts](../src/lib/mediaLibrary.ts#L320-L328), [SlideCanvas.tsx](../src/components/SlideCanvas.tsx#L214-L238), [backupAndRemote.ts](../src/lib/backupAndRemote.ts#L73-L94), [storage.ts](../src/lib/storage.ts#L435-L447), [apiBibleClient.ts](../src/lib/apiBibleClient.ts#L260-L284) | HLS `.m3u8` fails silently in WebView2 (no `hls.js`); PDF/PPTX slides only render grey placeholder boxes; backup restore skips schema validation and never clears old SQLite rows (ghost resurrection); deleting all items resurrects factory defaults; `apiBibleClient.ts` Format 2 ASCII lookahead breaks Yoruba/Igbo/Hausa accented letters (`á»Œ/áº¸/á¹¢/á»Š/á»¤/Æ/ÆŠ/Æ˜`). **Fix:** Add `hls.js`, validate backup schema + transactional replace, add `seeded_v1` flag, use Unicode `/\p{L}/u` in `apiBibleClient.ts` + 429 backoff. |
| **H10** | **Listener Leaks & Live Edits** | [transcriptionEngines.ts](../src/lib/pipeline/transcriptionEngines.ts#L70-L120), [OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L597-L608), [bibleStore.ts](../src/lib/bibleStore.ts#L402-L415) | `OfflineWhisperEngine.start()` leaks 4 Tauri listeners when `audio_start_capture` throws; editing a currently live item/song/theme never updates `liveSlides`; `bibleStore.getVerseRange()` crashes on empty chapters and silently clamps out-of-range verses to the wrong verse. **Fix:** Unlisten in `catch` + `runGeneration`; sync/flag `liveSlides` on edit; return `[]` on out-of-bounds/empty chapters. |

---

## 4. Tier 3 â€” Medium & Low Defects, Edge Cases & Dead Code

### Rust Backend Edge Cases
- **EasyWorship Importer ([ew_importer.rs](../src-tauri/src/ew_importer.rs#L485-L538), [L1552-L1605](../src-tauri/src/ew_importer.rs#L1552-L1605)):** PowerPoint COM export lacks `try/finally` `$ppt.Quit()` and per-file kill timeout (leaks `POWERPNT.EXE`); `slide_files.sort()` sorts lexicographically (`Slide1, Slide10, Slide2`); RTF decoder mangles CP1252/UTF-8 bytes â‰¥ `0x80` and UTF-16 surrogates; `poster_dir` uses raw `source_dir` instead of `profile_root`; `fs::copy` errors are silently ignored.
- **SQLite & Media ([db.rs](../src-tauri/src/db.rs#L42-L48), [media_index.rs](../src-tauri/src/media_index.rs#L250-L275), [library.rs](../src-tauri/src/library.rs#L270-L289)):** Missing `busy_timeout` + second `Database::open` in `media_reindex_thumbnails` causes `SQLITE_BUSY`; `.lock().expect()` poison panics; `ffmpeg` has no timeout; synchronous `powershell.exe` USB check stalls Tauri commands 1â€“3s; hardcoded fallback path `C:\Users\bened\Documents\Jewel City Live` ([library.rs:17](../src-tauri/src/library.rs#L17)).
- **Whisper VAD & Download ([stt_whisper.rs](../src-tauri/src/stt_whisper.rs#L364-L500), [L1175-L1280](../src-tauri/src/stt_whisper.rs#L1175-L1280)):** No 300 ms pre-roll ring buffer (clips opening syllables); hard 5s cutoff with zero overlap splits citations; 650 ms trailing silence inflates denominator of `HALLUCINATION_MIN_VOICED_RATIO` (dropping short `"John 3:16"` utterances); `curl.exe` has no `--connect-timeout`/`--speed-limit`.
- **Multi-Monitor & Shutdown ([displays.rs](../src-tauri/src/displays.rs#L67-L116), [lib.rs](../src-tauri/src/lib.rs#L624-L628)):** Mixed-DPI position division misplaces projector windows on 150% laptop + 100% projector setups; closing `main` never stops `active_capture` or runs `PRAGMA wal_checkpoint(TRUNCATE)`; `event_bus.rs:77` terminates display sync on `RecvError::Lagged`.

### Frontend Edge Cases
- **SRT & Exports ([transcriptHistory.ts](../src/lib/transcriptHistory.ts#L176-L192), [TranscriptHistoryPanel.tsx](../src/components/TranscriptHistoryPanel.tsx#L19-L27)):** 800 ms minimum cue length creates overlapping SRT timestamps when segments are <800 ms apart; "All Sessions" `.srt` silently exports only the last session; synchronous `URL.revokeObjectURL` after `a.click()` can abort downloads in WebView2; `AgenticPanel` uses UTC date while `transcriptHistory` uses local date (midnight mismatch in UTC+1 Gombe).
- **Pipeline UI & Browser Fallback ([PipelinePanel.tsx](../src/components/PipelinePanel.tsx#L563-L643), [transcriptionEngines.ts](../src/lib/pipeline/transcriptionEngines.ts#L136-L170), [apiKeyValidator.ts](../src/lib/pipeline/apiKeyValidator.ts#L60-L161)):** Clicking Save double-fires validation (`onBlur` + `onClick`); browser `SpeechRecognition` loops infinitely on `not-allowed`/`network` errors; `apiKeyValidator` marks `429`/`5xx` and least-privilege Deepgram streaming keys as `INVALID`; `PipelineRunner` overwrites live rolling window on simulator tests and skips utterances while `passBInFlight`.
- **EventBus & Misc UI ([OperatorDeck.tsx](../src/views/OperatorDeck.tsx#L577-L585), [LibraryDock.tsx](../src/components/LibraryDock.tsx#L516-L524)):** `OperatorDeck` re-subscribes `presentationBus` on every live state change and `eventBus.ts` double-delivers events over `BroadcastChannel` + WS; `LibraryDock` song edit strips `tags`/`ccliNumber`/`themeId`/`styleOverride` and desyncs API.Bible key from `AppData`.

### Confirmed Dead Code to Remove
1. [ScheduleItemEditorModal.tsx](../src/components/ScheduleItemEditorModal.tsx) â€” **434 lines**, zero imports (superseded by `EasyWorshipEditorModal.tsx`).
2. [pipeline.rs](../src-tauri/src/pipeline.rs) â€” Phase 1 unused traits & hardcoded `running: false` / `-60.0 dB` stub.
3. Duplicate `clearSlideFitCache` / `clearAutoFitCache` in [slideAutoFit.ts](../src/lib/slideAutoFit.ts#L49-L51), dead `autoLoopSeconds` field in [storage.ts](../src/lib/storage.ts#L228), unreachable `else if (this.ws)` branch in [eventBus.ts](../src/lib/eventBus.ts#L108-L110).

---

## 5. The Best Solution â€” 4-Wave Remediation Roadmap

Trying to fix everything in one monolithic patch risks regressions. The cleanest engineering path is **4 tight, test-backed waves**:

```mermaid
flowchart LR
    W1["Wave 1: Live Sunday Safety & AI Fixes<br/>(Pass A, Gemini thinkingBudget, Voice, Lyrics, Ctrl+C, SlideCanvas DPI)"]
    W2["Wave 2: Security & Network Hardening<br/>(WS Auth/STATE_SYNC, CSP/Scope, Feed XSS, PS Env Vars, OBS/Stage Routes)"]
    W3["Wave 3: Native Audio, Data Integrity & Studio<br/>(Bounded PCM, I32 WASAPI, Transcript Mutex/Move, Archive & Editor Fixes)"]
    W4["Wave 4: Architecture & Maintainability<br/>(Decompose OperatorDeck/Editor, Web Worker Pass B2, Delete Dead Code)"]
    W1 --> W2 --> W3 --> W4
```

### Wave 1 â€” Live Sunday Safety & AI Accuracy (Highest Immediate Impact)
1. **Fix `bibleParser.ts`:** Split spoken vs typed book aliases (remove `is/am/he/re/la/ho/na/pm/pro` from spoken Pass A), fix trailing `.`/`,` punctuation and single-chapter ranges, iterate `matchAll`, and enforce `bibleStore` chapter/verse bounds.
2. **Fix all Gemini calls (`passBGemini`, `GeminiAudioEngine`, `sermonToSlides`, `sermonArchive`):** Add `thinkingConfig: { thinkingBudget: 0 }`, `AbortController` timeouts, `x-goog-api-key` header, strict response schema & `verseEnd`/`confidence` clamping.
3. **Fix Voice Commands & Lyric Follower:** Replace wake words (`"booth command"`), anchor `^...$`, remove `"go back"`, exact translation matching, exclude Simulator, add Undo toast for destructive actions; fix `+0.12` raw-score margin, `isFinal` gating, forward tie-break, and `lyricSuggestion` clearing/clamping.
4. **Fix `OperatorDeck` & `SlideCanvas` booth traps:** Guard `b`/`c`/`l` with `!e.ctrlKey && !e.metaKey && !e.altKey` (`Ctrl+C` bug), replace fixed `scaleFactor` with `ResizeObserver` `containerHeight / 1080`, fix `EasyWorshipEditorModal` init effect (`songs`/`media` deps) & batch media import stale closure.
5. **Fix WASAPIâ†’Online STT & Failover:** Resolve device by label (or stream WASAPI PCM to Deepgram/Gemini), add `failoverInFlight` + `runGeneration` + `capture.stop()` in `PipelineRunner`.

### Wave 2 â€” Security Lockdown & Real OBS/Stage Networking
1. **Lock down `event_bus.rs` & `remote_server.rs`:** Default to `127.0.0.1` (opt-in LAN toggle), reject external `STATE_SYNC`, validate `Origin` + server-side PIN/token with rate limiting, never rebroadcast PINs, handle `RecvError::Lagged`, and serve real `/obs` (transparent alpha) and `/stage` pages + connect WS in `eventBus.ts` for non-Tauri display views.
2. **Lock down Tauri & Frontend XSS:** Set strict `csp`, narrow `assetProtocol` to `<library_dir>/media`, restrict capabilities to `"main"`, debug-gate `devtools`, enforce `http:`/`https:` + `sandbox` on feed `<iframe>`, eliminate PowerShell string interpolation (use env vars), canonicalize paths in `ew_importer.rs`/`media_index.rs`, and remove secrets from `localStorage` in Tauri.

### Wave 3 â€” Native Audio Hardening, Data Integrity & Agentic Polish
1. **Harden Rust Audio & Whisper:** Bounded PCM ring/channel (discard pre-READY, shed oldest on lag), support `SampleFormat::I32`, emit `"disconnected"` on `err_fn`, add 300 ms pre-roll + overlap + fixed voiced-ratio denominator, single-flight async worker start/stop.
2. **Eliminate Data-Loss Races:** Add `Mutex<()>` + atomic `MoveFileExW` + corrupt-file quarantine in `transcripts.rs` and `library.rs`; debounce transcript flushes in `OperatorDeck.tsx`; include `transcripts/` & `logs/` in `move_library_safely`; add `busy_timeout` + shared `Arc<Database>` in `db.rs`; fix `AgenticPanel` empty-transcript hallucination, self-corrupting textarea, stale-closure save race, tab-switch unmount, and `DetectedVerses` `live`â†’`dismissed` / archive-leak bugs.
3. **Fix SRT, Backup, Media & Nigerian Bible Parsing:** Prevent overlapping SRT cues, defer `URL.revokeObjectURL`, validate backup schema + atomic SQLite replace, fix `apiBibleClient.ts` Unicode lookahead for Yoruba/Igbo/Hausa, add `hls.js` for `.m3u8` feeds, fix `ew_importer.rs` slide sort & PowerPoint COM cleanup.

### Wave 4 â€” Structural Cleanup & Scalability
1. Isolate 10 Hz `telemetry` + `transcripts` into a dedicated panel so `OperatorDeck` stops re-rendering at 10â€“30 Hz.
2. Move `PassB2SemanticIndex` builds (with atomic swap + fixed synonym table) into a Web Worker.
3. Decompose `OperatorDeck.tsx` (3,762 lines) and `EasyWorshipEditorModal.tsx` (2,353 lines) into focused hooks/sub-components, and delete confirmed dead code (`ScheduleItemEditorModal.tsx`, `pipeline.rs` stubs).

