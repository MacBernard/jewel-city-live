import { useState } from "react";
import { Bold, Underline } from "lucide-react";

/**
 * Shared selection formatting toolbar (Bold / Underline / Colour / Size) for any rich-text
 * textarea. The caller owns the textarea selection and applies the wrap itself via onFormat.
 */
export function InlineFormatBar({
  onFormat,
}: {
  onFormat: (prefix: string, suffix: string) => void;
}) {
  const [color, setColor] = useState("#F5C542");
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 px-2 py-1">
      <span className="mr-1 text-[10px] font-semibold text-neutral-400">Selection:</span>
      <button
        type="button"
        title="Bold selected words (**text**)"
        onClick={() => onFormat("**", "**")}
        className="flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] font-bold text-neutral-200 hover:border-blue-500"
      >
        <Bold className="h-3 w-3" />
        Bold
      </button>
      <button
        type="button"
        title="Underline selected words (__text__)"
        onClick={() => onFormat("__", "__")}
        className="flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-blue-500"
      >
        <Underline className="h-3 w-3" />
        Underline
      </button>

      <div className="mx-1 h-4 w-px bg-neutral-800" />

      <div className="flex items-center gap-1">
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          title="Pick colour for selected words"
          className="h-5 w-5 cursor-pointer rounded border border-neutral-700 bg-neutral-950 p-0.5"
        />
        <button
          type="button"
          onClick={() => onFormat(`[color=${color}]`, "[/color]")}
          className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] text-neutral-200 hover:border-blue-500"
        >
          Colour
        </button>
      </div>

      <div className="mx-1 h-4 w-px bg-neutral-800" />

      <span className="text-[10px] text-neutral-400">Size:</span>
      {[
        { label: "S", mult: "0.8" },
        { label: "L", mult: "1.25" },
        { label: "XL", mult: "1.55" },
      ].map((sz) => (
        <button
          key={sz.label}
          type="button"
          title={`Scale selected words to ${sz.mult}x`}
          onClick={() => onFormat(`[size=${sz.mult}]`, "[/size]")}
          className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200 hover:border-blue-500"
        >
          {sz.label}
        </button>
      ))}
    </div>
  );
}
