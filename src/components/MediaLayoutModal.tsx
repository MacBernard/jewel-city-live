import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { MediaAsset, MediaLayout } from "../types/domain";
import { resolveMediaAssetUrl } from "../lib/mediaLibrary";

/**
 * B44: right-click a media asset and "Edit layout…" opens this editor.
 * Controls how the image or video fills the live output: fit mode
 * (contain / stretch / cover), zoom, and focal position.
 */
interface MediaLayoutModalProps {
  asset: MediaAsset;
  libraryPath: string | null;
  onSave: (layout: MediaLayout | undefined) => void;
  onClose: () => void;
}

const FITS: Array<{ id: MediaLayout["fit"]; label: string; hint: string }> = [
  { id: "contain", label: "Fit", hint: "Whole image visible, bars on the sides" },
  { id: "stretch", label: "Stretch", hint: "Fills the screen edge to edge (may distort)" },
  { id: "cover", label: "Crop fill", hint: "Fills the screen, crops the edges" },
];

export function MediaLayoutModal({ asset, libraryPath, onSave, onClose }: MediaLayoutModalProps) {
  const saved = asset.layout;
  const [fit, setFit] = useState<MediaLayout["fit"]>(saved?.fit ?? "contain");
  const [zoom, setZoom] = useState(saved?.zoom ?? 1);
  const [posX, setPosX] = useState(saved?.posX ?? 50);
  const [posY, setPosY] = useState(saved?.posY ?? 50);
  const isVideo = asset.kind === "video";
  const src = resolveMediaAssetUrl(asset, libraryPath);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const objectFit = fit === "stretch" ? "fill" : fit;
  const transform = zoom !== 1 ? `scale(${zoom})` : undefined;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[88vh] w-full max-w-[760px] flex-col overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-2.5">
          <div className="text-sm font-semibold text-neutral-100">Media layout: {asset.name}</div>
          <button type="button" onClick={onClose} className="rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100" title="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 md:grid-cols-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-300">Preview (as it shows live)</div>
            <div className="mt-1.5 flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-neutral-800 bg-black">
              {isVideo ? (
                <video
                  src={src}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="h-full w-full transition-transform duration-150"
                  style={{ objectFit, objectPosition: `${posX}% ${posY}%`, transform }}
                />
              ) : (
                <img
                  src={src}
                  alt={asset.name}
                  className="h-full w-full transition-transform duration-150"
                  style={{ objectFit, objectPosition: `${posX}% ${posY}%`, transform }}
                />
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-blue-300">Fill mode</div>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {FITS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    title={f.hint}
                    onClick={() => setFit(f.id)}
                    className={`rounded border px-2 py-1.5 text-[11px] font-semibold ${
                      fit === f.id
                        ? "border-blue-500 bg-blue-600/40 text-white"
                        : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-600"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="mt-1 text-[10px] text-neutral-500">{FITS.find((f) => f.id === fit)?.hint}</div>
            </div>

            <div>
              <label className="flex items-center justify-between text-[11px] text-neutral-300">
                <span>Zoom</span>
                <span className="text-neutral-500">{Math.round(zoom * 100)}%</span>
              </label>
              <input
                type="range"
                min={50}
                max={300}
                step={5}
                value={Math.round(zoom * 100)}
                onChange={(e) => setZoom(Number(e.target.value) / 100)}
                className="w-full accent-blue-500"
              />
            </div>

            <div>
              <label className="flex items-center justify-between text-[11px] text-neutral-300">
                <span>Horizontal position</span>
                <span className="text-neutral-500">{posX}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={posX}
                onChange={(e) => setPosX(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </div>

            <div>
              <label className="flex items-center justify-between text-[11px] text-neutral-300">
                <span>Vertical position</span>
                <span className="text-neutral-500">{posY}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={posY}
                onChange={(e) => setPosY(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </div>

            <div className="text-[10px] text-neutral-500">
              Saved on the media itself, so every schedule it is dropped into presents it this way.
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-neutral-800 px-4 py-2.5">
          <button
            type="button"
            onClick={() => onSave(undefined)}
            className="rounded border border-neutral-800 px-3 py-1.5 text-[11px] text-neutral-300 hover:border-neutral-600"
          >
            Reset to default
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-neutral-800 px-3 py-1.5 text-[11px] text-neutral-300 hover:border-neutral-600"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSave({ fit, zoom: zoom !== 1 ? zoom : undefined, posX, posY })}
              className="rounded bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500"
            >
              Save layout
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
