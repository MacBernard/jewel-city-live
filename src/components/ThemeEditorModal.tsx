import React from "react";
import { ThemeConfig, ThemeStyleRule } from "../types/domain";

export type ThemeEditorKind = "scripture" | "song" | "slide" | "announcement";

export const THEME_FONT_OPTIONS: { value: string; label: string }[] = [
  { value: "'Segoe UI', Inter, system-ui, sans-serif", label: "Modern Sans" },
  { value: "'Arial Black', Arial, sans-serif", label: "Arial Black" },
  { value: "Arial, Helvetica, sans-serif", label: "Arial" },
  { value: "Calibri, 'Segoe UI', sans-serif", label: "Calibri" },
  { value: "Cambria, Georgia, serif", label: "Cambria" },
  { value: "Candara, 'Segoe UI', sans-serif", label: "Candara" },
  { value: "Constantia, Georgia, serif", label: "Constantia" },
  { value: "Corbel, 'Segoe UI', sans-serif", label: "Corbel" },
  { value: "Georgia, 'Times New Roman', serif", label: "Classic Serif (Georgia)" },
  { value: "Impact, 'Arial Black', sans-serif", label: "Impact" },
  { value: "'Segoe UI Semibold', 'Segoe UI', sans-serif", label: "Segoe UI Semibold" },
  { value: "'Segoe UI Black', 'Segoe UI', sans-serif", label: "Segoe UI Black" },
  { value: "Tahoma, Verdana, sans-serif", label: "Tahoma" },
  { value: "'Times New Roman', Times, serif", label: "Times New Roman" },
  { value: "'Trebuchet MS', Verdana, sans-serif", label: "Clean Sanctuary (Trebuchet)" },
  { value: "Verdana, Geneva, sans-serif", label: "Verdana" },
];

interface ThemeEditorModalProps {
  theme: ThemeConfig;
  kind: ThemeEditorKind;
  onChangeTheme: (next: ThemeConfig) => void;
  onChangeKind: (k: ThemeEditorKind) => void;
  onClose: () => void;
  onSave: (theme: ThemeConfig) => void;
}

/**
 * EasyWorship-style "Edit Theme" popup (B30): every formatting option per item
 * type with a live preview of a sample slide.
 */
export const ThemeEditorModal: React.FC<ThemeEditorModalProps> = ({
  theme,
  kind,
  onChangeTheme,
  onChangeKind,
  onClose,
  onSave,
}) => {
  const rule = theme[kind];

  const updateRule = (patch: Partial<ThemeStyleRule>) =>
    onChangeTheme({ ...theme, [kind]: { ...theme[kind], ...patch } });

  const updateBackground = (patch: Partial<ThemeConfig["background"]>) =>
    onChangeTheme({ ...theme, background: { ...theme.background, ...patch } });

  const scale = 0.2;
  const previewBg =
    theme.background.kind === "gradient"
      ? `linear-gradient(${theme.background.angleDeg ?? 160}deg, ${theme.background.colorStart}, ${
          theme.background.colorEnd ?? theme.background.colorStart
        })`
      : theme.background.colorStart;
  const previewJustify =
    rule.verticalAlign === "top" ? "flex-start" : rule.verticalAlign === "bottom" ? "flex-end" : "center";

  const label = "text-[10px] text-neutral-400";
  const inputCls =
    "w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-200";
  const toggle = (active: boolean) =>
    `rounded border px-2 py-1 text-[10px] font-bold ${
      active
        ? "border-blue-500 bg-blue-600/40 text-white"
        : "border-neutral-800 bg-neutral-950 text-neutral-400 hover:text-neutral-200"
    }`;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div
        className="flex max-h-[88vh] w-full max-w-[880px] overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Controls */}
        <div className="min-w-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-neutral-100">Edit Theme</h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-neutral-800 px-2 py-1 text-[11px] text-neutral-400 hover:text-neutral-200"
            >
              Close
            </button>
          </div>

          <input
            value={theme.name}
            onChange={(e) => onChangeTheme({ ...theme, name: e.target.value })}
            placeholder="Theme name"
            className={inputCls}
          />

          <div className="flex items-center gap-0.5 rounded-md border border-neutral-800 bg-neutral-950 p-0.5">
            {(["scripture", "song", "slide", "announcement"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onChangeKind(k)}
                className={`flex-1 rounded px-2 py-1 text-[10px] font-bold capitalize ${
                  kind === k ? "bg-blue-600 text-white" : "text-neutral-400 hover:text-white"
                }`}
              >
                {k}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className={label}>Background Start</span>
              <input
                type="color"
                value={theme.background.colorStart}
                onChange={(e) => updateBackground({ colorStart: e.target.value })}
                className="h-7 w-full cursor-pointer rounded bg-transparent"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>Background End</span>
              <input
                type="color"
                value={theme.background.colorEnd ?? "#1B050B"}
                onChange={(e) => updateBackground({ colorEnd: e.target.value })}
                className="h-7 w-full cursor-pointer rounded bg-transparent"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={`${label} capitalize`}>{kind} Text Colour</span>
              <input
                type="color"
                value={rule.textColor}
                onChange={(e) => updateRule({ textColor: e.target.value })}
                className="h-7 w-full cursor-pointer rounded bg-transparent"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={`${label} capitalize`}>{kind} Accent Colour</span>
              <input
                type="color"
                value={rule.accentColor}
                onChange={(e) => updateRule({ accentColor: e.target.value })}
                className="h-7 w-full cursor-pointer rounded bg-transparent"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className={label}>Font Family</span>
              <select
                value={rule.fontFamily}
                onChange={(e) => updateRule({ fontFamily: e.target.value })}
                className={inputCls}
              >
                {THEME_FONT_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>Size ({rule.fontSizePx}px)</span>
              <input
                type="range"
                min={28}
                max={96}
                value={rule.fontSizePx}
                onChange={(e) => updateRule({ fontSizePx: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className={label}>Alignment</span>
              <select
                value={rule.align}
                onChange={(e) => updateRule({ align: e.target.value as ThemeStyleRule["align"] })}
                className={inputCls}
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
                <option value="justify">Justified</option>
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>Position</span>
              <select
                value={rule.verticalAlign}
                onChange={(e) =>
                  updateRule({ verticalAlign: e.target.value as ThemeStyleRule["verticalAlign"] })
                }
                className={inputCls}
              >
                <option value="top">Top</option>
                <option value="center">Middle</option>
                <option value="bottom">Bottom</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => updateRule({ fontWeight: rule.fontWeight >= 700 ? 400 : 700 })}
              className={toggle(rule.fontWeight >= 700)}
            >
              Bold
            </button>
            <button
              type="button"
              onClick={() => updateRule({ italic: !rule.italic })}
              className={toggle(Boolean(rule.italic))}
            >
              Italic
            </button>
            <button
              type="button"
              onClick={() => updateRule({ underline: !rule.underline })}
              className={toggle(Boolean(rule.underline))}
            >
              Underline
            </button>
            <button
              type="button"
              onClick={() => updateRule({ textShadow: !rule.textShadow })}
              className={toggle(rule.textShadow)}
            >
              Text Shadow
            </button>
            <button
              type="button"
              onClick={() => updateRule({ uppercaseTitle: !rule.uppercaseTitle })}
              className={toggle(Boolean(rule.uppercaseTitle))}
            >
              UPPERCASE Title
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-neutral-800 px-3 py-1.5 text-[11px] text-neutral-300 hover:bg-neutral-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSave(theme)}
              className="rounded-lg border border-blue-500/60 bg-blue-600 px-4 py-1.5 text-[11px] font-bold text-white hover:bg-blue-500"
            >
              Save Theme
            </button>
          </div>
        </div>

        {/* Live preview */}
        <div className="w-[300px] shrink-0 space-y-2 border-l border-neutral-800 bg-neutral-950 p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            Live preview · {kind}
          </span>
          <div
            className="relative aspect-video w-full overflow-hidden rounded-lg border border-neutral-700"
            style={{ background: previewBg }}
          >
            <div
              className="absolute inset-0 flex flex-col px-[8%] py-[7%]"
              style={{
                justifyContent: previewJustify,
                textAlign: rule.align === "justify" ? "justify" : rule.align,
                fontFamily: rule.fontFamily,
                color: rule.textColor,
              }}
            >
              <div
                className="mb-1 font-semibold tracking-wider"
                style={{
                  fontSize: Math.max(7, Math.round(34 * scale)),
                  color: rule.accentColor,
                  textTransform: rule.uppercaseTitle ? "uppercase" : undefined,
                  textShadow: rule.textShadow ? "0 2px 12px rgba(0,0,0,0.65)" : undefined,
                }}
              >
                Mark 8:36 (KJV)
              </div>
              <div
                className="whitespace-pre-line leading-[1.35]"
                style={{
                  fontSize: Math.max(8, Math.round(rule.fontSizePx * scale)),
                  fontWeight: rule.fontWeight,
                  fontStyle: rule.italic ? "italic" : undefined,
                  textDecoration: rule.underline ? "underline" : undefined,
                  textShadow: rule.textShadow ? "0 3px 18px rgba(0,0,0,0.75)" : undefined,
                }}
              >
                For what shall it profit a man, if he shall gain the whole world, and lose his own
                soul?
              </div>
              <div
                className="mt-1 font-medium opacity-90"
                style={{ fontSize: Math.max(6, Math.round(22 * scale)), color: rule.accentColor }}
              >
                Jewel City Presenter
              </div>
            </div>
          </div>
          <p className="text-[10px] leading-relaxed text-neutral-500">
            This is how the {kind} slides will project with these settings. Background colours apply
            to every item type in this theme.
          </p>
        </div>
      </div>
    </div>
  );
};
