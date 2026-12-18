/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { ThemeEditorModal } from "../ThemeEditorModal";
import { JEWEL_CITY_ROYAL_THEME } from "../../lib/storage";
import type { ThemeConfig } from "../../types/domain";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const editedTheme = {
  ...JEWEL_CITY_ROYAL_THEME,
  song: { ...JEWEL_CITY_ROYAL_THEME.song, marginTopPct: 15, textColor: "#123456" },
} as unknown as ThemeConfig;

// Stateful parent, like LibraryDock: onChangeTheme feeds the draft back as the prop so
// the modal re-renders on every edit.
function Harness({ onChangeTheme }: { onChangeTheme: (t: ThemeConfig) => void }) {
  const [theme, setTheme] = useState<ThemeConfig>(editedTheme);
  return (
    <ThemeEditorModal
      theme={theme}
      kind="song"
      media={[]}
      libraryPath=""
      onChangeTheme={(t) => {
        onChangeTheme(t);
        setTheme(t);
      }}
      onChangeKind={() => {}}
      onClose={() => {}}
      onSave={() => {}}
    />
  );
}

describe("B53b: theme editor Reset to Defaults (fix-list item 7)", () => {
  it("restores the selected item type's rule to the factory defaults before save", async () => {
    const onChangeTheme = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<Harness onChangeTheme={onChangeTheme} />);
    });
    expect(document.body.textContent).toContain("Margin Top (15%)");
    const reset = Array.from(container.querySelectorAll("button")).find(
      (b) => (b.textContent || "").trim() === "Reset to Defaults"
    );
    expect(reset).toBeTruthy();
    await act(async () => {
      reset!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    // the draft is back to factory defaults for the selected item type
    expect(document.body.textContent).toContain("Margin Top (6.5%)");
    expect(onChangeTheme).toHaveBeenCalledTimes(1);
    const next = onChangeTheme.mock.calls[0][0] as ThemeConfig;
    expect(next.song.marginTopPct).toBeUndefined();
    expect(next.song.textColor).toBe(JEWEL_CITY_ROYAL_THEME.song.textColor);
    // other item types and the shared background are untouched
    expect(next.scripture).toBe(editedTheme.scripture);
    expect(next.background).toBe(editedTheme.background);
    await act(async () => root.unmount());
  });
});
