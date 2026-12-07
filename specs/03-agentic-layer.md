# Spec 03 — Module 3: The Agentic Layer

> Every feature in Module 3 reuses Module 1's transcript stream and Module 2's render/event-bus engine. Nothing here is built in isolation.

---

## 1. Lyric Following (Phase 3)
- Subscribes to the live `TranscriptEvent` stream whenever the active live item is a **Song**.
- Tokenizes stored song slides and computes rolling fuzzy n-gram / Levenshtein similarity against the most recent 6–10 seconds of sung transcript.
- When confidence exceeds threshold for the next slide (or a repeated chorus):
  - **Default (`confirm`):** Highlights the predicted next slide and shows a subtle one-key confirm nudge (`Space` / `Enter`).
  - **Optional (`auto`):** Advances automatically after debounce cooldown to prevent jitter.

## 2. Sermon Outline → Presentation Slides (Phase 3)
- Operator or pastor pastes raw sermon notes / outline (or dictates via microphone).
- Gemini API generates structured slides: Title slide, Sermon Points, Scripture callouts (auto-resolved against local Bible store), and Takeaway/Prayer points.
- Operator reviews/edits slides in a preview drawer, then clicks **Add All to Schedule** with the active Jewel City theme applied.

## 3. Sermon Archive, Notes, Quizzes & Devotionals (Phase 3)
- Each recorded service saves its full timestamped transcript + projected scriptures + metadata (`date`, `service_type`, `preacher`, `series`, `title`) into SQLite.
- Post-service Gemini workflows generate:
  - Clean **Sermon Summary & Study Notes** (Markdown / PDF export)
  - **Interactive Comprehension Quiz** (for youth / cell groups)
  - **3-Day, 5-Day, or 7-Day Devotionals** tailored to Jewel City Church's devotional format.

## 4. Toggleable Voice Commands (Phase 3)
- Runs as a lightweight listener on Module 1's `TranscriptEvent` stream (OFF by default; toggleable in Operator Deck).
- Wake phrase or constrained command vocabulary (e.g., `"next slide"`, `"previous slide"`, `"next verse"`, `"clear screen"`, `"switch to KJV"`), with safety debounce so casual sermon speech never triggers unintended screen clears.

## 5. Urgent Alert Broadcast & Stage Messaging (Core in Phase 1, Expanded in Phase 3)
- One command pushes an alert across every connected subscriber on the local WebSocket event bus (Main Output, Stage Display, future OBS lower-third, future LAN Stage PC).
- Supports **Congregation Alert** (shown on Main + Stage) and **Stage-Only Note** (shown exclusively on the preacher's Stage Display, e.g., *"5 mins remaining"*).
