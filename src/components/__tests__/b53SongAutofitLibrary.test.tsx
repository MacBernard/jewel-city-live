/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { EasyWorshipEditorModal } from "../EasyWorshipEditorModal";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const songMaster = {
  id: "song-1",
  title: "Amazing Grace",
  author: "John Newton",
  copyright: "",
  tags: [],
  // B53: the master persists its own auto-fit and per-item style override
  autoFit: false,
  styleOverride: { marginTopPct: 2 },
  sections: [
    { id: "s-v1", label: "Verse 1", lines: "Amazing grace how sweet the sound" },
  ],
} as any;

const plainMaster = {
  id: "song-1",
  title: "Amazing Grace",
  author: "",
  sections: [
    { id: "s-v1", label: "Verse 1", lines: "Amazing grace how sweet the sound" },
  ],
} as any;

function mountModal(overrides: Record<string, unknown>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const savedSongs: unknown[] = [];
  const savedItems: unknown[] = [];
  const base = {
    open: true,
    mode: "song",
    editingItem: null,
    songs: [songMaster],
    media: [],
    themes: [],
    themeAssignments: {},
    libraryPath: null,
    defaultTranslation: "KJV",
    activeSchedule: null,
    onClose: () => {},
    onSaveScheduleItem: (item: unknown) => {
      savedItems.push(item);
    },
    onSaveSongToLibrary: (song: unknown) => {
      savedSongs.push(song);
    },
    onAddMediaAssets: () => {},
    onCreateSchedule: () => {},
  };
  act(() => {
    root.render(React.createElement(EasyWorshipEditorModal, { ...base, ...overrides } as any));
  });
  const helpers = {
    unmount: () => act(() => root.unmount()),
    savedSongs,
    savedItems,
    autoFitButton: (): HTMLButtonElement | null => {
      const buttons = Array.from(container.querySelectorAll("button"));
      const btn = buttons.find((b) => (b.textContent || "").includes("Auto-fit:"));
      return btn ?? null;
    },
    marginInput: (side: string): HTMLInputElement | null => {
      const labels = Array.from(container.querySelectorAll("label"));
      const label = labels.find((l) => (l.textContent || "").startsWith(`Margin ${side} (`));
      if (!label) return null;
      return label.querySelector('input[type="range"]');
    },
    clickSaveButton: (exactText: string) => {
      const buttons = Array.from(container.querySelectorAll("button"));
      const btn = buttons.find((b) => (b.textContent || "").trim() === exactText);
      expect(btn).not.toBeNull();
      act(() => {
        btn!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    },
    setRange: (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )!.set!;
      act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
  };
  return helpers;
}

describe("B53 song auto-fit persistence + margin controls", () => {
  it("reopening a library song whose master has auto-fit off shows Auto-fit OFF (master fallback)", () => {
    // editingItem carries no autoFit, like a pre-B53 opener payload: the modal must
    // fall back to the master Song's own autoFit before showing the toggle.
    const m = mountModal({
      mode: "song",
      editingItem: { id: "item-song-master-song-1", kind: "song", title: "Amazing Grace", songId: "song-1" },
      editScope: "library",
    });
    const btn = m.autoFitButton();
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toContain("OFF");
    m.unmount();
  });

  it("an editingItem that itself carries autoFit:false also shows Auto-fit OFF", () => {
    const m = mountModal({
      mode: "song",
      editingItem: {
        id: "item-9",
        kind: "song",
        title: "Amazing Grace",
        songId: "song-1",
        autoFit: false,
      },
      editScope: "schedule",
    });
    expect(m.autoFitButton()!.textContent).toContain("OFF");
    m.unmount();
  });

  it("saving a library song edit persists autoFit and the item style override on the master", () => {
    const m = mountModal({
      mode: "song",
      editingItem: { id: "item-song-master-song-1", kind: "song", title: "Amazing Grace", songId: "song-1" },
      editScope: "library",
    });
    const top = m.marginInput("Top");
    expect(top).not.toBeNull();
    m.setRange(top!, "4");
    m.clickSaveButton("Save to Library");
    expect(m.savedSongs.length).toBe(1);
    const saved = m.savedSongs[0] as any;
    expect(saved.autoFit).toBe(false);
    expect(saved.styleOverride).toBeDefined();
    expect(saved.styleOverride.marginTopPct).toBe(4);
    m.unmount();
  });

  it("saving a schedule song edit carries margins on the schedule item without touching the master", () => {
    const m = mountModal({
      mode: "song",
      editingItem: { id: "item-9", kind: "song", title: "Amazing Grace", songId: "song-1" },
      editScope: "schedule",
    });
    const left = m.marginInput("Left");
    expect(left).not.toBeNull();
    m.setRange(left!, "12");
    m.clickSaveButton("Save Schedule Item");
    expect(m.savedItems.length).toBe(1);
    const item = m.savedItems[0] as any;
    expect(item.styleOverride?.marginLeftPct).toBe(12);
    expect(m.savedSongs.length).toBe(0); // B52: schedule edits stay non-destructive by default
    m.unmount();
  });

  it("a brand-new song keeps auto-fit ON and shows theme default margins", () => {
    const m = mountModal({ mode: "song", editingItem: null });
    expect(m.autoFitButton()!.textContent).toContain("ON");
    const top = m.marginInput("Top");
    expect(top).not.toBeNull();
    m.setRange(top!, "10");
    m.clickSaveButton("Save to Schedule");
    expect(m.savedItems.length).toBe(1);
    const item = m.savedItems[0] as any;
    expect(item.autoFit).toBe(true);
    expect(item.styleOverride?.marginTopPct).toBe(10);
    m.unmount();
  });

  it("a master without auto-fit state still opens with Auto-fit ON", () => {
    const m = mountModal({
      mode: "song",
      songs: [plainMaster],
      editingItem: { id: "item-song-master-song-1", kind: "song", title: "Amazing Grace", songId: "song-1" },
      editScope: "library",
    });
    expect(m.autoFitButton()!.textContent).toContain("ON");
    m.unmount();
  });
});
