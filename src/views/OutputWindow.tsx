import React, { useEffect, useRef, useState } from "react";
import { LivePresentationState } from "../types/domain";
import { presentationBus } from "../lib/eventBus";
import { countdownReadout } from "../lib/countdown";
import { tauriCloseDisplay, tauriOpenDisplayDevtools, tauriSetOutputWeb } from "../lib/tauriBridge";
import { isSafeHttpUrl, parseFeedEmbed } from "../lib/mediaLibrary";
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
  countdownDisplay: "hidden",
  updatedAt: new Date().toISOString(),
};

const OutputWindowInner: React.FC = () => {
  const [state, setState] = useState<LivePresentationState>(INITIAL_STATE);
  const mediaElRef = useRef<HTMLVideoElement | null>(null);

  // B38: while a non-YouTube web link is live, this window itself navigates to the real
  // page (set_output_web). On remount it re-evaluates, so a recreated output window
  // recovers on its own.
  const webNavTargetRef = useRef<string | null>(null);
  useEffect(() => {
    const slide = state.liveSlide;
    let target: string | null = null;
    if (slide && slide.mediaKind === "feed" && slide.mediaSrc && isSafeHttpUrl(slide.mediaSrc)) {
      if (parseFeedEmbed(slide.mediaSrc).kind === "iframe") target = slide.mediaSrc;
    }
    if (target !== webNavTargetRef.current) {
      webNavTargetRef.current = target;
      void tauriSetOutputWeb(target);
    }
  }, [state]);

  // Countdown / timer alerts (EasyWorship-style): the projected readout ticks locally so
  // the display stays smooth without flooding the event bus.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const tick = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, []);

  const countdown =
    state.timer && state.timer.running && state.countdownDisplay !== "hidden"
      ? countdownReadout(state.timer.targetEpochMs, nowTick)
      : null;
  const showFullCountdown = countdown !== null && state.countdownDisplay === "full";
  const showCornerCountdown = countdown !== null && state.countdownDisplay === "corner";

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
          className="pointer-events-none absolute bottom-[6%] left-[5%] z-30 max-w-[90%] jcl-lower-third"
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

      {/* Stage Timer projected full-screen (EasyWorship-style pre-service countdown) */}
      {showFullCountdown && countdown && (
        <div
          className="absolute inset-0 z-20 flex select-none flex-col items-center justify-center"
          style={{ background: "radial-gradient(120% 120% at 50% 0%, #1A0509 0%, #050506 60%, #000000 100%)" }}
        >
          <div
            className="font-serif uppercase text-[#C9A227]"
            style={{ fontSize: "clamp(16px, 2.4vw, 44px)", letterSpacing: "0.35em" }}
          >
            {state.timer?.label || "Countdown"}
          </div>
          <div
            className={`font-mono font-bold ${
              countdown.expired ? "animate-pulse text-red-500" : "text-[#F7F4EB]"
            }`}
            style={{
              fontSize: "clamp(72px, 17vw, 340px)",
              lineHeight: 1.05,
              textShadow: countdown.expired
                ? "0 0 4vh rgba(239, 68, 68, 0.35)"
                : "0 0 5vh rgba(201, 162, 39, 0.25)",
            }}
          >
            {countdown.expired ? "TIME UP" : countdown.text}
          </div>
          <div
            className="rounded-full"
            style={{
              height: 3,
              width: "14vw",
              background: countdown.expired ? "rgba(239, 68, 68, 0.5)" : "#C9A227",
            }}
          />
        </div>
      )}

      {/* Stage Timer corner overlay over live content */}
      {showCornerCountdown && countdown && (
        <div className="absolute bottom-[4%] right-[4%] z-20 flex items-center gap-[0.8vw] rounded-xl border border-[#C9A227]/40 bg-black/70 px-[1.2vw] py-[0.6vw] shadow-2xl backdrop-blur-sm">
          <span
            className="uppercase text-[#C9A227]"
            style={{ fontSize: "clamp(10px, 1vw, 20px)", letterSpacing: "0.2em" }}
          >
            {state.timer?.label || "Countdown"}
          </span>
          <span
            className={`font-mono font-bold ${countdown.expired ? "animate-pulse text-red-400" : "text-[#F7F4EB]"}`}
            style={{ fontSize: "clamp(16px, 2.2vw, 44px)" }}
          >
            {countdown.text}
          </span>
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
