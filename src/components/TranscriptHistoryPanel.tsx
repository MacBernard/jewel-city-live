import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Calendar, Check, Copy, Download, FileText, RefreshCw } from "lucide-react";
import { DailyTranscriptFile, TranscriptDaySummary } from "../types/domain";
import {
  exportTranscriptAsMarkdown,
  exportTranscriptAsSrt,
  exportTranscriptAsTxt,
  formatClockTime,
  formatDurationHuman,
  listTranscriptDays,
  loadTranscriptDay,
} from "../lib/transcriptHistory";

interface TranscriptHistoryPanelProps {
  /** Incremented whenever an active Listen session appends/saves so the list refreshes live. */
  refreshSignal?: number;
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Item 15: Daily Service Transcript History & Export Panel.
 * Reads Documents\Jewel City Presenter\transcripts\<yyyy-mm-dd>.json (one file per service day,
 * append-only per Listen session), displays session summaries, and exports .txt, .md, and .srt.
 */
export const TranscriptHistoryPanel: React.FC<TranscriptHistoryPanelProps> = ({
  refreshSignal = 0,
}) => {
  const [days, setDays] = useState<TranscriptDaySummary[]>([]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [loadedDay, setLoadedDay] = useState<DailyTranscriptFile | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("all");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const refreshDays = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listTranscriptDays();
      setDays(list);
      setSelectedDate((prev) => {
        if (prev && list.some((d) => d.date === prev)) return prev;
        return list[0]?.date ?? null;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshDays();
  }, [refreshDays, refreshSignal]);

  useEffect(() => {
    if (!selectedDate) {
      setLoadedDay(null);
      return;
    }
    let cancelled = false;
    void loadTranscriptDay(selectedDate).then((day) => {
      if (cancelled) return;
      setLoadedDay(day);
      setSelectedSessionId((prev) => {
        if (prev === "all") return "all";
        if (day?.sessions.some((s) => s.id === prev)) return prev;
        return "all";
      });
    });
    return () => {
      cancelled = true;
    };
  }, [selectedDate, refreshSignal]);

  const activeSessions = useMemo(() => {
    if (!loadedDay) return [];
    if (selectedSessionId === "all") return loadedDay.sessions;
    return loadedDay.sessions.filter((s) => s.id === selectedSessionId);
  }, [loadedDay, selectedSessionId]);

  const srtTargetSession = useMemo(() => {
    if (!loadedDay || loadedDay.sessions.length === 0) return null;
    if (selectedSessionId !== "all") {
      return loadedDay.sessions.find((s) => s.id === selectedSessionId) ?? loadedDay.sessions[0];
    }
    return loadedDay.sessions[loadedDay.sessions.length - 1];
  }, [loadedDay, selectedSessionId]);

  const handleCopy = async () => {
    if (!loadedDay) return;
    const text = exportTranscriptAsTxt(
      loadedDay,
      selectedSessionId === "all" ? undefined : selectedSessionId
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="grid h-full grid-cols-12 gap-2.5 overflow-hidden text-xs">
      {/* LEFT: Service Days List */}
      <div className="col-span-12 md:col-span-4 flex flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2">
        <div className="mb-2 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 font-semibold text-blue-300">
            <Calendar className="h-3.5 w-3.5" />
            <span>Transcript History ({days.length})</span>
          </div>
          <button
            type="button"
            onClick={() => void refreshDays()}
            title="Refresh daily transcript files"
            className="rounded border border-neutral-800 bg-neutral-950 p-1 text-neutral-400 hover:text-white"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
          {days.length === 0 ? (
            <div className="rounded-lg border border-dashed border-neutral-800 p-3 text-[11px] text-neutral-500">
              No saved Listen transcripts yet. Every Listen session automatically persists timestamped segments to{" "}
              <code className="font-mono text-neutral-400">transcripts\&lt;yyyy-mm-dd&gt;.json</code>.
            </div>
          ) : (
            days.map((day) => {
              const active = day.date === selectedDate;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(day.date);
                    setSelectedSessionId("all");
                  }}
                  className={`flex w-full flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left transition ${
                    active
                      ? "border-blue-500/70 bg-blue-950/35 text-white"
                      : "border-neutral-800 bg-neutral-950/60 text-neutral-300 hover:border-neutral-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-neutral-100">{day.date}</span>
                    <span className="rounded bg-neutral-800 px-1.5 py-0.2 text-[9.5px] text-neutral-300">
                      {day.sessionCount} {day.sessionCount === 1 ? "session" : "sessions"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-neutral-400">
                    <span>{day.totalWords.toLocaleString()} words</span>
                    <span>{formatDurationHuman(day.totalDurationSec)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT: Transcript Viewer, Session Summary & Export Actions (.txt / .md / .srt) */}
      <div className="col-span-12 md:col-span-8 flex flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/60 p-2.5 gap-2">
        {!loadedDay ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 text-center text-neutral-500">
            <FileText className="h-6 w-6 text-neutral-600" />
            <div>Select a service day on the left to view, copy, or export transcripts.</div>
          </div>
        ) : (
          <>
            {/* Top Bar: Date + Session Picker + Copy / Export Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 border-b border-neutral-800 pb-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="font-mono text-xs font-bold text-blue-300">
                  {loadedDay.date}.json
                </span>
                {loadedDay.sessions.length > 1 && (
                  <select
                    value={selectedSessionId}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    className="rounded border border-neutral-700 bg-neutral-950 px-2 py-0.5 text-[10.5px] text-neutral-200"
                  >
                    <option value="all">All Sessions ({loadedDay.sessions.length})</option>
                    {loadedDay.sessions.map((s, idx) => (
                      <option key={s.id} value={s.id}>
                        Session {idx + 1} ({s.wordCount} words)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[10.5px] font-medium text-neutral-200 hover:border-blue-500/60"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerFileDownload(
                      `transcript-${loadedDay.date}.txt`,
                      exportTranscriptAsTxt(
                        loadedDay,
                        selectedSessionId === "all" ? undefined : selectedSessionId
                      ),
                      "text/plain;charset=utf-8"
                    )
                  }
                  className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[10.5px] font-medium text-neutral-200 hover:border-blue-500/60"
                >
                  <Download className="h-3 w-3 text-blue-400" />
                  .txt
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerFileDownload(
                      `transcript-${loadedDay.date}.md`,
                      exportTranscriptAsMarkdown(
                        loadedDay,
                        selectedSessionId === "all" ? undefined : selectedSessionId
                      ),
                      "text/markdown;charset=utf-8"
                    )
                  }
                  className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-[10.5px] font-medium text-neutral-200 hover:border-blue-500/60"
                >
                  <Download className="h-3 w-3 text-blue-400" />
                  .md
                </button>
                <button
                  type="button"
                  disabled={!srtTargetSession}
                  onClick={() => {
                    if (!srtTargetSession) return;
                    triggerFileDownload(
                      `transcript-${loadedDay.date}.srt`,
                      exportTranscriptAsSrt(srtTargetSession),
                      "application/x-subrip;charset=utf-8"
                    );
                  }}
                  title="Export timestamped SubRip (.srt) captions"
                  className="flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-[10.5px] font-bold text-white hover:bg-blue-500 disabled:opacity-40"
                >
                  <Download className="h-3 w-3" />
                  .srt
                </button>
              </div>
            </div>

            {/* Transcript Body */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {activeSessions.map((sess, idx) => (
                <div
                  key={sess.id}
                  className="rounded-lg border border-neutral-800 bg-neutral-950/75 p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800/80 pb-1.5 text-[10.5px]">
                    <span className="font-semibold text-blue-300">
                      Session {idx + 1} • {sess.summaryLine}
                    </span>
                  </div>
                  {sess.segments.length === 0 ? (
                    <div className="italic text-neutral-500 text-[11px]">
                      (No finalized speech segments recorded in this session)
                    </div>
                  ) : (
                    <div className="space-y-1 text-[11.5px] leading-relaxed">
                      {sess.segments.map((seg) => (
                        <div key={seg.id} className="flex items-baseline gap-2">
                          <span className="shrink-0 font-mono text-[10px] text-neutral-500">
                            [{formatClockTime(seg.timestampMs)}]
                          </span>
                          <span className="text-neutral-200">{seg.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
