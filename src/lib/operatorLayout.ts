export type PanelColumnId = "schedule" | "workspace" | "monitors";
export type SlideViewMode = "single" | "grid" | "list";

export interface OperatorLayoutConfig {
  columnOrder: [PanelColumnId, PanelColumnId, PanelColumnId];
  leftWidthPct: number;
  rightWidthPct: number;
  slideGridHeightPct: number;
  /** Vertical split (%) in left column: Service Schedule on top, Detected Verses history below. */
  leftScheduleHeightPct: number;
  /** Vertical split (%) in right column: LIVE OUTPUT on top, LIVE TRANSCRIPTION below. */
  rightLiveHeightPct: number;
  libraryPosition: "bottom" | "top";
  /** EasyWorship-style view mode remembered per operator for Center Preview. */
  previewViewMode: SlideViewMode;
  /** EasyWorship-style view mode remembered per operator for Right LIVE OUTPUT. */
  liveViewMode: SlideViewMode;
  /** @deprecated Kept optional for backwards compatibility with older saved presets. */
  monitorOrder?: "live_top" | "preview_top";
}

export interface SavedLayoutPreset {
  id: string;
  name: string;
  config: OperatorLayoutConfig;
}

export const DEFAULT_OPERATOR_LAYOUT: OperatorLayoutConfig = {
  columnOrder: ["schedule", "workspace", "monitors"],
  leftWidthPct: 22,
  rightWidthPct: 29,
  slideGridHeightPct: 46,
  leftScheduleHeightPct: 58,
  rightLiveHeightPct: 50,
  libraryPosition: "bottom",
  previewViewMode: "grid",
  liveViewMode: "single",
};

export const BUILTIN_LAYOUT_PRESETS: SavedLayoutPreset[] = [
  {
    id: "preset-easyworship",
    name: "EasyWorship Default",
    config: DEFAULT_OPERATOR_LAYOUT,
  },
  {
    id: "preset-monitors-left",
    name: "Live Left • Schedule Right",
    config: {
      columnOrder: ["monitors", "workspace", "schedule"],
      leftWidthPct: 29,
      rightWidthPct: 22,
      slideGridHeightPct: 46,
      leftScheduleHeightPct: 58,
      rightLiveHeightPct: 50,
      libraryPosition: "bottom",
      previewViewMode: "grid",
      liveViewMode: "single",
    },
  },
  {
    id: "preset-sermon-focus",
    name: "Sermon Focus (Large Transcription)",
    config: {
      columnOrder: ["schedule", "workspace", "monitors"],
      leftWidthPct: 20,
      rightWidthPct: 33,
      slideGridHeightPct: 44,
      leftScheduleHeightPct: 55,
      rightLiveHeightPct: 40,
      libraryPosition: "bottom",
      previewViewMode: "single",
      liveViewMode: "single",
    },
  },
];

const ACTIVE_LAYOUT_KEY = "jcl_v1_operator_layout";
const SAVED_LAYOUTS_KEY = "jcl_v1_saved_layouts";

const VALID_VIEW_MODES: SlideViewMode[] = ["single", "grid", "list"];

export function clampLayout(cfg: OperatorLayoutConfig): OperatorLayoutConfig {
  return {
    ...cfg,
    leftWidthPct: Math.max(15, Math.min(38, Math.round(cfg.leftWidthPct))),
    rightWidthPct: Math.max(18, Math.min(42, Math.round(cfg.rightWidthPct))),
    slideGridHeightPct: Math.max(25, Math.min(72, Math.round(cfg.slideGridHeightPct))),
    leftScheduleHeightPct: Math.max(28, Math.min(78, Math.round(cfg.leftScheduleHeightPct ?? 58))),
    rightLiveHeightPct: Math.max(26, Math.min(76, Math.round(cfg.rightLiveHeightPct ?? 50))),
    previewViewMode: VALID_VIEW_MODES.includes(cfg.previewViewMode)
      ? cfg.previewViewMode
      : "grid",
    liveViewMode: VALID_VIEW_MODES.includes(cfg.liveViewMode) ? cfg.liveViewMode : "single",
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
