import React from "react";
import { Pause, Play, Repeat, RotateCcw } from "lucide-react";
import { MediaTransportState } from "../types/domain";

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface MediaTransportProps {
  state: MediaTransportState | null;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onToggleLoop: () => void;
  onRestart: () => void;
  /** "overlay" floats the bar over the slide (preview); "bar" renders a console row (live). */
  variant?: "overlay" | "bar";
  className?: string;
}

/**
 * Roadmap P1: media transport controls (play/pause, seek, loop) for video and audio
 * slides — rendered as a floating overlay in Preview and as a console bar for Live,
 * where commands cross to the Main Output window over the presentation bus.
 */
export const MediaTransport: React.FC<MediaTransportProps> = ({
  state,
  onTogglePlay,
  onSeek,
  onToggleLoop,
  onRestart,
  variant = "overlay",
  className = "",
}) => {
  const playing = state?.playing ?? false;
  const loop = state?.loop ?? false;
  const duration = state?.durationSec ?? 0;
  const current = state?.currentTimeSec ?? 0;
  const dur = duration > 0 && Number.isFinite(duration) ? duration : 0;

  const bar = (
    <div
      className={`flex items-center gap-2 ${
        variant === "overlay"
          ? "rounded-lg border border-white/15 bg-black/65 px-2 py-1.5 backdrop-blur-sm"
          : "rounded-lg border border-neutral-800 bg-neutral-900/90 px-2.5 py-1.5"
      } ${className}`}
    >
      <button
        type="button"
        onClick={onTogglePlay}
        title={playing ? "Pause" : "Play"}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-500"
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </button>
      <button
        type="button"
        onClick={onRestart}
        title="Restart"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-300 hover:bg-neutral-700/60 hover:text-white"
      >
        <RotateCcw className="h-3.5 w-3.5" />
      </button>
      <span className="w-10 shrink-0 text-right text-[10px] tabular-nums text-neutral-400">
        {formatTime(current)}
      </span>
      <input
        type="range"
        min={0}
        max={dur || 1}
        step={0.1}
        value={Math.min(current, dur || 1)}
        onChange={(e) => onSeek(Number(e.target.value))}
        title="Seek"
        className="h-1 min-w-[80px] flex-1 cursor-pointer appearance-none rounded-full bg-neutral-700 accent-blue-500"
      />
      <span className="w-10 shrink-0 text-[10px] tabular-nums text-neutral-500">
        {formatTime(dur)}
      </span>
      <button
        type="button"
        onClick={onToggleLoop}
        title={loop ? "Loop on (click to stop looping)" : "Loop off (click to loop)"}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
          loop ? "bg-blue-600/80 text-white" : "text-neutral-300 hover:bg-neutral-700/60"
        }`}
      >
        <Repeat className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  if (variant === "overlay") {
    return <div className="pointer-events-auto absolute inset-x-3 bottom-2 z-30">{bar}</div>;
  }
  return bar;
};
