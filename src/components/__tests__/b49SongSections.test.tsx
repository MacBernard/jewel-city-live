/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { EasyWorshipEditorModal } from "../EasyWorshipEditorModal";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const songMaster = {
  id: "song-1",
  title: "Amazing Grace",
  author: "",
  sections: [
    { id: "s-v1", label: "Verse 1", lines: "Amazing grace how sweet the sound" },
    { id: "s-c1", label: "Chorus", lines: "Praise God praise God" },
  ],
} as any;

const editingItemFactory = (id: string) =>
  ({
    id,
    kind: "song",
    title: "Amazing Grace",
    songId: "song-1",
  }) as any;

function mountModal(overrides: Record<string, unknown>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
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
    onSaveScheduleItem: () => {},
    onSaveSongToLibrary: () => {},
    onAddMediaAssets: () => {},
    onCreateSchedule: () => {},
  };
  const render = (props: Record<string, unknown>) => {
    act(() => {
      root.render(React.createElement(EasyWorshipEditorModal, { ...base, ...props } as any));
    });
  };
  render(overrides);
  return {
    render,
    unmount: () => act(() => root.unmount()),
    clickPlusVerse: () => {
      const btn = Array.from(container.querySelectorAll("button")).find((b) =>
        (b.textContent || "").includes("+ Verse"),
      );
      expect(btn, "+ Verse button rendered").toBeTruthy();
      act(() => {
        btn!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    },
    clickPlusChorus: () => {
      const btn = Array.from(container.querySelectorAll("button")).find((b) =>
        (b.textContent || "").includes("+ Chorus"),
      );
      expect(btn, "+ Chorus button rendered").toBeTruthy();
      act(() => {
        btn!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    },
    sectionCount: () => {
      const head = Array.from(container.querySelectorAll("*")).find((el) =>
        /^Song Sections \(/.test((el.textContent || "").trim()) && el.children.length === 0,
      );
      const m = head ? (head.textContent || "").match(/Song Sections \((\d+)\)/) : null;
      if (m) return Number(m[1]);
      // fallback: count tab buttons labelled like "3. Verse 2"
      return container.querySelectorAll("button").length;
    },
    tabLabels: () =>
      Array.from(container.querySelectorAll("button"))
        .map((b) => (b.textContent || "").trim())
        .filter((t) => /^(1|2|3|4|5)\d?\./.test(t)),
  };
}

describe("B49 +Verse/+Chorus add stability", () => {
  it("create-new: added section survives parent re-renders", () => {
    const m = mountModal({ mode: "song", editingItem: null });
    expect(m.tabLabels().length).toBe(2);
    act(() => m.clickPlusVerse());
    expect(m.tabLabels().length).toBe(3);
    // simulate OperatorDeck re-rendering every second (Listen intervals):
    for (let i = 0; i < 3; i++) {
      m.render({ activeSchedule: { id: `sched-${i}`, items: [] } as any });
    }
    expect(m.tabLabels().length).toBe(3);
    act(() => m.clickPlusChorus());
    expect(m.tabLabels().length).toBe(4);
    m.render({ activeSchedule: { id: "sched-4", items: [] } as any });
    expect(m.tabLabels().length).toBe(4);
    m.unmount();
  });

  it("edit-song: regenerating the synthetic editingItem id resets the form (bug repro)", () => {
    const m = mountModal({ mode: "song", editingItem: editingItemFactory("item-first") });
    expect(m.tabLabels().length).toBe(2);
    act(() => m.clickPlusVerse());
    expect(m.tabLabels().length).toBe(3);
    // OperatorDeck renders a NEW random id on every render:
    m.render({ editingItem: editingItemFactory("item-second-render") });
    expect(m.tabLabels().length).toBe(2); // undone!
    m.unmount();
  });

  it("edit-song: STABLE id keeps the added section across re-renders", () => {
    const m = mountModal({ mode: "song", editingItem: editingItemFactory("item-song-master-song-1") });
    act(() => m.clickPlusVerse());
    expect(m.tabLabels().length).toBe(3);
    m.render({ editingItem: editingItemFactory("item-song-master-song-1") });
    expect(m.tabLabels().length).toBe(3);
    m.unmount();
  });
});
