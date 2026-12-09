import React, { useEffect, useRef, useState } from "react";
import { LivePresentationState } from "../types/domain";
import { presentationBus } from "../lib/eventBus";
import { tauriCloseDisplay, tauriOpenDisplayDevtools } from "../lib/tauriBridge";
import { SlideCanvas } from "../components/SlideCanvas";
import { WindowErrorBoundary } from "../components/WindowErrorBoundary";

const INITIAL_STATE: LivePresentationState = {
  outputMode: "logo",
  liveItemTitle: "Jewel City Church",
  liveSlide: null,
  nextSlide: null,
  slideIndex: 0,
  totalSlides: 0,
  congregationAlert: null,
  stageNote: null,
  timer: null,
  textOverlay: null,
  updatedAt: new Date().toISOString(),
};

const OutputWindowInner: React.FC = () => {
  const [state, setState] = useState<LivePresentationState>(INITIAL_STATE);
  const mediaElRef = useRef<HTMLVideoElement | null>(null);

  // Roadmap P1: the console drives output playback (play/pause/seek/loop) over the bus
  // and receives state ticks back so its transport bar stays in sync.
  useEffect(() => {
    const unsubscribe = presentationBus.subscribe((event) => {
      if (event.type === "MEDIA_CONTROL" && event.payload) {
        const el = mediaElRef.current;
        if (!el) return;
        const cmd = event.payload;
        switch (cmd.action) {
          case "play":
            void el.play().catch(() => {});
            break;
          case "pause":
            el.pause();
            break;
          case "toggle":
            if (el.paused) void el.play().catch(() => {});
            else el.pause();
            break;
          case "seek":
            el.currentTime = Math.max(0, Math.min(el.duration || 0, cmd.timeSec));
            break;
          case "setLoop":
            el.loop = cmd.loop;
            break;
          case "restart":
            el.currentTime = 0;
            void el.play().catch(() => {});
            break;
        }
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const el = mediaElRef.current;
      if (!el) return;
      presentationBus.publish({
        type: "MEDIA_STATE",
        payload: {
          playing: !el.paused && !el.ended,
          currentTimeSec: el.currentTime,
          durationSec: el.duration || 0,
          loop: el.loop,
          muted: el.muted,
        },
      });
    }, 300);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    document.title = "Jewel City Presenter — Main Output";
    document.documentElement.style.background = "#000000";
    document.body.style.background = "#000000";

    const unsubscribe = presentationBus.subscribe((event) => {
      if (event.type === "STATE_SYNC" && event.payload) {
        setState(event.payload);
      }
    });
    presentationBus.publish({ type: "REQUEST_SYNC" });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F12" || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "i")) {
        e.preventDefault();
        void tauriOpenDisplayDevtools("output");
      } else if (e.key === "Escape") {
        e.preventDefault();
        void tauriCloseDisplay("output");
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      unsubscribe();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-black overflow-hidden">
      <style>{`@keyframes jclStrapIn { from { opacity: 0; transform: translateY(18%); } to { opacity: 1; transform: translateY(0); } }`}</style>
      <SlideCanvas
        slide={state.liveSlide}
        mode={state.outputMode}
        alert={state.congregationAlert}
        scale="fullscreen"
        mediaElementRef={mediaElRef}
        className="h-full w-full"
      />
      {state.textOverlay && (
        <div
          key={state.textOverlay.id}
          className="pointer-events-none absolute bottom-[6%] left-[5%] max-w-[90%] jcl-lower-third"
          style={{ animation: "jclStrapIn 420ms cubic-bezier(0.16, 1, 0.3, 1) both" }}
        >
          <div className="flex items-stretch overflow-hidden rounded-r-xl shadow-2xl">
            <div className="w-[0.55%] min-w-[6px] bg-[#C9A227]" />
            <div className="bg-gradient-to-r from-[#4A0A18] via-[#6E1220] to-[#4A0A18] px-[2.2%] py-[1.1%]">
              <div className="flex items-baseline gap-[0.9vw]">
                <span
                  className="font-serif text-[#F7F4EB] leading-tight"
                  style={{ fontSize: "clamp(20px, 2.6vw, 54px)", letterSpacing: "0.02em" }}
                >
                  {state.textOverlay.name}
                </span>
                {state.textOverlay.title && (
                  <span
                    className="text-[#C9A227] leading-tight"
                    style={{ fontSize: "clamp(12px, 1.4vw, 28px)", letterSpacing: "0.08em", textTransform: "uppercase" }}
                  >
                    {state.textOverlay.title}
                  </span>
                )}
              </div>
              {state.textOverlay.topic && (
                <p
                  className="mt-[0.3vh] text-[#EAD9A0]/90 leading-snug"
                  style={{ fontSize: "clamp(11px, 1.15vw, 24px)" }}
                >
                  {state.textOverlay.topic}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Dedicated Main Output window (`?view=output`).
 * Runs fullscreen on the sanctuary projector / LED display and stays synced over the local event bus.
 * Always paints its black/logo canvas immediately even before any sync arrives.
 */
export const OutputWindow: React.FC = () => (
  <WindowErrorBoundary windowLabel="Main Output">
    <OutputWindowInner />
  </WindowErrorBoundary>
);
