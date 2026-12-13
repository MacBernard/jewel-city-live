import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Compass, X } from "lucide-react";

export const ONBOARDING_STORAGE_KEY = "jcl_v1_onboarding_done";

export function isOnboardingDone(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

export function markOnboardingDone(): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
  } catch {
    // storage unavailable: tour simply shows each launch
  }
}

interface TourStep {
  title: string;
  body: string;
}

const STEPS: TourStep[] = [
  {
    title: "Welcome to Jewel City Presenter",
    body:
      "This short tour walks a new volunteer through the console: the library on the left, the schedule, Preview and Live, the AI scripture detection, and themes. Use Next to move through, or Skip at any time.",
  },
  {
    title: "Library rail (left)",
    body:
      "Everything you project lives here: SONGS, SCRIPTURE, MEDIA, WEB and SCHEDULE tabs. The Media library opens on one category at a time (Images first) so it loads fast; switch categories with the tabs on top. The WEB tab holds saved YouTube and web links you can project live.",
  },
  {
    title: "Schedule builder",
    body:
      "Drag items from the library into the service order, or click + to add them. Double-click any item to edit it: lyrics, scripture verses with translation, media, or a song's audio tracks.",
  },
  {
    title: "Preview and Live",
    body:
      "Whatever you select previews here first; nothing hits the projector until you click Go Live. The Live panel mirrors what the congregation sees, including the black (F4) and logo (F3) screens.",
  },
  {
    title: "AI scripture detection (Listen)",
    body:
      "Press Listen at the top right and the app follows the preacher's voice, detecting scripture references and queueing verses for one-click projection. The health pill beside it shows READY, OFFLINE or NO SIGNAL, and listening auto-stops after 30 quiet minutes to protect the hall PC.",
  },
  {
    title: "Themes and output",
    body:
      "Open Settings to pick themes, edit fonts, margins, transitions and the footer. Main Output opens as its own window for the projector; Stage Display can run on a second screen for the preacher.",
  },
  {
    title: "You are ready",
    body:
      "Keyboard shortcuts cover the flow (Go Live, next/previous, black, logo). This tour can be restarted any time from the compass button in the header. God bless your service!",
  },
];

export const OnboardingTour: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const [step, setStep] = useState(0);
  const finish = React.useCallback(() => {
    markOnboardingDone();
    onClose();
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finish]);
  if (!open) return null;
  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) finish();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-neutral-700 bg-neutral-900 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-blue-400" />
            <h3 className="text-sm font-bold text-white">{current.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Skip tour"
            className="rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-neutral-300">{current.body}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex gap-1">
            {STEPS.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 w-1.5 rounded-full ${idx <= step ? "bg-blue-500" : "bg-neutral-700"}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={finish}
              className="rounded-lg px-2.5 py-1 text-xs text-neutral-400 hover:bg-neutral-800 hover:text-white"
            >
              Skip tour
            </button>
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs text-neutral-200 hover:bg-neutral-800 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Back
            </button>
            <button
              type="button"
              onClick={() => {
                if (last) {
                  markOnboardingDone();
                  onClose();
                } else {
                  setStep((s) => Math.min(STEPS.length - 1, s + 1));
                }
              }}
              className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-500"
            >
              {last ? "Finish" : "Next"} <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
