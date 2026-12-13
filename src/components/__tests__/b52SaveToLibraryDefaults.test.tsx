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
  ],
} as any;

const deckSlides = [
  { id: "sl-1", heading: "Welcome", body: "Welcome to church", footer: "" },
  { id: "sl-2", heading: "Announcements", body: "Youth programme Friday", footer: "" },
];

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
  act(() => {
    root.render(React.createElement(EasyWorshipEditorModal, { ...base, ...overrides } as any));
  });
  return {
    unmount: () => act(() => root.unmount()),
    checkboxFor: (labelText: string): HTMLInputElement | null => {
      const labels = Array.from(container.querySelectorAll("label"));
      const label = labels.find((l) => (l.textContent || "").includes(labelText));
      if (!label) return null;
      return label.querySelector('input[type="checkbox"]');
    },
  };
}

function expectCheckbox(m: ReturnType<typeof mountModal>, text: string, exists: boolean, checked: boolean) {
  const box = m.checkboxFor(text);
  if (!exists) {
    expect(box).toBeNull();
    return;
  }
  expect(box).not.toBeNull();
  expect(box!.checked).toBe(checked);
}

describe("B52 save-to-library defaults", () => {
  it("a brand-new song starts checked", () => {
    const m = mountModal({ mode: "song", editingItem: null });
    expectCheckbox(m, "Save to master Song Library", true, true);
    m.unmount();
  });

  it("editing a song from the schedule starts unchecked (non-destructive)", () => {
    const m = mountModal({
      mode: "song",
      editingItem: { id: "item-9", kind: "song", title: "Amazing Grace", songId: "song-1" },
      editScope: "schedule",
    });
    expectCheckbox(m, "Also update master Song Library", true, false);
    m.unmount();
  });

  it("editing a song from the main library starts checked", () => {
    const m = mountModal({
      mode: "song",
      editingItem: { id: "item-song-master-song-1", kind: "song", title: "Amazing Grace", songId: "song-1" },
      editScope: "library",
    });
    expectCheckbox(m, "Save changes to Song Library", true, true);
    m.unmount();
  });

  it("editing a presentation from the schedule shows the library-sync box unchecked", () => {
    const m = mountModal({
      mode: "presentation",
      editingItem: {
        id: "item-10",
        kind: "slide",
        title: "Youth Programme",
        deckId: "deck-1",
        customSlides: deckSlides,
      },
      editScope: "schedule",
    });
    expectCheckbox(m, "Also update master Presentation Library", true, false);
    m.unmount();
  });

  it("editing a presentation from the library shows no sync box (master save is the point)", () => {
    const m = mountModal({
      mode: "presentation",
      editingItem: {
        id: "deck-1",
        kind: "slide",
        title: "Youth Programme",
        deckId: "deck-1",
        customSlides: deckSlides,
      },
      editScope: "library",
    });
    expectCheckbox(m, "Also update master Presentation Library", false, false);
    m.unmount();
  });
});
