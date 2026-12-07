export type PanelColumnId = "schedule" | "workspace" | "monitors";

export interface OperatorLayoutConfig {
  columnOrder: [PanelColumnId, PanelColumnId, PanelColumnId];
  leftWidthPct: number;
  rightWidthPct: number;
  slideGridHeightPct: number;
  libraryPosition: "bottom" | "top";
  monitorOrder: "live_top" | "preview_top";
}

export interface SavedLayoutPreset {
  id: string;
  name: string;
  config: OperatorLayoutConfig;
}

export const DEFAULT_OPERATOR_LAYOUT: OperatorLayoutConfig = {
  columnOrder: ["schedule", "workspace", "monitors"],
  leftWidthPct: 23,
  rightWidthPct: 27,
  slideGridHeightPct: 46,
  libraryPosition: "bottom",
  monitorOrder: "live_top",
};

export const BUILTIN_LAYOUT_PRESETS: SavedLayoutPreset[] = [
  {
    id: "preset-easyworship",
    name: "EasyWorship Default",
    config: DEFAULT_OPERATOR_LAYOUT,
  },
  {
    id: "preset-monitors-left",
    name: "Monitors Left • Schedule Right",
    config: {
      columnOrder: ["monitors", "workspace", "schedule"],
      leftWidthPct: 27,
      rightWidthPct: 23,
      slideGridHeightPct: 46,
      libraryPosition: "bottom",
      monitorOrder: "live_top",
    },
  },
  {
    id: "preset-preview-first",
    name: "Preview Top • Library Top",
    config: {
      columnOrder: ["schedule", "workspace", "monitors"],
      leftWidthPct: 22,
      rightWidthPct: 28,
      slideGridHeightPct: 50,
      libraryPosition: "top",
      monitorOrder: "preview_top",
    },
  },
];

const ACTIVE_LAYOUT_KEY = "jcl_v1_operator_layout";
const SAVED_LAYOUTS_KEY = "jcl_v1_saved_layouts";

export function clampLayout(cfg: OperatorLayoutConfig): OperatorLayoutConfig {
  return {
    ...cfg,
    leftWidthPct: Math.max(15, Math.min(38, Math.round(cfg.leftWidthPct))),
    rightWidthPct: Math.max(18, Math.min(42, Math.round(cfg.rightWidthPct))),
    slideGridHeightPct: Math.max(25, Math.min(72, Math.round(cfg.slideGridHeightPct))),
  };
}

export function loadOperatorLayout(): OperatorLayoutConfig {
  try {
    const raw = localStorage.getItem(ACTIVE_LAYOUT_KEY);
    if (!raw) return { ...DEFAULT_OPERATOR_LAYOUT };
    const parsed = JSON.parse(raw) as Partial<OperatorLayoutConfig>;
    return clampLayout({
      ...DEFAULT_OPERATOR_LAYOUT,
      ...parsed,
      columnOrder:
        Array.isArray(parsed.columnOrder) && parsed.columnOrder.length === 3
          ? (parsed.columnOrder as [PanelColumnId, PanelColumnId, PanelColumnId])
          : DEFAULT_OPERATOR_LAYOUT.columnOrder,
    });
  } catch {
    return { ...DEFAULT_OPERATOR_LAYOUT };
  }
}

export function saveOperatorLayout(cfg: OperatorLayoutConfig): void {
  try {
    localStorage.setItem(ACTIVE_LAYOUT_KEY, JSON.stringify(clampLayout(cfg)));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedLayoutPresets(): SavedLayoutPreset[] {
  try {
    const raw = localStorage.getItem(SAVED_LAYOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedLayoutPreset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomLayoutPreset(name: string, config: OperatorLayoutConfig): SavedLayoutPreset[] {
  const existing = loadSavedLayoutPresets();
  const preset: SavedLayoutPreset = {
    id: `layout-${crypto.randomUUID()}`,
    name: name.trim() || `Custom Layout ${existing.length + 1}`,
    config: clampLayout(config),
  };
  const next = [preset, ...existing];
  try {
    localStorage.setItem(SAVED_LAYOUTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteCustomLayoutPreset(id: string): SavedLayoutPreset[] {
  const next = loadSavedLayoutPresets().filter((p) => p.id !== id);
  try {
    localStorage.setItem(SAVED_LAYOUTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
