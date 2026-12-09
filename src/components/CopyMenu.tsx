import React, { useCallback, useEffect, useState } from "react";

interface CopyMenuState {
  x: number;
  y: number;
  text: string;
  reference?: string;
}

/**
 * Shared right-click "Copy" menu (Bug B26).
 * Attach onContextMenu to any text surface, then render `menu` once per container.
 */
export function useCopyMenu() {
  const [state, setState] = useState<CopyMenuState | null>(null);
  const [copied, setCopied] = useState<"none" | "text" | "reference">("none");

  useEffect(() => {
    if (!state) return;
    const close = () => setState(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setState(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [state]);

  const onContextMenu = useCallback(
    (e: React.MouseEvent, text: string, reference?: string) => {
      e.preventDefault();
      e.stopPropagation();
      setCopied("none");
      setState({ x: e.clientX, y: e.clientY, text, reference });
    },
    []
  );

  const writeClipboard = useCallback(async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        /* clipboard unavailable */
      }
      document.body.removeChild(ta);
    }
  }, []);

  const copyText = useCallback(() => {
    if (!state) return;
    void writeClipboard(state.text);
    setCopied("text");
    window.setTimeout(() => setState(null), 550);
  }, [state, writeClipboard]);

  const copyReference = useCallback(() => {
    if (!state?.reference) return;
    void writeClipboard(state.reference);
    setCopied("reference");
    window.setTimeout(() => setState(null), 550);
  }, [state, writeClipboard]);

  const menu = state ? (
    <div
      className="fixed z-[80] min-w-[140px] overflow-hidden rounded-md border border-neutral-700 bg-neutral-900 py-1 shadow-2xl"
      style={{
        left: Math.max(4, Math.min(state.x, window.innerWidth - 160)),
        top: Math.max(4, Math.min(state.y, window.innerHeight - 80)),
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onMouseDown={(e) => {
          e.preventDefault();
          copyText();
        }}
        className="block w-full px-3 py-1.5 text-left text-[11px] text-neutral-200 hover:bg-neutral-800"
      >
        {copied === "text" ? "Copied" : "Copy"}
      </button>
      {state.reference ? (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            copyReference();
          }}
          className="block w-full px-3 py-1.5 text-left text-[11px] text-neutral-200 hover:bg-neutral-800"
        >
          {copied === "reference" ? "Copied" : "Copy reference"}
        </button>
      ) : null}
    </div>
  ) : null;

  return { onContextMenu, menu };
}
