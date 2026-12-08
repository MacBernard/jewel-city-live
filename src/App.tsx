import React from "react";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { OperatorDeck } from "./views/OperatorDeck";
import { OutputWindow } from "./views/OutputWindow";
import { StageWindow } from "./views/StageWindow";
import { ObsOverlayWindow } from "./views/ObsOverlayWindow";
import { RemoteDeckWindow } from "./views/RemoteDeckWindow";
import { PrintableOperatorCard } from "./views/PrintableOperatorCard";

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");

  let content: React.ReactNode;
  if (view === "output") {
    content = <OutputWindow />;
  } else if (view === "stage") {
    content = <StageWindow />;
  } else if (view === "obs") {
    content = <ObsOverlayWindow />;
  } else if (view === "remote") {
    content = <RemoteDeckWindow />;
  } else if (view === "card") {
    content = <PrintableOperatorCard />;
  } else {
    content = <OperatorDeck />;
  }

  return <AppErrorBoundary>{content}</AppErrorBoundary>;
};

export default App;
