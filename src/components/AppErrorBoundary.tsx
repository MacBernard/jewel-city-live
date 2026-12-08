import React from "react";

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Live Sunday safety boundary: prevents any unexpected React render exception
 * from leaving the booth console on a blank white screen.
 */
export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const msg =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error || "Unexpected UI error");
    return { hasError: true, errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error("[AppErrorBoundary] Recovered from render error:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-neutral-950 p-6 text-neutral-100">
          <div className="w-full max-w-md rounded-xl border border-red-500/50 bg-neutral-900 p-5 shadow-2xl space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-red-400">
              Booth Console Recovery
            </div>
            <div className="text-sm font-semibold text-white">
              The interface encountered an unexpected error and prevented a white-screen freeze.
            </div>
            <div className="rounded-lg border border-neutral-800 bg-black/70 p-2.5 font-mono text-[11px] text-red-200 break-words">
              {this.state.errorMessage}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMessage: "" })}
                className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-500 transition"
              >
                Resume Console
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs font-semibold text-neutral-200 hover:bg-neutral-700 transition"
              >
                Reload Window
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
