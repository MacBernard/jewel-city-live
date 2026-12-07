import React from "react";
import { OperatorDeck } from "./views/OperatorDeck";
import { OutputWindow } from "./views/OutputWindow";
import { StageWindow } from "./views/StageWindow";
import { ObsOverlayWindow } from "./views/ObsOverlayWindow";
import { RemoteDeckWindow } from "./views/RemoteDeckWindow";
import { PrintableOperatorCard } from "./views/PrintableOperatorCard";

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");

  if (view === "output") {
    return <OutputWindow />;
  }
  if (view === "stage") {
    return <StageWindow />;
  }
  if (view === "obs") {
    return <ObsOverlayWindow />;
  }
  if (view === "remote") {
    return <RemoteDeckWindow />;
  }
  if (view === "card") {
    return <PrintableOperatorCard />;
  }
  return <OperatorDeck />;
};

export default App;
