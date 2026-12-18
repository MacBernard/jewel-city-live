export type SlideKind = "song" | "scripture" | "slide" | "announcement" | "media";

export type OutputMode = "live" | "black" | "clear" | "logo";

export interface SlideStyleOverride {
  fontFamily?: string;
  fontSizePx?: number;
  textColor?: string;
  accentColor?: string;
  align?: "left" | "center" | "right";
  verticalAlign?: "top" | "center" | "bottom";
  backgroundKind?: "inherit" | "solid" | "gradient" | "image";
  /** B53: per-item slide margins as a percentage of the slide box (undefined = inherit the theme rule). */
  marginTopPct?: number;
  marginBottomPct?: number;
  marginLeftPct?: number;
  marginRightPct?: number;
  backgroundColorStart?: string;
  backgroundColorEnd?: string;
  backgroundAngleDeg?: number;
  backgroundMediaSrc?: string;
}

export interface SongSection {
  id: string;
  label: string; // e.g., "Verse 1", "Chorus", "Bridge"
  lines: string;
  /** Optional per-section EasyWorship visual override (font, size, colour, alignment, background). */
  styleOverride?: SlideStyleOverride;
  /** Roadmap P1 song audio: auto-advance to the next slide after N seconds on this section. */
  autoAdvanceSec?: number;
}

/** Roadmap P1: an audio file attached to a song. Up to two tracks form an L/R split. */
export interface SongAudioTrack {
  id: string;
  name: string;
  /** Library-relative path of the audio file (resolved like media src). */
  src: string;
}

export interface Song {
  id: string;
  title: string;
  author: string;
  copyright: string;
  ccliNumber?: string;
  tags: string[];
  themeId?: string;
  /** B53: the master Song persists its own auto-fit and per-item style override so library edits survive reopening. */
  autoFit?: boolean;
  styleOverride?: SlideStyleOverride;
  sections: SongSection[];
  /** Roadmap P1: attached audio tracks (1 = plain backing, 2 = split tracks). */
  audio?: SongAudioTrack[];
  /** Roadmap P1 split-track balance: -1 instruments only (left) to +1 vocals only (right); 0 centred. */
  audioBalance?: number;
  updatedAt: string;
}

export type MediaCategory = "image" | "video" | "audio" | "document" | "feed";

/**
 * B44: per-asset presentation layout for images and videos gone live.
 * fit: contain (letterbox), stretch (fill, may distort), cover (crop to fill).
 * zoom: 1 = natural, up to 3x. posX/posY: focal point as percent (0-100).
 */
export interface MediaLayout {
  fit: "contain" | "stretch" | "cover";
  zoom?: number;
  posX?: number;
  posY?: number;
}

export interface MediaAsset {
  id: string;
  name: string;
  folder: string;
  tags?: string[];
  kind: MediaCategory;
  /** Path relative to the active Data Library folder (e.g., "media/ew_import/images/foo.jpg"). Never an absolute C:\ path. */
  relativePath?: string;
  /** Thumbnail or video poster path relative to the active Data Library folder (e.g., "media/thumbnails/ew-media-1.jpg"). */
  thumbnailRelativePath?: string;
  /** Live stream URL for `feed` items or browser-preview fallback data URL. Empty for library-relative local files. */
  src: string;
  mimeType?: string;
  legacyWmv?: boolean;
  /** B44: how this asset fills the screen when presented live. */
  layout?: MediaLayout;
  createdAt: string;
}

export interface ThemeStyleRule {
  fontFamily: string;
  fontSizePx: number;
  /** Optional auto-fit minimum readable font size at 1080p reference height (Item 17). */
  minFontSizePx?: number;
  /** Optional auto-fit maximum font size ceiling at 1080p reference height (defaults to fontSizePx). */
  maxFontSizePx?: number;
  fontWeight: number;
  textColor: string;
  accentColor: string;
  align: "left" | "center" | "right" | "justify";
  /** B30: italic body text. */
  italic?: boolean;
  /** B30: underlined body text. */
  underline?: boolean;
  /** B28: slide content margins as a percentage of the slide box (defaults: 6.5 top/bottom, 8 sides). */
  marginTopPct?: number;
  marginBottomPct?: number;
  marginXPct?: number;
  /** B53: optional per-side margins; rendering and auto-fit fall back to marginXPct when unset. */
  marginLeftPct?: number;
  marginRightPct?: number;
  /** B28: footer control — "default" keeps each item's own footer line, "none" hides it, "custom" replaces it. */
  footerMode?: "default" | "none" | "custom";
  footerText?: string;
  /** B28: EasyWorship-style auto-resize — shrink long content to fit, grow short content to fill. Off = fixed size. */
  autoFit?: boolean;
  /** Roadmap: slide transition — "fade" (default) cross-fades each new slide in; "none" cuts instantly. */
  transition?: "none" | "fade";
  /** Roadmap: fade duration in ms when transition is "fade" (default 220). */
  transitionMs?: number;
  verticalAlign: "top" | "center" | "bottom";
  /** B28 per-element placement: title band above the body (default) or below it. */
  headingPlacement?: "top" | "bottom";
  /** B28 per-element placement: footer line below the body (default) or above it. */
  footerPlacement?: "bottom" | "top";
  textShadow: boolean;
  uppercaseTitle?: boolean;
}

export interface ThemeBackground {
  kind: "gradient" | "solid" | "image" | "video";
  colorStart: string;
  colorEnd?: string;
  angleDeg?: number;
  mediaSrc?: string;
  scrimOpacity: number; // 0 to 0.85
}

export interface ThemeConfig {
  id: string;
  name: string;
  isDefault?: boolean;
  background: ThemeBackground;
  song: ThemeStyleRule;
  scripture: ThemeStyleRule;
  slide: ThemeStyleRule;
  announcement: ThemeStyleRule;
  updatedAt: string;
}

export interface ScriptureRef {
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  translation: string;
}

export interface ScheduleItem {
  id: string;
  kind: SlideKind;
  title: string;
  subtitle?: string;
  songId?: string;
  scriptureRef?: ScriptureRef;
  /** Non-destructive per-schedule song section override (never modifies master Song library). */
  customSongSections?: SongSection[];
  /** Non-destructive wording override for a scripture placed on the schedule (never modifies master Bible). */
  customScriptureText?: string;
  /** Per-item text colour override (e.g. "#F0D78C", "#FFFFFF"). */
  textColorOverride?: string;
  /** Per-item accent/reference colour override. */
  accentColorOverride?: string;
  /** EasyWorship per-item visual override (font, size, colour, alignment, background). */
  styleOverride?: SlideStyleOverride;
  /** Item 17: Automatic font fitting & balanced wrapping (defaults to true; disabled automatically if a manual fontSizePx override is set). */
  autoFit?: boolean;
  /** B37: when this schedule item was created from (or is linked to) a Presentation Library deck, its id. */
  deckId?: string;
  /** B37: true once the operator edited this schedule copy directly; the library master no longer overwrites it. */
  deckEdited?: boolean;
  customSlides?: DeckSlide[];
  mediaId?: string;
  /** B23 WEB tab: a live web page / YouTube link projected as an embedded feed slide. */
  webUrl?: string;
  themeId?: string;
  autoLoopSeconds?: number;
}

/** B37: one slide inside a presentation deck (schedule customSlides and the Presentation Library share this shape). */
export interface DeckSlide {
  id: string;
  heading?: string;
  body: string;
  footer?: string;
  /** Full-bleed background media for the slide. */
  mediaSrc?: string;
  mediaRelativePath?: string;
  mediaKind?: MediaCategory;
  /** B37 PowerPoint-style object media: an image/video placed beside the text, not behind it. */
  objectMediaSrc?: string;
  objectMediaRelativePath?: string;
  objectMediaKind?: MediaCategory;
  objectMediaSide?: "left" | "right";
  styleOverride?: SlideStyleOverride;
}

/** B37: a presentation deck saved to the Presentation Library (the master copy; schedule items link to it via deckId). */
export interface PresentationDeck {
  id: string;
  name: string;
  slides: DeckSlide[];
  /** Per-deck theme override (B39): what this presentation carries; undefined = follows the Themes tab default for slides. */
  themeId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ThemeAssignments {
  song: string;
  scripture: string;
  slide: string;
  announcement: string;
}

export type DragItemPayload =
  | { source: "library"; kind: "song"; songId: string }
  | { source: "library"; kind: "scripture"; scriptureRef: ScriptureRef }
  | { source: "library"; kind: "media"; mediaId: string }
  | { source: "schedule"; index: number };

export type ServiceType =
  | "Sunday 8:30 AM"
  | "Monday School of the Spirit"
  | "Wednesday Revelation Hour"
  | "Friday Prayer Meeting"
  | "Special Service";

export interface Schedule {
  id: string;
  name: string;
  serviceType: ServiceType;
  isTemplate: boolean;
  items: ScheduleItem[];
  activeItemIndex: number;
  activeSlideIndex: number;
  /** Persistent AI-detected scripture history for this service (newest first, stacked by ref). */
  detectedVerses?: DetectedVerseHistoryItem[];
  updatedAt: string;
}

export interface RenderedSlide {
  id: string;
  kind: SlideKind;
  label: string; // e.g., "Chorus" or "John 3:16 (KJV)"
  heading?: string;
  body: string;
  footer?: string;
  mediaSrc?: string;
  mediaKind?: MediaCategory;
  mediaPosterSrc?: string;
  theme: ThemeConfig;
  scriptureRef?: ScriptureRef;
  /** Roadmap P1: backing audio for song slides (split-track aware). */
  songAudio?: { srcs: string[]; balance: number };
  /** Roadmap P1: auto-advance to the next live slide after N seconds (song sections). */
  autoAdvanceSec?: number;
  textColorOverride?: string;
  accentColorOverride?: string;
  /** Item 17: Precomputed auto-fit font size (1080p reference px) cached at preview time. */
  fittedFontSizePx?: number;
  /** Item 17: Precomputed balanced wrapped body text (with attached verse numbers, no single-word orphan last lines). */
  arrangedBody?: string;
  /** Item 17: Whether auto-fit was applied to this slide. */
  autoFitApplied?: boolean;
  /** Item 17: True for presentation deck slides (letterboxed cleanly on theme background, no cropping). */
  isPresentationSlide?: boolean;
  /** B37 PowerPoint-style object media rendered beside the slide text. */
  objectMediaSrc?: string;
  objectMediaKind?: MediaCategory;
  objectMediaSide?: "left" | "right";
  /** B44: presentation layout for image/video slides (fit, zoom, position). */
  mediaLayout?: MediaLayout;
}

export interface TranscriptHistorySegment {
  id: string;
  text: string;
  timestampMs: number;
  offsetMs: number;
  engine: string;
}

export interface TranscriptSessionRecord {
  id: string;
  date: string; // yyyy-mm-dd
  startedAt: string;
  endedAt: string;
  durationSec: number;
  wordCount: number;
  engine: string;
  summaryLine: string;
  segments: TranscriptHistorySegment[];
}

export interface DailyTranscriptFile {
  date: string;
  updatedAt: string;
  sessions: TranscriptSessionRecord[];
}

export interface TranscriptDaySummary {
  date: string;
  sessionCount: number;
  totalWords: number;
  totalDurationSec: number;
  updatedAt: string;
  filePath: string;
}

export interface AlertBanner {
  id: string;
  message: string;
  severity: "info" | "urgent";
  createdAt: string;
  expiresAt?: string;
}

export interface StageNote {
  id: string;
  message: string;
  createdAt: string;
}

export interface StageTimer {
  label: string;
  targetEpochMs: number;
  running: boolean;
}

/** Where the stage countdown timer projects on the main output (EasyWorship-style pre-service countdown). */
export type CountdownDisplay = "hidden" | "full" | "corner";

export interface VerseDetectionEvent {
  id: string;
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  referenceLabel: string;
  pass: "pass_a_offline" | "pass_b2_semantic" | "pass_b_gemini";
  confidence: number;
  transcriptSnippet: string;
  matchedTranslation?: string;
  /** True when the preacher cited a Book + Chapter without a verse (e.g. "Genesis 8") — auto-queues verse 1 without hijacking Live. */
  chapterOnly?: boolean;
  detectedAt: string;
}

export type DetectedVerseStatus = "live" | "dismissed" | "pending";

export interface DetectedVerseHistoryItem {
  id: string;
  /** Canonical deduplication key: `${book}:${chapter}:${verseStart}-${verseEnd}` */
  refKey: string;
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  referenceLabel: string;
  translation: string;
  pass: VerseDetectionEvent["pass"];
  confidence: number;
  transcriptSnippet: string;
  status: DetectedVerseStatus;
  count: number;
  lastEventId?: string;
  firstDetectedAt: string;
  lastDetectedAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  transcriptSnippet: string;
  reference: string;
  pass: string;
  confidence: number;
  action: "accepted" | "dismissed" | "auto_projected" | "overridden";
  latencyMs: number;
}

/** Lower thirds & text overlays (PRD §presentation-core): name/title or topic straps projectable over any live content, independent of the slide flow. */
export interface TextOverlay {
  id: string;
  name: string;
  title?: string;
  topic?: string;
}

export interface LivePresentationState {
  outputMode: OutputMode;
  liveItemTitle: string;
  liveSlide: RenderedSlide | null;
  nextSlide: RenderedSlide | null;
  slideIndex: number;
  totalSlides: number;
  congregationAlert: AlertBanner | null;
  stageNote: StageNote | null;
  timer: StageTimer | null;
  /** Countdown projection mode for the stage timer on the main output. */
  countdownDisplay: CountdownDisplay;
  /** Currently projected lower third / text overlay strap (null = hidden). */
  textOverlay: TextOverlay | null;
  updatedAt: string;
}

export type RemoteCommandKind =
  | "next"
  | "prev"
  | "black"
  | "clear"
  | "logo"
  | "live"
  | "cycle_translation"
  | "jump_scripture";

export interface RemoteCommandPayload {
  command: RemoteCommandKind;
  pin?: string;
  scriptureQuery?: string;
}

export interface RemoteServerInfo {
  lan_ip: string;
  http_port: number;
  ws_port: number;
  remote_url: string;
  stage_url: string;
  obs_url: string;
}

export interface MediaTransportState {
  playing: boolean;
  currentTimeSec: number;
  durationSec: number;
  loop: boolean;
  muted: boolean;
}

export type MediaTransportCommand =
  | { action: "play" }
  | { action: "pause" }
  | { action: "toggle" }
  | { action: "seek"; timeSec: number }
  | { action: "setLoop"; loop: boolean }
  | { action: "restart" };

export type BusEvent =
  | { type: "STATE_SYNC"; payload: LivePresentationState }
  | { type: "REQUEST_SYNC" }
  | { type: "REMOTE_COMMAND"; payload: RemoteCommandPayload }
  | { type: "MEDIA_CONTROL"; payload: MediaTransportCommand }
  | { type: "MEDIA_STATE"; payload: MediaTransportState };

export type TranslationGroup = "confirmed_english" | "confirmed_nigerian" | "recommended";

export type TranslationSource = "bundled_offline" | "licensed_api" | "local_pack";

export type TranslationAvailabilityStatus =
  | "bundled"
  | "downloaded"
  | "ready_to_download"
  | "needs_api_key"
  | "unavailable";

export interface BibleTranslationMeta {
  code: string;
  name: string;
  language: string;
  languageLabel: string;
  group: TranslationGroup;
  source: TranslationSource;
  copyright: string;
  rightsNote: string;
  bundlePath?: string;
  bundled: boolean;
  installed: boolean;
  /** Real availability status for UI badges and Pass B translation-aware matching. */
  availabilityStatus?: TranslationAvailabilityStatus;
  /** Matched API.Bible catalog ID once queried against /v1/bibles. */
  apiBibleId?: string;
  /** Build-time verified expectation of whether API.Bible hosts this version. */
  apiBibleExpected?: boolean;
  /** Follow-up guidance shown when a translation is unavailable on the current catalog/key. */
  followUpNote?: string;
}

export interface RawBibleBook {
  abbrev: string;
  name: string;
  chapters: string[][];
}

export interface BibleSearchHit {
  book: string;
  chapter: number;
  verse: number;
  text: string;
  translation: string;
}

export interface DisplayInfo {
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale_factor: number;
  is_primary: boolean;
}

export interface LyricFollowSuggestion {
  targetSlideIndex: number;
  targetSlideLabel: string;
  confidence: number;
  matchedSnippet: string;
  detectedAt: string;
}

export type VoiceCommandAction =
  | { type: "next" }
  | { type: "prev" }
  | { type: "clear" }
  | { type: "black" }
  | { type: "logo" }
  | { type: "live" }
  | { type: "switch_translation"; code?: string };

export interface SermonArchive {
  id: string;
  serviceDate: string;
  serviceType: ServiceType;
  title: string;
  preacher: string;
  series: string;
  transcriptText: string;
  projectedRefs: string[];
  /** Complete AI-detected verse history captured during the service. */
  detectedVerses?: DetectedVerseHistoryItem[];
  generatedNotesMd?: string;
  generatedQuizMd?: string;
  generatedDevotionalMd?: string;
  devotionalDays?: 3 | 5 | 7;
  updatedAt: string;
}
