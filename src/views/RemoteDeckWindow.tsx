import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  EyeOff,
  Lock,
  Radio,
  Send,
  Sparkles,
} from "lucide-react";
import { LivePresentationState, RemoteCommandKind } from "../types/domain";
import { presentationBus } from "../lib/eventBus";

const INITIAL_STATE: LivePresentationState = {
  outputMode: "logo",
  liveItemTitle: "Waiting for Booth PC...",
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
 * Mobile-first Phone/Tablet Remote Deck (`?view=remote`).
 * Syncs with the booth Operator Deck over the local WebSocket / BroadcastChannel bus.
 */
export const RemoteDeckWindow: React.FC = () => {
  const [state, setState] = useState<LivePresentationState>(INITIAL_STATE);
  const [pin, setPin] = useState("");
  const [scriptureInput, setScriptureInput] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Jewel City Presenter — Phone Remote";
    const unsub = presentationBus.subscribe((ev) => {
      if (ev.type === "STATE_SYNC") {
        setState(ev.payload);
      }
    });
    presentationBus.publish({ type: "REQUEST_SYNC" });
    return unsub;
  }, []);

  const sendCommand = (command: RemoteCommandKind, scriptureQuery?: string) => {
    presentationBus.publish({
      type: "REMOTE_COMMAND",
      payload: {
        command,
        pin: pin.trim() || undefined,
        scriptureQuery,
      },
    });
    setFeedback(`Sent: ${scriptureQuery ? scriptureQuery : command.replace("_", " ")}`);
    window.setTimeout(() => setFeedback(null), 1500);
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-neutral-950 text-neutral-100 p-4 gap-4 max-w-md mx-auto">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-neutral-800 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/60 bg-blue-950/50">
            <Sparkles className="h-4 w-4 text-blue-400" />
          </div>
          <div>
            <div className="text-xs font-bold tracking-wider text-neutral-100">
              JEWEL CITY REMOTE
            </div>
            <div className="text-[10px] text-blue-400">Hall Wi-Fi Operator Deck</div>
          </div>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
            state.outputMode === "live"
              ? "bg-emerald-950 text-emerald-300 border border-emerald-700/60"
              : "bg-neutral-900 text-neutral-400 border border-neutral-800"
          }`}
        >
          {state.outputMode}
        </span>
      </header>

      {/* Current Live Slide Card */}
      <div className="rounded-2xl border border-blue-500/40 bg-[#1A080E] p-4 space-y-2">
        <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-blue-400">
          <span className="truncate">{state.liveItemTitle || "Standby"}</span>
          {state.totalSlides > 0 && (
            <span className="shrink-0 font-mono">
              {state.slideIndex + 1}/{state.totalSlides}
            </span>
          )}
        </div>
        <div className="min-h-[84px] whitespace-pre-line text-base leading-relaxed text-neutral-100">
          {state.liveSlide
            ? state.liveSlide.body || `[${state.liveSlide.label}]`
            : `Screen is on ${state.outputMode.toUpperCase()}`}
        </div>
        {state.nextSlide && (
          <div className="border-t border-white/10 pt-2 text-xs text-neutral-400 truncate">
            <span className="font-semibold text-neutral-300">Next: </span>
            {state.nextSlide.body || state.nextSlide.label}
          </div>
        )}
      </div>

      {/* Primary Thumb Controls: Prev / Next */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => sendCommand("prev")}
          className="flex items-center justify-center gap-2 rounded-2xl border border-neutral-800 bg-neutral-900 py-5 text-base font-bold text-white active:scale-95 transition"
        >
          <ArrowLeft className="h-5 w-5" />
          Prev
        </button>
        <button
          type="button"
          onClick={() => sendCommand("next")}
          className="flex items-center justify-center gap-2 rounded-2xl bg-blue-600 py-5 text-base font-bold text-white active:scale-95 transition"
        >
          Next
          <ArrowRight className="h-5 w-5" />
        </button>
      </div>

      {/* Output Mode Strip */}
      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => sendCommand("live")}
          className="flex flex-col items-center gap-1 rounded-xl border border-emerald-800/60 bg-emerald-950/60 py-3 text-xs font-bold text-emerald-300"
        >
          <Radio className="h-4 w-4" />
          LIVE
        </button>
        <button
          type="button"
          onClick={() => sendCommand("black")}
          className="flex flex-col items-center gap-1 rounded-xl border border-neutral-800 bg-neutral-900 py-3 text-xs font-semibold text-neutral-200"
        >
          Black
        </button>
        <button
          type="button"
          onClick={() => sendCommand("clear")}
          className="flex flex-col items-center gap-1 rounded-xl border border-neutral-800 bg-neutral-900 py-3 text-xs font-semibold text-neutral-200"
        >
          <EyeOff className="h-4 w-4" />
          Clear
        </button>
        <button
          type="button"
          onClick={() => sendCommand("logo")}
          className="flex flex-col items-center gap-1 rounded-xl border border-blue-500/40 bg-blue-950/40 py-3 text-xs font-semibold text-blue-300"
        >
          Logo
        </button>
      </div>

      {/* Remote Scripture Quick Jump */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!scriptureInput.trim()) return;
          sendCommand("jump_scripture", scriptureInput.trim());
          setScriptureInput("");
        }}
        className="flex gap-2"
      >
        <input
          value={scriptureInput}
          onChange={(e) => setScriptureInput(e.target.value)}
          placeholder='Jump scripture ("John 3:16", "Rom 8 28")'
          className="flex-1 rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-3 text-sm text-white placeholder-neutral-500"
        />
        <button
          type="submit"
          className="flex items-center gap-1 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white"
        >
          <Send className="h-4 w-4" />
          Go
        </button>
      </form>

      {/* Switch Bible Translation + Booth PIN */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-neutral-500" />
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Booth PIN (if set)"
            className="w-full rounded-xl border border-neutral-800 bg-neutral-900 py-2.5 pl-9 pr-3 text-sm text-white"
          />
        </div>
        <button
          type="button"
          onClick={() => sendCommand("cycle_translation")}
          className="flex items-center gap-1.5 rounded-xl border border-neutral-800 bg-neutral-900 px-3.5 py-2.5 text-xs font-semibold text-blue-300"
        >
          <BookOpen className="h-4 w-4" />
          Switch Bible
        </button>
      </div>

      {feedback && (
        <div className="text-center text-xs font-medium text-blue-400">{feedback}</div>
      )}
    </div>
  );
};
