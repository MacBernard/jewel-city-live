import React from "react";

interface WindowErrorBoundaryProps {
  windowLabel: string;
  transparent?: boolean;
  children: React.ReactNode;
}

interface WindowErrorBoundaryState {
  errorMessage: string | null;
}

/**
 * Prevents any secondary output/stage/OBS webview from ever rendering a blank white screen
 * if a runtime exception occurs during initial render or state sync.
 */
export class WindowErrorBoundary extends React.Component<
  WindowErrorBoundaryProps,
  WindowErrorBoundaryState
> {
  constructor(props: WindowErrorBoundaryProps) {
    super(props);
    this.state = { errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): WindowErrorBoundaryState {
    return { errorMessage: error?.message || "Unexpected render error" };
  }

  componentDidCatch(error: Error): void {
    console.error(`[${this.props.windowLabel}] Render exception caught:`, error);
  }

  render(): React.ReactNode {
    if (this.state.errorMessage) {
      return (
        <div
          className={`flex h-screen w-screen flex-col items-center justify-center p-8 text-center ${
            this.props.transparent ? "bg-transparent" : "bg-black text-neutral-100"
          }`}
        >
          <div className="text-lg font-bold tracking-[0.22em] text-blue-400">
            JEWEL CITY CHURCH
          </div>
          <div className="mt-2 text-xs text-neutral-400">
            {this.props.windowLabel} recovered from a display error: {this.state.errorMessage}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
