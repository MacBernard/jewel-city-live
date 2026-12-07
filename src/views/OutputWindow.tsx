import React, { useEffect, useState } from "react";
import { LivePresentationState } from "../types/domain";
import { presentationBus } from "../lib/eventBus";
import { SlideCanvas } from "../components/SlideCanvas";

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
  updatedAt: new Date().toISOString(),
};

/**
 * Dedicated Main Output window (`?view=output`).
 * Runs fullscreen on the sanctuary projector / LED display and stays synced over the local event bus.
 */
export const OutputWindow: React.FC = () => {
  const [state, setState] = useState<LivePresentationState>(INITIAL_STATE);

  useEffect(() => {
    document.title = "Jewel City Live — Main Output";
    const unsubscribe = presentationBus.subscribe((event) => {
      if (event.type === "STATE_SYNC") {
        setState(event.payload);
      }
    });
    presentationBus.publish({ type: "REQUEST_SYNC" });
    return unsubscribe;
  }, []);

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-black overflow-hidden">
      <SlideCanvas
        slide={state.liveSlide}
        mode={state.outputMode}
        alert={state.congregationAlert}
        scale="fullscreen"
        className="h-full w-full"
      />
    </div>
  );
};
