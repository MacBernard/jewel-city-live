import React from "react";
import {
  Clock,
  GripVertical,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  DetectedVerseHistoryItem,
  DragItemPayload,
  ScriptureRef,
} from "../types/domain";
import { formatDetectionTime } from "../lib/detectedVersesHistory";
import { bibleStore } from "../lib/bibleStore";
import { clearActiveDragPayload, setActiveDragPayload } from "../lib/dragSession";

interface DetectedVersesPanelProps {
  items: DetectedVerseHistoryItem[];
  previewRefKey?: string | null;
  onPreviewVerse: (ref: ScriptureRef) => void;
  onGoLiveVerse: (ref: ScriptureRef, refKey: string) => void;
  onAddVerseToSchedule: (ref: ScriptureRef) => void;
  onClearHistory: () => void;
}

export const DetectedVersesPanel: React.FC<DetectedVersesPanelProps> = ({
  items,
  previewRefKey,
  onPreviewVerse,
  onGoLiveVerse,
  onAddVerseToSchedule,
  onClearHistory,
}) => {
  const startVerseDrag = (e: React.DragEvent, item: DetectedVerseHistoryItem) => {
    const payload: DragItemPayload = {
      source: "library",
      kind: "scripture",
      scriptureRef: {
        book: item.book,
        chapter: item.chapter,
        verseStart: item.verseStart,
        verseEnd: item.verseEnd,
        translation: item.translation,
      },
    };
    setActiveDragPayload(payload);
    const serialized = JSON.stringify(payload);
    e.dataTransfer.setData("application/x-jcl-drag", serialized);
    e.dataTransfer.setData("text/plain", serialized);
    // Use copyMove so every schedule/preview drop target accepts the verse on the first pixel (B21)
    e.dataTransfer.effectAllowed = "copyMove";
  };

  const endVerseDrag = () => {
    clearActiveDragPayload();
  };

  const passTag = (pass: DetectedVerseHistoryItem["pass"]) => {
    if (pass === "pass_b2_semantic") return "B2";
    if (pass === "pass_b_gemini") return "B";
    return "A";
  };

  return (
    <div className="flex h-full flex-col bg-neutral-950 overflow-hidden min-h-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-1.5 border-b border-neutral-800 px-3 py-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-400" />
          <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-blue-300">
            Detected Verses
          </span>
          <span className="rounded bg-neutral-800 px-1.5 py-0.2 text-[10px] font-mono text-neutral-300">
            {items.length}
          </span>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            title="Clear detected verses history for this service"
            className="flex shrink-0 items-center gap-1 rounded border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 text-[10px] text-neutral-400 hover:border-red-500/50 hover:text-red-300"
          >
            <Trash2 className="h-2.5 w-2.5" />
            Clear
          </button>
        )}
      </div>

      {/* Scrollable newest-first list */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-1 min-h-0">
        {items.length === 0 ? (
          <div className="flex h-full items-center justify-center px-3 py-4 text-center text-[11px] text-neutral-500">
            Every AI-detected verse (approved, auto-projected, or dismissed) appears here newest first. Click to preview or drag into the schedule.
          </div>
        ) : (
          items.map((item) => {
            const ref: ScriptureRef = {
              book: item.book,
              chapter: item.chapter,
              verseStart: item.verseStart,
              verseEnd: item.verseEnd,
              translation: item.translation,
            };
            const isDismissed = item.status === "dismissed";
            const isLive = item.status === "live";
            const isPreviewed = previewRefKey === item.refKey;
            const versePreviewText = bibleStore
              .getVerseRange(ref)
              .map((v) => v.text)
              .join(" ")
              .trim();

            return (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => startVerseDrag(e, item)}
                onDragEnd={endVerseDrag}
                onClick={() => onPreviewVerse(ref)}
                onDoubleClick={() => onGoLiveVerse(ref, item.refKey)}
                title="Click to preview • Double-click to Present • Drag into Service Schedule"
                className={`group flex cursor-pointer items-start gap-1.5 rounded-lg border px-2 py-2 transition active:cursor-grabbing ${
                  isPreviewed
                    ? "border-blue-500/70 bg-blue-950/35"
                    : isLive
                    ? "border-emerald-600/50 bg-emerald-950/20 hover:border-emerald-500/70"
                    : isDismissed
                    ? "border-neutral-800/70 bg-neutral-900/35 opacity-60 hover:opacity-100 hover:border-neutral-700"
                    : "border-neutral-800 bg-neutral-900/75 hover:border-blue-500/40"
                }`}
              >
                <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-600 group-hover:text-neutral-400" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isLive
                          ? "bg-emerald-400"
                          : isDismissed
                          ? "bg-neutral-600"
                          : "bg-blue-400"
                      }`}
                    />
                    <span className="truncate text-[11.5px] font-semibold text-neutral-100">
                      {item.referenceLabel}
                    </span>
                    <span className="rounded bg-neutral-800 px-1 py-0.2 text-[9px] font-mono text-neutral-300">
                      {item.translation}
                    </span>
                    {item.count > 1 && (
                      <span
                        title={`Detected ${item.count} times during this service`}
                        className="rounded-full bg-blue-600/25 border border-blue-500/40 px-1.5 py-0.2 text-[9px] font-bold text-blue-300"
                      >
                        ×{item.count}
                      </span>
                    )}
                    {isLive && (
                      <span className="rounded bg-emerald-600 px-1 py-0.2 text-[8px] font-bold uppercase text-white">
                        LIVE
                      </span>
                    )}
                    {isDismissed && (
                      <span className="rounded bg-neutral-800 px-1 py-0.2 text-[8px] font-semibold uppercase text-neutral-400">
                        Dismissed
                      </span>
                    )}
                    <span className="ml-auto inline-flex items-center gap-0.5 text-[9px] text-neutral-500 font-mono">
                      <Clock className="h-2.5 w-2.5" />
                      {formatDetectionTime(item.lastDetectedAt)}
                    </span>
                  </div>

                  {versePreviewText ? (
                    <div className="line-clamp-2 text-[10.5px] text-neutral-300 leading-snug">
                      {versePreviewText}
                    </div>
                  ) : item.transcriptSnippet ? (
                    <div className="line-clamp-2 text-[10px] italic text-neutral-400 leading-snug">
                      &ldquo;{item.transcriptSnippet}&rdquo;
                    </div>
                  ) : null}

                  {/* Pewbeam-style one-click Present & + Queue actions */}
                  <div
                    className="flex items-center justify-between gap-1.5 pt-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onGoLiveVerse(ref, item.refKey)}
                        title="Project verse Live now"
                        className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-blue-500 transition"
                      >
                        <Play className="h-2.5 w-2.5 fill-current" />
                        Present
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddVerseToSchedule(ref)}
                        title="Add verse to Service Schedule / Queue"
                        className="inline-flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-800/90 px-2 py-0.5 text-[10px] font-medium text-neutral-200 hover:border-blue-500/50 hover:text-white transition"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        Queue
                      </button>
                    </div>
                    <span className="text-[9px] font-mono text-neutral-500">
                      {Math.round(item.confidence * 100)}% • P{passTag(item.pass)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
