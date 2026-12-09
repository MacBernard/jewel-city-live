import React, { useEffect, useState } from "react";
import { LivePresentationState } from "../types/domain";
import { presentationBus } from "../lib/eventBus";
import { tauriOpenDisplayDevtools } from "../lib/tauriBridge";
import { WindowErrorBoundary } from "../components/WindowErrorBoundary";

const INITIAL_STATE: LivePresentationState = {
  outputMode: "logo",
  liveItemTitle: "Waiting for Operator...",
  liveSlide: null,
  nextSlide: null,
  slideIndex: 0,
  totalSlides: 0,
  congregationAlert: null,
  stageNote: null,
  timer: null,
  textOverlay: null,
  countdownDisplay: "hidden",
  updatedAt: new Date().toISOString(),
};

/**
 * Dedicated Stage Display window (`?view=stage`) for the preacher & worship team.
 * Shows large readable current slide, next slide preview, live clock, service countdown, and stage-only notes.
 */
const StageWindowInner: React.FC = () => {
  const [state, setState] = useState<LivePresentationState>(INITIAL_STATE);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    document.title = "Jewel City Presenter — Stage Display";
    document.documentElement.style.background = "#08080B";
    document.body.style.background = "#08080B";

    const unsubscribe = presentationBus.subscribe((event) => {
      if (event.type === "STATE_SYNC" && event.payload) {
        setState(event.payload);
      }
    });
    presentationBus.publish({ type: "REQUEST_SYNC" });
    const clock = window.setInterval(() => setNow(new Date()), 500);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F12" || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "i")) {
        e.preventDefault();
        void tauriOpenDisplayDevtools("stage");
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      unsubscribe();
      window.clearInterval(clock);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const formatCountdown = (): { text: string; overtime: boolean } | null => {
    if (!state.timer || !state.timer.running) return null;
    const diffSec = Math.round((state.timer.targetEpochMs - now.getTime()) / 1000);
    const overtime = diffSec < 0;
    const abs = Math.abs(diffSec);
    const mins = Math.floor(abs / 60);
    const secs = abs % 60;
    return {
      text: `${overtime ? "-" : ""}${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
      overtime,
    };
  };

  const countdown = formatCountdown();

  return (
    <div className="flex h-screen w-screen flex-col bg-[#08080B] text-neutral-100 p-6 gap-5 overflow-hidden select-none">
      {/* Top Status Bar: Service Item, Output Mode, Timer, Live Clock */}
      <div className="flex items-center justify-between border-b border-neutral-800 pb-4">
        <div className="flex items-center gap-4 min-w-0">
          <span
            className={`rounded-md px-3 py-1 text-sm font-bold uppercase tracking-widest ${
              state.outputMode === "live"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : state.outputMode === "black"
                ? "bg-neutral-800 text-neutral-400"
                : "bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/40"
            }`}
          >
            {state.outputMode === "live" ? "ON AIR" : state.outputMode.toUpperCase()}
          </span>
          <div className="truncate">
            <div className="text-xs uppercase tracking-widest text-neutral-400">Now Showing</div>
            <div className="truncate text-2xl font-semibold text-[#FBF7F0]">
              {state.liveItemTitle || "Standby"}
              {state.totalSlides > 0 && (
                <span className="ml-3 text-base font-normal text-neutral-400">
                  Slide {state.slideIndex + 1} / {state.totalSlides}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-8 shrink-0">
          {countdown && (
            <div className="text-right">
              <div className="text-xs uppercase tracking-widest text-neutral-400">
                {state.timer?.label || "Timer"}
              </div>
              <div
                className={`font-mono text-4xl font-bold ${
                  countdown.overtime ? "text-red-400 animate-pulse" : "text-[#D4AF37]"
                }`}
              >
                {countdown.text}
              </div>
            </div>
          )}
          <div className="text-right">
            <div className="text-xs uppercase tracking-widest text-neutral-400">Hall Clock</div>
            <div className="font-mono text-4xl font-bold text-[#FBF7F0]">
              {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </div>
          </div>
        </div>
      </div>

      {/* Stage-only Operator Message / Urgent Alert */}
      {(state.stageNote || state.congregationAlert) && (
        <div className="flex flex-col gap-2">
          {state.stageNote && (
            <div className="rounded-xl border-2 border-[#D4AF37] bg-[#4A0E1E]/85 px-6 py-4 text-center">
              <span className="mr-3 rounded bg-[#D4AF37] px-2.5 py-0.5 text-sm font-bold uppercase text-[#24060F]">
                STAGE NOTE
              </span>
              <span className="text-2xl font-semibold text-[#FBF7F0]">
                {state.stageNote.message}
              </span>
            </div>
          )}
          {state.congregationAlert && (
            <div className="rounded-xl border border-red-500/50 bg-red-950/70 px-5 py-2.5 text-center text-lg text-red-100">
              <span className="mr-2 font-bold uppercase text-red-300">Main Screen Alert:</span>
              {state.congregationAlert.message}
            </div>
          )}
        </div>
      )}

      {/* Current Slide (70% height) */}
      <div className="flex flex-1 flex-col justify-center rounded-2xl border border-neutral-800 bg-neutral-950/90 px-10 py-8 overflow-hidden">
        <div className="mb-3 flex items-center justify-between text-sm uppercase tracking-widest text-[#D4AF37]">
          <span>Current Slide</span>
          <span>{state.liveSlide?.label ?? ""}</span>
        </div>
        {state.liveSlide ? (
          <div className="flex flex-1 flex-col justify-center">
            {state.liveSlide.heading && (
              <div className="mb-3 text-2xl font-semibold text-[#D4AF37]">
                {state.liveSlide.heading}
              </div>
            )}
            <div className="whitespace-pre-line text-5xl font-semibold leading-snug text-white">
              {state.liveSlide.body || (state.liveSlide.kind === "media" ? `[Media: ${state.liveSlide.label}]` : "")}
            </div>
            {state.liveSlide.footer && (
              <div className="mt-4 text-xl text-neutral-400">{state.liveSlide.footer}</div>
            )}
          </div>
        ) : (
          <div className="text-3xl text-neutral-600">No active slide — screen is on {state.outputMode.toUpperCase()}</div>
        )}
      </div>

      {/* Next Slide Preview (30% height) */}
      <div className="h-[26%] rounded-2xl border border-neutral-800/80 bg-neutral-900/50 px-8 py-5 overflow-hidden">
        <div className="mb-2 flex items-center justify-between text-xs uppercase tracking-widest text-neutral-400">
          <span>Up Next</span>
          <span>{state.nextSlide?.label ?? "End of item"}</span>
        </div>
        {state.nextSlide ? (
          <div className="whitespace-pre-line text-2xl leading-relaxed text-neutral-300 line-clamp-3">
            {state.nextSlide.body || `[Media: ${state.nextSlide.label}]`}
          </div>
        ) : (
          <div className="text-xl italic text-neutral-500">End of current item</div>
        )}
      </div>
    </div>
  );
};

export const StageWindow: React.FC = () => (
  <WindowErrorBoundary windowLabel="Stage Display">
    <StageWindowInner />
  </WindowErrorBoundary>
);
