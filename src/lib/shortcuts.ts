export type ShortcutActionId =
  | "nextSlide"
  | "prevSlide"
  | "goLive"
  | "blackScreen"
  | "clearText"
  | "logoScreen"
  | "mainOutput"
  | "stageOutput"
  | "quickJump"
  | "scriptureQuickFind"
  | "switchTranslation"
  | "approveDetection"
  | "dismissDetection";

export type ShortcutMap = Record<ShortcutActionId, string>;

export interface ShortcutMeta {
  id: ShortcutActionId;
  label: string;
  description: string;
}

export const SHORTCUT_META: ShortcutMeta[] = [
  { id: "nextSlide", label: "Next Slide / Verse", description: "Advance to next slide (or next verse when on Scripture)" },
  { id: "prevSlide", label: "Previous Slide / Verse", description: "Step back to previous slide (or previous verse)" },
  { id: "goLive", label: "Preview → Go Live", description: "Send the Preview item directly to Live Output & Stage" },
  { id: "quickJump", label: "Quick Jump Modal", description: "Open Ctrl+K Quick Jump (EasyWorship Quick-Find + songs)" },
  { id: "scriptureQuickFind", label: "Scripture Quick-Find", description: "Focus the EasyWorship Scripture Quick-Find bar" },
  { id: "switchTranslation", label: "Switch Bible Translation", description: "Cycle live scripture across installed translations" },
  { id: "blackScreen", label: "Black Screen", description: "Toggle Main Output black screen" },
  { id: "clearText", label: "Clear Text", description: "Hide text while keeping the theme background" },
  { id: "logoScreen", label: "Church Logo", description: "Toggle Jewel City Church Gombe logo screen" },
  { id: "mainOutput", label: "Open Main Output", description: "Launch fullscreen projector output window" },
  { id: "stageOutput", label: "Open Stage Display", description: "Launch foldback stage display window" },
  { id: "approveDetection", label: "Approve AI Verse", description: "Approve and project an incoming AI scripture detection" },
  { id: "dismissDetection", label: "Dismiss AI Verse", description: "Dismiss an incoming AI scripture detection" },
];

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  nextSlide: "Space",
  prevSlide: "ArrowLeft",
  goLive: "Enter",
  blackScreen: "F1",
  clearText: "F2",
  logoScreen: "F3",
  mainOutput: "F5",
  stageOutput: "F6",
  quickJump: "Ctrl+K",
  scriptureQuickFind: "Shift+T",
  switchTranslation: "T",
  approveDetection: "Y",
  dismissDetection: "N",
};

const STORAGE_KEY = "jcl_v1_shortcuts";

export function loadShortcutMap(): ShortcutMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHORTCUTS };
    return { ...DEFAULT_SHORTCUTS, ...(JSON.parse(raw) as Partial<ShortcutMap>) };
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveShortcutMap(map: ShortcutMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function normalizeKeyName(key: string): string {
  if (key === " ") return "Space";
  if (key.length === 1) return key.toUpperCase();
  return key;
}

/** Converts a browser KeyboardEvent into a canonical shortcut string like "Ctrl+K", "Shift+T", "F1", "Space". */
export function eventToShortcutCombo(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}): string | null {
  const k = e.key;
  if (k === "Control" || k === "Shift" || k === "Alt" || k === "Meta") return null;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(normalizeKeyName(k));
  return parts.join("+");
}

export function matchesShortcut(
  e: {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
  },
  binding: string
): boolean {
  const actual = eventToShortcutCombo(e);
  if (!actual) return false;
  return actual.toLowerCase() === binding.trim().toLowerCase();
}
