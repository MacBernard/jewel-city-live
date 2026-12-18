import React from "react";
import { MediaAsset, ThemeConfig, ThemeStyleRule } from "../types/domain";
import { resolveMediaAssetUrl } from "../lib/mediaLibrary";
import { JEWEL_CITY_ROYAL_THEME } from "../lib/storage";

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
  /** Media library assets, for image/video theme backgrounds. */
  media?: MediaAsset[];
  /** Active Data Library folder path, to resolve media URLs. */
  libraryPath?: string | null;
  onChangeTheme: (next: ThemeConfig) => void;
  onChangeKind: (k: ThemeEditorKind) => void;
  onClose: () => void;
  onSave: (theme: ThemeConfig) => void;
}

/** B43: one grouped settings card inside the Edit Theme modal. */
const SectionCard: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <section className="space-y-2.5 rounded-xl border border-neutral-800 bg-neutral-950/70 p-3">
    <div>
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-200">{title}</h3>
      {hint && <p className="text-[10px] text-neutral-500">{hint}</p>}
    </div>
    {children}
  </section>
);

/**
 * EasyWorship-style "Edit Theme" popup (B30): every formatting option per item
 * type with a live preview of a sample slide.
 */
export const ThemeEditorModal: React.FC<ThemeEditorModalProps> = ({
  theme,
  kind,
  media = [],
  libraryPath = null,
  onChangeTheme,
  onChangeKind,
  onClose,
  onSave,
}) => {
  const rule = theme[kind];

  const updateRule = (patch: Partial<ThemeStyleRule>) =>
    onChangeTheme({ ...theme, [kind]: { ...theme[kind], ...patch } });

  const kindLabel = {
    scripture: "Scriptures",
    song: "Songs",
    slide: "Slides",
    announcement: "Announcements",
  }[kind];

  const updateBackground = (patch: Partial<ThemeConfig["background"]>) =>
    onChangeTheme({ ...theme, background: { ...theme.background, ...patch } });

  const scale = 0.2;
  const bg = theme.background;
  const bgIsMedia = bg.kind === "image" || bg.kind === "video";
  const previewBgStyle: React.CSSProperties =
    bg.kind === "gradient"
      ? {
          background: `linear-gradient(${bg.angleDeg ?? 160}deg, ${bg.colorStart}, ${
            bg.colorEnd ?? bg.colorStart
          })`,
        }
      : { backgroundColor: bg.colorStart };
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
        className="flex max-h-[88vh] w-full max-w-[1020px] overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left rail: theme identity + item type */}
        <div className="flex w-[215px] shrink-0 flex-col gap-3 border-r border-neutral-800 bg-neutral-950 p-4">
          <div>
            <h2 className="text-sm font-bold text-neutral-100">Edit Theme</h2>
            <button
              type="button"
              onClick={onClose}
              className="mt-1 rounded-md border border-neutral-800 px-2.5 py-1 text-[11px] text-neutral-300 hover:border-neutral-600 hover:bg-neutral-900 hover:text-white"
            >
              Close
            </button>
          </div>

          <label className="flex flex-col gap-0.5">
            <span className="text-[10px] text-neutral-400">Theme name</span>
            <input
              value={theme.name}
              onChange={(e) => onChangeTheme({ ...theme, name: e.target.value })}
              placeholder="Theme name"
              className="w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-200"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Styles for
            </span>
            {(["scripture", "song", "slide", "announcement"] as const).map((k) => {
              const desc: Record<ThemeEditorKind, string> = {
                scripture: "Bible & scripture readings",
                song: "Worship song lyrics",
                slide: "Presentations & custom slides",
                announcement: "Announcement loops",
              };
              const active = kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => onChangeKind(k)}
                  className={`block w-full rounded-lg border px-2.5 py-2 text-left transition ${
                    active
                      ? "border-blue-500 bg-blue-600/20"
                      : "border-neutral-800 bg-neutral-900 hover:border-neutral-600"
                  }`}
                >
                  <div className={`text-[11px] font-bold capitalize ${active ? "text-white" : "text-neutral-300"}`}>
                    {k}
                  </div>
                  <div className="text-[10px] text-neutral-500">{desc[k]}</div>
                </button>
              );
            })}
          </div>

          <p className="mt-auto rounded-lg border border-neutral-800 bg-neutral-900/60 p-2 text-[10px] leading-relaxed text-neutral-500">
            The background is shared by every item type in this theme. Text, layout, footer and
            transition settings apply only to the selected item type.
          </p>
        </div>

        {/* Middle: grouped settings */}
        <div className="min-w-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
            <SectionCard title="Background" hint="Shared by every item type in this theme">

              <div className="grid grid-cols-2 gap-1.5">
                {([
                  ["solid", "Solid", "One flat colour"],
                  ["gradient", "Gradient", "Two colours, angled"],
                  ["image", "Image", "Picture behind the text"],
                  ["video", "Video", "Looping muted clip"],
                ] as const).map(([bk, lab, desc]) => (
                  <button
                    key={bk}
                    type="button"
                    onClick={() => updateBackground({ kind: bk })}
                    className={`rounded-lg border p-2 text-left transition ${
                      bg.kind === bk
                        ? "border-blue-500 bg-blue-600/20"
                        : "border-neutral-800 bg-neutral-900 hover:border-neutral-600"
                    }`}
                  >
                    <div className={`text-[11px] font-bold ${bg.kind === bk ? "text-white" : "text-neutral-300"}`}>
                      {lab}
                    </div>
                    <div className="text-[10px] text-neutral-500">{desc}</div>
                  </button>
                ))}
              </div>


          {bgIsMedia && (
            <div className="space-y-1.5 rounded-md border border-neutral-800 bg-neutral-950/60 p-2">
              <label className="flex flex-col gap-0.5">
                <span className={label}>
                  {bg.kind === "image" ? "Background Image (Media library)" : "Background Video (Media library)"}
                </span>
                <select
                  value={
                    media.find(
                      (m) =>
                        (bg.kind === "image" ? m.kind === "image" : m.kind === "video") &&
                        resolveMediaAssetUrl(m, libraryPath) === (bg.mediaSrc ?? "")
                    )?.id ?? ""
                  }
                  onChange={(e) => {
                    const asset = media.find((m) => m.id === e.target.value);
                    if (asset) updateBackground({ mediaSrc: resolveMediaAssetUrl(asset, libraryPath) });
                  }}
                  className={inputCls}
                >
                  <option value="">
                    {media.length === 0
                      ? "Media library is empty"
                      : media.some((m) => (bg.kind === "image" ? m.kind === "image" : m.kind === "video"))
                      ? "Choose from media library…"
                      : `No ${bg.kind} items in the media library`}
                  </option>
                  {media
                    .filter((m) => (bg.kind === "image" ? m.kind === "image" : m.kind === "video"))
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <input
                value={bg.mediaSrc ?? ""}
                onChange={(e) => updateBackground({ mediaSrc: e.target.value.trim() })}
                placeholder="…or paste a URL or file path"
                className={inputCls}
              />
              {bg.kind === "video" && bg.mediaSrc && (
                <span className="text-[10px] leading-tight text-neutral-500">
                  The video plays muted and loops on the live output.
                </span>
              )}
            </div>
          )}

          <label className="flex flex-col gap-0.5">
            <span className={label}>Background Dim ({Math.round(bg.scrimOpacity * 100)}%)</span>
            <input
              type="range"
              min={0}
              max={85}
              value={Math.round(bg.scrimOpacity * 100)}
              onChange={(e) => updateBackground({ scrimOpacity: Number(e.target.value) / 100 })}
            />
          </label>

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
            {bg.kind === "gradient" && (
              <label className="flex flex-col gap-0.5">
                <span className={label}>Background End</span>
                <input
                  type="color"
                  value={bg.colorEnd ?? "#1B050B"}
                  onChange={(e) => updateBackground({ colorEnd: e.target.value })}
                  className="h-7 w-full cursor-pointer rounded bg-transparent"
                />
              </label>
            )}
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
            </SectionCard>

            <SectionCard title="Text">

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
            </SectionCard>

            <SectionCard title="Layout & Footer">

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
            <label className="flex flex-col gap-0.5">
              <span className={label}>Title placement</span>
              <select
                value={rule.headingPlacement ?? "top"}
                onChange={(e) =>
                  updateRule({ headingPlacement: e.target.value as ThemeStyleRule["headingPlacement"] })
                }
                className={inputCls}
              >
                <option value="top">Above body</option>
                <option value="bottom">Below body</option>
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>Footer placement</span>
              <select
                value={rule.footerPlacement ?? "bottom"}
                onChange={(e) =>
                  updateRule({ footerPlacement: e.target.value as ThemeStyleRule["footerPlacement"] })
                }
                className={inputCls}
              >
                <option value="bottom">Below body</option>
                <option value="top">Above body</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className={label}>Footer</span>
              <select
                value={rule.footerMode ?? "default"}
                onChange={(e) =>
                  updateRule({ footerMode: e.target.value as ThemeStyleRule["footerMode"] })
                }
                className={inputCls}
              >
                <option value="default">Default (each item's own line)</option>
                <option value="none">No footer</option>
                <option value="custom">Custom text</option>
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>
                {(rule.footerMode ?? "default") === "custom" ? "Footer Text" : "Footer Text (custom only)"}
              </span>
              <input
                value={rule.footerText ?? ""}
                onChange={(e) => updateRule({ footerText: e.target.value })}
                placeholder={
                  (rule.footerMode ?? "default") === "custom"
                    ? "Shown at the bottom of every slide"
                    : "Only used when Footer is Custom"
                }
                disabled={(rule.footerMode ?? "default") !== "custom"}
                className={inputCls}
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className={label}>Margin Top ({rule.marginTopPct ?? 6.5}%)</span>
              <input
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={rule.marginTopPct ?? 6.5}
                onChange={(e) => updateRule({ marginTopPct: Number(e.target.value) })}
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>Margin Bottom ({rule.marginBottomPct ?? 6.5}%)</span>
              <input
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={rule.marginBottomPct ?? 6.5}
                onChange={(e) => updateRule({ marginBottomPct: Number(e.target.value) })}
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>Side Margins ({rule.marginXPct ?? 8}%)</span>
              <input
                type="range"
                min={0}
                max={18}
                step={0.5}
                value={rule.marginXPct ?? 8}
                onChange={(e) => updateRule({ marginXPct: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateRule({ autoFit: rule.autoFit === false })}
              className={toggle(rule.autoFit !== false)}
            >
              Auto-Resize to Fit
            </button>
            <span className="text-[10px] leading-tight text-neutral-500">
              On: long slides shrink to fit, short ones grow to fill. Off: fixed font size.
            </span>
          </div>
            </SectionCard>

            <SectionCard title="Transition">

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex flex-col gap-0.5">
              <span className={label}>Slide Transition</span>
              <select
                className={inputCls}
                value={rule.transition ?? "fade"}
                onChange={(e) => updateRule({ transition: e.target.value as ThemeStyleRule["transition"] })}
              >
                <option value="fade">Fade (smooth)</option>
                <option value="none">None (instant cut)</option>
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className={label}>
                {(rule.transition ?? "fade") === "fade"
                  ? `Fade Duration (${rule.transitionMs ?? 220}ms)`
                  : "Fade Duration (fade only)"}
              </span>
              <input
                type="range"
                min={80}
                max={1200}
                step={20}
                disabled={(rule.transition ?? "fade") === "none"}
                value={rule.transitionMs ?? 220}
                onChange={(e) => updateRule({ transitionMs: Number(e.target.value) })}
              />
            </label>
          </div>
            </SectionCard>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                onChangeTheme({ ...theme, [kind]: { ...JEWEL_CITY_ROYAL_THEME[kind] } })
              }
              title={`Restore the built-in default ${kindLabel} settings (saved when you press Save Theme)`}
              className="rounded-lg border border-neutral-700 px-3 py-1.5 text-[11px] text-neutral-200 hover:bg-neutral-800"
            >
              Reset to Defaults
            </button>
            <div className="flex items-center gap-2">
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
        </div>

        {/* Live preview */}
        <div className="w-[300px] shrink-0 space-y-2 border-l border-neutral-800 bg-neutral-950 p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            Live preview · {kind}
          </span>
          <div
            className="relative aspect-video w-full overflow-hidden rounded-lg border border-neutral-700"
            style={previewBgStyle}
          >
            {bg.kind === "image" && bg.mediaSrc && (
              <img
                src={bg.mediaSrc}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            {bg.kind === "video" && bg.mediaSrc && (
              <video
                src={bg.mediaSrc}
                autoPlay
                loop
                muted
                playsInline
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            <div
              className="absolute inset-0 flex flex-col"
              style={{
                justifyContent: previewJustify,
                paddingTop: `${rule.marginTopPct ?? 6.5}%`,
                paddingBottom: `${rule.marginBottomPct ?? 6.5}%`,
                paddingLeft: `${rule.marginXPct ?? 8}%`,
                paddingRight: `${rule.marginXPct ?? 8}%`,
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
              {(() => {
                const fm = rule.footerMode ?? "default";
                const ftxt =
                  fm === "custom"
                    ? rule.footerText?.trim() || "Custom footer"
                    : fm === "none"
                    ? ""
                    : "Mark 8:36 (KJV)";
                if (!ftxt) return null;
                return (
                  <div
                    className="mt-1 font-medium opacity-90"
                    style={{ fontSize: Math.max(6, Math.round(22 * scale)), color: rule.accentColor }}
                  >
                    {ftxt}
                  </div>
                );
              })()}
            </div>
          </div>
          <p className="text-[10px] leading-relaxed text-neutral-500">
            This is how the {kind} slides will project with these settings. Background colours, images
            or videos apply to every item type in this theme.
          </p>
        </div>
      </div>
    </div>
  );
};
