import React, { useEffect, useState } from "react";
import { LivePresentationState } from "../types/domain";
import { presentationBus } from "../lib/eventBus";
import { tauriOpenDisplayDevtools } from "../lib/tauriBridge";
import { WindowErrorBoundary } from "../components/WindowErrorBoundary";

const INITIAL_STATE: LivePresentationState = {
  outputMode: "clear",
  liveItemTitle: "",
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
 * Dedicated Transparent OBS Browser Source / Lower-Thirds Output (`?view=obs`).
 * Add http://localhost:1420/?view=obs in OBS Studio (1920x1080, transparent background).
 * Automatically hides when Output Mode is Black, Clear, or Logo so livestream video stays clean.
 */
const ObsOverlayWindowInner: React.FC = () => {
  const [state, setState] = useState<LivePresentationState>(INITIAL_STATE);

  useEffect(() => {
    document.title = "Jewel City Presenter — OBS Alpha Lower Thirds";
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";

    const unsubscribe = presentationBus.subscribe((event) => {
      if (event.type === "STATE_SYNC" && event.payload) {
        setState(event.payload);
      }
    });
    presentationBus.publish({ type: "REQUEST_SYNC" });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F12" || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "i")) {
        e.preventDefault();
        void tauriOpenDisplayDevtools("obs");
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      unsubscribe();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const showLowerThird =
    state.outputMode === "live" &&
    state.liveSlide &&
    state.liveSlide.kind !== "media" &&
    Boolean(state.liveSlide.body.trim());

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-transparent select-none">
      {/* Urgent Broadcast Ticker (Top Banner) */}
      {state.congregationAlert && state.outputMode !== "black" && (
        <div className="slide-fade absolute inset-x-10 top-8 flex items-center justify-center">
          <div className="flex items-center gap-3 rounded-xl border border-[#D4AF37]/80 bg-[#4A0E1E]/92 px-6 py-3 shadow-2xl backdrop-blur-md">
            <span className="rounded bg-[#D4AF37] px-2.5 py-0.5 text-sm font-extrabold uppercase tracking-wider text-[#24060F]">
              {state.congregationAlert.severity === "urgent" ? "NOTICE" : "INFO"}
            </span>
            <span className="text-xl font-semibold text-[#FBF7F0]">
              {state.congregationAlert.message}
            </span>
          </div>
        </div>
      )}

      {/* Lower-Third Bar for Live Scripture, Song Lyrics & Sermon Points */}
      {showLowerThird && state.liveSlide && (
        <div
          key={state.liveSlide.id}
          className="slide-fade absolute inset-x-12 bottom-10 flex justify-center z-30"
        >
          <div className="w-full max-w-5xl overflow-hidden rounded-2xl border border-[#D4AF37]/65 bg-gradient-to-r from-[#24060F]/92 via-[#4A0E1E]/90 to-[#24060F]/92 shadow-2xl backdrop-blur-md">
            {/* Top gold accent bar */}
            <div className="h-1 w-full bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent" />

            <div className="px-8 py-5 text-center">
              {(state.liveSlide.kind === "scripture" || state.liveSlide.heading) && (
                <div className="mb-1.5 flex items-center justify-center gap-2">
                  <span className="rounded-md bg-[#D4AF37]/20 border border-[#D4AF37]/50 px-3 py-0.5 text-sm font-bold uppercase tracking-widest text-[#F0D78C]">
                    {state.liveSlide.kind === "scripture"
                      ? state.liveSlide.footer || state.liveSlide.label
                      : state.liveSlide.heading}
                  </span>
                </div>
              )}

              <div
                className="whitespace-pre-line text-3xl font-semibold leading-snug text-[#FBF7F0]"
                style={{
                  fontFamily:
                    state.liveSlide.kind === "scripture"
                      ? "Georgia, 'Times New Roman', serif"
                      : "'Segoe UI', Inter, system-ui, sans-serif",
                  textShadow: "0 2px 10px rgba(0,0,0,0.8)",
                }}
              >
                {state.liveSlide.body}
              </div>

              {state.liveSlide.kind === "song" && state.liveSlide.footer && (
                <div className="mt-1.5 text-xs uppercase tracking-widest text-[#D4AF37]/85">
                  {state.liveSlide.footer}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const ObsOverlayWindow: React.FC = () => (
  <WindowErrorBoundary windowLabel="OBS Overlay" transparent>
    <ObsOverlayWindowInner />
  </WindowErrorBoundary>
);
