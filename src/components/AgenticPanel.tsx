import React, { useState } from "react";
import {
  Archive,
  BookMarked,
  Copy,
  Download,
  ExternalLink,
  FileText,
  ListChecks,
  Mic,
  Music,
  PlusCircle,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  DetectedVerseHistoryItem,
  ScheduleItem,
  SermonArchive,
  ServiceType,
} from "../types/domain";
import { mergeDetectedVersesIntoArchiveRefs } from "../lib/detectedVersesHistory";
import {
  GeneratedSermonSlide,
  generateSermonSlides,
  sermonSlidesToScheduleItems,
} from "../lib/agentic/sermonToSlides";
import { generateSermonArtifact, SermonArtifactKind } from "../lib/agentic/sermonArchive";
import { generateContentSlides } from "../lib/agentic/contentSlides";
import { tauriOpenDisplay } from "../lib/tauriBridge";

export type LyricFollowMode = "off" | "confirm" | "auto";

interface AgenticPanelProps {
  geminiApiKey: string;
  translation: string;
  activeServiceType: ServiceType;
  lyricFollowMode: LyricFollowMode;
  onLyricFollowModeChange: (m: LyricFollowMode) => void;
  voiceCommandsEnabled: boolean;
  onVoiceCommandsEnabledChange: (v: boolean) => void;
  voiceRequireWake: boolean;
  onVoiceRequireWakeChange: (v: boolean) => void;
  voiceCommandLog: { id: string; time: string; label: string; phrase: string }[];
  sessionTranscriptText: string;
  sessionProjectedRefs: string[];
  sessionDetectedVerses: DetectedVerseHistoryItem[];
  sermonArchives: SermonArchive[];
  onSaveArchive: (archive: SermonArchive) => void;
  onDeleteArchive: (id: string) => void;
  onAddItemsToSchedule: (items: ScheduleItem[]) => void;
}

type AgenticSubTab = "assist" | "slides" | "content" | "archive";

export const AgenticPanel: React.FC<AgenticPanelProps> = ({
  geminiApiKey,
  translation,
  activeServiceType,
  lyricFollowMode,
  onLyricFollowModeChange,
  voiceCommandsEnabled,
  onVoiceCommandsEnabledChange,
  voiceRequireWake,
  onVoiceRequireWakeChange,
  voiceCommandLog,
  sessionTranscriptText,
  sessionProjectedRefs,
  sessionDetectedVerses,
  sermonArchives,
  onSaveArchive,
  onDeleteArchive,
  onAddItemsToSchedule,
}) => {
  const [subTab, setSubTab] = useState<AgenticSubTab>("assist");
  const [copiedObs, setCopiedObs] = useState(false);

  // Sermon -> Slides state
  const [sermonTitle, setSermonTitle] = useState("");
  const [sermonPreacher, setSermonPreacher] = useState("");
  const [outlineInput, setOutlineInput] = useState(
    "Walking in Covenant Grace\n\nRomans 8:28-30\n\n1. God works all things together for our good even in Gombe's hardest seasons.\n\n2. His calling is anchored in His Word, not our circumstances.\n\nPhilippians 4:13\n\nPrayer Point: Lord, align my steps with Your eternal purpose this week."
  );
  const [generatedSlides, setGeneratedSlides] = useState<GeneratedSermonSlide[]>([]);
  const [slidesBusy, setSlidesBusy] = useState(false);
  const [slidesStatus, setSlidesStatus] = useState<string | null>(null);

  // Quick Content Slides state (AI content slides: announcements, welcome, programs)
  const [contentTopic, setContentTopic] = useState("");
  const [contentCount, setContentCount] = useState(3);
  const [contentBusy, setContentBusy] = useState(false);
  const [contentStatus, setContentStatus] = useState<string | null>(null);
  const [contentSlides, setContentSlides] = useState<GeneratedSermonSlide[]>([]);

  // Sermon Archive & Devotionals state
  const [selectedArchiveId, setSelectedArchiveId] = useState<string>(sermonArchives[0]?.id ?? "");
  const [archiveTitle, setArchiveTitle] = useState("");
  const [archivePreacher, setArchivePreacher] = useState("");
  const [archiveSeries, setArchiveSeries] = useState("");
  const [devotionalDays, setDevotionalDays] = useState<3 | 5 | 7>(5);
  const [activeArtifactView, setActiveArtifactView] = useState<
    "transcript" | SermonArtifactKind
  >("transcript");
  const [artifactBusy, setArtifactBusy] = useState(false);
  const [artifactStatus, setArtifactStatus] = useState<string | null>(null);
  const latestArchivesRef = React.useRef(sermonArchives);
  latestArchivesRef.current = sermonArchives;

  const selectedArchive =
    sermonArchives.find((a) => a.id === selectedArchiveId) ?? sermonArchives[0] ?? null;

  const obsUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}?view=obs`
      : "http://localhost:1420/?view=obs";

  const handleGenerateSlides = async () => {
    if (!outlineInput.trim()) return;
    setSlidesBusy(true);
    setSlidesStatus("Generating themed presentation slides...");
    try {
      const res = await generateSermonSlides({
        outlineText: outlineInput,
        sermonTitle,
        preacher: sermonPreacher,
        translation,
        geminiApiKey,
      });
      setGeneratedSlides(res.slides);
      setSlidesStatus(
        `Generated ${res.slides.length} slides via ${
          res.engine === "gemini" ? "Gemini AI" : "Offline Outline Parser"
        }. Review and add to schedule.`
      );
    } finally {
      setSlidesBusy(false);
    }
  };

  const handlePushGeneratedSlides = () => {
    if (generatedSlides.length === 0) return;
    const items = sermonSlidesToScheduleItems(generatedSlides, sermonTitle || "Sermon Slides");
    onAddItemsToSchedule(items);
    setSlidesStatus(`Added ${items.length} schedule item(s) to the active service.`);
  };

  const handleGenerateContent = async () => {
    if (!contentTopic.trim()) return;
    setContentBusy(true);
    setContentStatus("Writing content slides...");
    try {
      const res = await generateContentSlides({
        topic: contentTopic,
        slideCount: contentCount,
        geminiApiKey,
      });
      setContentSlides(res.slides);
      setContentStatus(
        `Generated ${res.slides.length} slides via ${res.engine === "gemini" ? "Gemini AI" : "offline brief split"}. Review and add to schedule.`
      );
    } finally {
      setContentBusy(false);
    }
  };

  const handlePushContentSlides = () => {
    if (contentSlides.length === 0) return;
    const items = sermonSlidesToScheduleItems(contentSlides, contentTopic.trim() || "Content Slides");
    onAddItemsToSchedule(items);
    setContentStatus(`Added ${items.length} schedule item(s) to the active service.`);
  };

  const handleSaveCurrentService = () => {
    const mergedRefs = mergeDetectedVersesIntoArchiveRefs(
      sessionProjectedRefs,
      sessionDetectedVerses
    );
    const newArchive: SermonArchive = {
      id: `arch-${crypto.randomUUID()}`,
      serviceDate: new Date().toISOString().slice(0, 10),
      serviceType: activeServiceType,
      title: archiveTitle.trim() || `${activeServiceType} Message`,
      preacher: archivePreacher.trim() || "Pastor",
      series: archiveSeries.trim() || "Jewel City Word",
      transcriptText: sessionTranscriptText.trim(),
      projectedRefs: mergedRefs,
      detectedVerses: [...sessionDetectedVerses],
      updatedAt: new Date().toISOString(),
    };
    onSaveArchive(newArchive);
    setSelectedArchiveId(newArchive.id);
    setArchiveTitle("");
    setArtifactStatus(
      `Service saved to local Sermon Archive (${mergedRefs.length} scripture refs, ${sessionDetectedVerses.length} AI-detected).`
    );
  };

  const handleGenerateArtifact = async (kind: SermonArtifactKind) => {
    if (!selectedArchive) return;
    const targetId = selectedArchive.id;
    const snapshot = selectedArchive;
    setActiveArtifactView(kind);
    setArtifactBusy(true);
    setArtifactStatus(`Generating ${kind}...`);
    try {
      const res = await generateSermonArtifact({
        archive: snapshot,
        kind,
        devotionalDays,
        geminiApiKey,
      });
      // Prevent stale-closure resurrection if the operator deleted or edited this archive mid-flight
      const latest = latestArchivesRef.current.find((a) => a.id === targetId);
      if (!latest) return;
      const updated: SermonArchive = {
        ...latest,
        generatedNotesMd: kind === "notes" ? res.markdown : latest.generatedNotesMd,
        generatedQuizMd: kind === "quiz" ? res.markdown : latest.generatedQuizMd,
        generatedDevotionalMd:
          kind === "devotional" ? res.markdown : latest.generatedDevotionalMd,
        devotionalDays: kind === "devotional" ? devotionalDays : latest.devotionalDays,
        updatedAt: new Date().toISOString(),
      };
      onSaveArchive(updated);
      setArtifactStatus(
        `Generated ${kind} (${res.engine === "gemini" ? "Gemini AI" : "Offline Template"}).`
      );
    } finally {
      setArtifactBusy(false);
    }
  };

  const currentMarkdown =
    activeArtifactView === "transcript"
      ? undefined
      : activeArtifactView === "notes"
      ? selectedArchive?.generatedNotesMd
      : activeArtifactView === "quiz"
      ? selectedArchive?.generatedQuizMd
      : selectedArchive?.generatedDevotionalMd;

  const downloadMarkdown = (filename: string, content: string) => {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-hidden">
      {/* Sub-tab bar — wrap-safe at 1366x768 and half-screen */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => setSubTab("assist")}
            className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
              subTab === "assist"
                ? "bg-blue-950/50 text-blue-300 border border-blue-500/50"
                : "bg-neutral-900 text-neutral-400 hover:text-white"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Live Assist &amp; OBS
          </button>
          <button
            type="button"
            onClick={() => setSubTab("slides")}
            className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
              subTab === "slides"
                ? "bg-blue-950/50 text-blue-300 border border-blue-500/50"
                : "bg-neutral-900 text-neutral-400 hover:text-white"
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            Sermon → Slides
          </button>
          <button
            type="button"
            onClick={() => setSubTab("content")}
            className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
              subTab === "content"
                ? "bg-blue-950/50 text-blue-300 border border-blue-500/50"
                : "bg-neutral-900 text-neutral-400 hover:text-white"
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            Quick Content
          </button>
          <button
            type="button"
            onClick={() => setSubTab("archive")}
            className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
              subTab === "archive"
                ? "bg-blue-950/50 text-blue-300 border border-blue-500/50"
                : "bg-neutral-900 text-neutral-400 hover:text-white"
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            Archive &amp; Devotionals ({sermonArchives.length})
          </button>
        </div>
        <span className="hidden xl:inline text-[10px] text-neutral-500">
          {geminiApiKey.trim()
            ? "Gemini AI Active • Offline Fallback Ready"
            : "Offline Mode (Add Gemini Key in Settings for full AI generation)"}
        </span>
      </div>

      {/* === SUBTAB 1: LIVE ASSIST (LYRIC FOLLOWING + VOICE COMMANDS + OBS ALPHA) === */}
      {subTab === "assist" && (
        <div className="flex-1 overflow-y-auto pr-0.5 min-h-0">
          <div className="grid grid-cols-1 xl:grid-cols-12 auto-rows-max gap-2.5">
            {/* Lyric Following */}
            <div className="xl:col-span-4 min-w-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-blue-300">
                <Music className="h-3.5 w-3.5" />
                Lyric Following
              </span>
              <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] uppercase text-neutral-300">
                {lyricFollowMode}
              </span>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              Matches live sung transcript against the active song's slides and suggests or turns the next slide cleanly.
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(["off", "confirm", "auto"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onLyricFollowModeChange(m)}
                  className={`rounded py-1.5 text-[11px] font-semibold capitalize ${
                    lyricFollowMode === m
                      ? "bg-blue-600 text-white"
                      : "bg-neutral-950 text-neutral-400 border border-neutral-800 hover:text-white"
                  }`}
                >
                  {m === "confirm" ? "Confirm" : m}
                </button>
              ))}
            </div>
          </div>

            {/* Toggleable Voice Commands */}
            <div className="xl:col-span-4 min-w-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-blue-300">
                <Mic className="h-3.5 w-3.5" />
                Voice Commands
              </span>
              <button
                type="button"
                onClick={() => onVoiceCommandsEnabledChange(!voiceCommandsEnabled)}
                className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                  voiceCommandsEnabled
                    ? "bg-emerald-600 text-white"
                    : "bg-neutral-800 text-neutral-400"
                }`}
              >
                {voiceCommandsEnabled ? "ENABLED" : "OFF"}
              </button>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={voiceRequireWake}
                onChange={(e) => onVoiceRequireWakeChange(e.target.checked)}
                className="accent-blue-500"
              />
              <span>Require wake word ("Jewel City / Media / Booth ...")</span>
            </label>
            <div className="text-[10px] text-neutral-500">
              Commands: "next slide", "previous verse", "clear screen", "show logo", "switch to Hausa / KJV / BBE".
            </div>
            {voiceCommandLog.length > 0 && (
              <div className="max-h-14 overflow-y-auto rounded bg-neutral-950 p-1.5 text-[10px] space-y-0.5">
                {voiceCommandLog.slice(0, 4).map((c) => (
                  <div key={c.id} className="truncate text-emerald-300">
                    [{c.time}] {c.label}
                  </div>
                ))}
              </div>
            )}
          </div>

            {/* OBS Alpha Lower Thirds Fast-Follow */}
            <div className="xl:col-span-4 min-w-0 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-xs font-semibold text-blue-300">
                  OBS Alpha Lower Thirds
                </span>
                <span className="shrink-0 rounded bg-emerald-950 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300 border border-emerald-800/60">
                  ALPHA READY
                </span>
              </div>
              <p className="text-[11px] text-neutral-400">
                Add this URL as a 1920×1080 Browser Source in OBS Studio for transparent maroon &amp; gold lower thirds synced live.
              </p>
              <div className="flex flex-wrap items-center gap-1 min-w-0">
                <input
                  readOnly
                  value={obsUrl}
                  className="min-w-[110px] flex-1 truncate rounded border border-neutral-800 bg-neutral-950 px-2 py-1 font-mono text-[10px] text-neutral-300"
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(obsUrl);
                    setCopiedObs(true);
                    window.setTimeout(() => setCopiedObs(false), 1500);
                  }}
                  className="shrink-0 rounded bg-neutral-800 p-1.5 text-neutral-200 hover:bg-neutral-700"
                  title="Copy OBS Browser Source URL"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void tauriOpenDisplay("obs", 0, false)}
                  className="flex shrink-0 items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-blue-500"
                >
                  <ExternalLink className="h-3 w-3" />
                  Open
                </button>
              </div>
              {copiedObs && <div className="text-[10px] text-emerald-300">OBS URL copied!</div>}
            </div>
          </div>
        </div>
      )}

      {/* === SUBTAB 2: SERMON OUTLINE -> PRESENTATION SLIDES === */}
      {subTab === "slides" && (
        <div className="grid flex-1 grid-cols-12 gap-2.5 overflow-hidden">
          <div className="col-span-12 md:col-span-6 flex flex-col gap-1.5 overflow-hidden">
            <div className="grid grid-cols-2 gap-1.5">
              <input
                value={sermonTitle}
                onChange={(e) => setSermonTitle(e.target.value)}
                placeholder="Sermon Title (e.g. Walking in Grace)"
                className="rounded border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-xs text-white"
              />
              <input
                value={sermonPreacher}
                onChange={(e) => setSermonPreacher(e.target.value)}
                placeholder="Preacher Name"
                className="rounded border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-xs text-white"
              />
            </div>
            <textarea
              value={outlineInput}
              onChange={(e) => setOutlineInput(e.target.value)}
              placeholder="Paste sermon outline, points, and scripture references..."
              className="flex-1 rounded border border-neutral-800 bg-neutral-900 p-2 text-xs text-neutral-200 focus:border-blue-500 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] text-neutral-400">
                {slidesStatus || "Auto-resolves Bible references into themed scripture slides."}
              </span>
              <button
                type="button"
                disabled={slidesBusy}
                onClick={() => void handleGenerateSlides()}
                className="flex shrink-0 items-center gap-1 rounded bg-blue-600 px-3 py-1 text-xs font-bold text-white disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {slidesBusy ? "Generating..." : "Generate Slides"}
              </button>
            </div>
          </div>

          <div className="col-span-12 md:col-span-6 flex flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-200">
                Slide Preview ({generatedSlides.length})
              </span>
              {generatedSlides.length > 0 && (
                <button
                  type="button"
                  onClick={handlePushGeneratedSlides}
                  className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Add All to Schedule
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {generatedSlides.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                  Paste sermon notes on the left and click "Generate Slides".
                </div>
              ) : (
                generatedSlides.map((s, idx) => (
                  <div
                    key={s.id}
                    className="flex items-start justify-between gap-2 rounded border border-neutral-800 bg-neutral-950/80 p-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-blue-950/50 px-1.5 py-0.2 text-[9px] font-bold uppercase text-blue-300">
                          {idx + 1}. {s.kind}
                        </span>
                        <span className="truncate font-semibold text-neutral-100">{s.heading}</span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] text-neutral-400">
                        {s.body}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setGeneratedSlides((prev) => prev.filter((x) => x.id !== s.id))
                      }
                      className="text-neutral-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* === SUBTAB 2b: QUICK CONTENT SLIDES (AI ANNOUNCEMENTS / PROGRAMS) === */}
      {subTab === "content" && (
        <div className="grid flex-1 grid-cols-12 gap-2.5 overflow-hidden">
          <div className="col-span-12 md:col-span-6 flex flex-col gap-1.5 overflow-hidden">
            <textarea
              value={contentTopic}
              onChange={(e) => setContentTopic(e.target.value)}
              placeholder={'What should the slides announce? e.g. "Sunday Thanksgivings: Harvest band, building project update, first-time visitors welcome"'}
              className="flex-1 rounded border border-neutral-800 bg-neutral-900 p-2 text-xs text-neutral-200 focus:border-blue-500 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={contentCount}
                onChange={(e) => setContentCount(Number(e.target.value))}
                aria-label="Number of slides"
                className="shrink-0 rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-200"
              >
                {[2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n} slides
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={contentBusy}
                onClick={() => void handleGenerateContent()}
                className="flex shrink-0 items-center gap-1 rounded bg-blue-600 px-3 py-1 text-xs font-bold text-white disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {contentBusy ? "Writing..." : "Generate Content Slides"}
              </button>
            </div>
            {contentStatus && (
              <div className="text-[10px] text-neutral-400">{contentStatus}</div>
            )}
          </div>

          <div className="col-span-12 md:col-span-6 flex flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-200">
                Content Preview ({contentSlides.length})
              </span>
              {contentSlides.length > 0 && (
                <button
                  type="button"
                  onClick={handlePushContentSlides}
                  className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Add All to Schedule
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {contentSlides.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                  Write a short brief on the left and click "Generate Content Slides".
                </div>
              ) : (
                contentSlides.map((sl, idx) => (
                  <div
                    key={sl.id}
                    className="rounded border border-neutral-800 bg-neutral-950/80 p-2 text-xs"
                  >
                    <span className="rounded bg-blue-950/50 px-1.5 py-0.2 text-[9px] font-bold uppercase text-blue-300">
                      {idx + 1}
                    </span>
                    <span className="ml-1.5 font-semibold text-neutral-100">{sl.heading}</span>
                    <div className="mt-0.5 line-clamp-2 text-[11px] text-neutral-400">{sl.body}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* === SUBTAB 3: SERMON ARCHIVE, STUDY NOTES, QUIZZES & 3/5/7-DAY DEVOTIONALS === */}
      {subTab === "archive" && (
        <div className="grid flex-1 grid-cols-12 gap-2.5 overflow-hidden">
          {/* Left: Save Current Service + Archive List */}
          <div className="col-span-12 md:col-span-5 flex flex-col gap-1.5 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/50 p-2">
            <div className="grid grid-cols-2 gap-1">
              <input
                value={archiveTitle}
                onChange={(e) => setArchiveTitle(e.target.value)}
                placeholder="Message Title"
                className="rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-[11px] text-white"
              />
              <input
                value={archivePreacher}
                onChange={(e) => setArchivePreacher(e.target.value)}
                placeholder="Preacher"
                className="rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-[11px] text-white"
              />
            </div>
            <div className="flex gap-1">
              <input
                value={archiveSeries}
                onChange={(e) => setArchiveSeries(e.target.value)}
                placeholder="Series (optional)"
                className="flex-1 rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-[11px] text-white"
              />
              <button
                type="button"
                onClick={handleSaveCurrentService}
                className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                Save Service
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 pr-1">
              {sermonArchives.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-neutral-500">
                  No archived sermons yet. Click "Save Service" to archive the current transcript &amp; scriptures.
                </div>
              ) : (
                sermonArchives.map((arch) => (
                  <div
                    key={arch.id}
                    onClick={() => setSelectedArchiveId(arch.id)}
                    className={`flex cursor-pointer items-center justify-between rounded border px-2 py-1.5 text-xs ${
                      selectedArchive?.id === arch.id
                        ? "border-blue-500 bg-blue-950/30"
                        : "border-neutral-800 bg-neutral-950/70 hover:border-neutral-700"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-neutral-100">{arch.title}</div>
                      <div className="truncate text-[10px] text-neutral-400">
                        {arch.serviceDate} • {arch.preacher} • {arch.projectedRefs.length} refs
                        {arch.detectedVerses && arch.detectedVerses.length > 0
                          ? ` (${arch.detectedVerses.length} AI)`
                          : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteArchive(arch.id);
                      }}
                      className="text-neutral-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Post-Service Notes, Quiz & 3/5/7-Day Devotional Studio */}
          <div className="col-span-12 md:col-span-7 flex flex-col gap-1.5 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/50 p-2">
            {selectedArchive ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setActiveArtifactView("transcript")}
                      className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
                        activeArtifactView === "transcript"
                          ? "bg-blue-600/30 text-blue-200 border border-blue-500/40"
                          : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                      }`}
                    >
                      Transcript
                    </button>
                    <button
                      type="button"
                      disabled={artifactBusy}
                      onClick={() => void handleGenerateArtifact("notes")}
                      className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
                    >
                      <FileText className="h-3 w-3 text-blue-400" />
                      Notes
                    </button>
                    <button
                      type="button"
                      disabled={artifactBusy}
                      onClick={() => void handleGenerateArtifact("quiz")}
                      className="flex items-center gap-1 rounded bg-neutral-800 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
                    >
                      <ListChecks className="h-3 w-3 text-blue-400" />
                      Quiz
                    </button>
                    <select
                      value={devotionalDays}
                      onChange={(e) => setDevotionalDays(Number(e.target.value) as 3 | 5 | 7)}
                      className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
                    >
                      <option value={3}>3-Day</option>
                      <option value={5}>5-Day</option>
                      <option value={7}>7-Day</option>
                    </select>
                    <button
                      type="button"
                      disabled={artifactBusy}
                      onClick={() => void handleGenerateArtifact("devotional")}
                      className="flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      <BookMarked className="h-3 w-3" />
                      Devotional
                    </button>
                  </div>

                  {currentMarkdown && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadMarkdown(
                          `${selectedArchive.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${activeArtifactView}.md`,
                          currentMarkdown
                        )
                      }
                      className="flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white"
                    >
                      <Download className="h-3 w-3" />
                      Export .md
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-400">
                  <span>
                    Transcript: {selectedArchive.transcriptText.length.toLocaleString()} chars •
                    Projected Scriptures: {selectedArchive.projectedRefs.join(", ") || "None"}
                  </span>
                  {artifactStatus && <span className="text-blue-300">{artifactStatus}</span>}
                </div>

                {activeArtifactView === "transcript" || !currentMarkdown ? (
                  <textarea
                    value={selectedArchive.transcriptText}
                    placeholder="Paste or record sermon transcript here, then click Notes, Quiz, or Devotional above..."
                    onChange={(e) => {
                      onSaveArchive({
                        ...selectedArchive,
                        transcriptText: e.target.value,
                        updatedAt: new Date().toISOString(),
                      });
                    }}
                    className="flex-1 rounded border border-neutral-800 bg-neutral-950 p-2 font-mono text-[11px] text-neutral-200 leading-relaxed"
                  />
                ) : (
                  <textarea
                    value={currentMarkdown}
                    readOnly
                    className="flex-1 rounded border border-neutral-800 bg-neutral-950 p-2 font-mono text-[11px] text-neutral-200 leading-relaxed"
                  />
                )}
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-neutral-500">
                Save or select an archived sermon to generate Study Notes, Quizzes, and 3/5/7-Day Devotionals.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
