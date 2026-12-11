import React, { useState } from "react";
import { ExternalLink, Globe, Plus, Trash2 } from "lucide-react";
import { MediaAsset } from "../types/domain";
import { parseFeedEmbed } from "../lib/mediaLibrary";
import { WebLink } from "../lib/webLinks";

interface WebTabViewProps {
  links: WebLink[];
  onSaveLink: (link: WebLink) => void;
  onDeleteLink: (id: string) => void;
  /** Adds a live web item to the service schedule (projects as an embedded feed). */
  onAddToSchedule: (link: { name: string; url: string }) => void;
  /** Opens the real, browsable page in the system browser (B24). */
  onOpenInBrowser: (url: string) => void;
}

const WEB_STORAGE_KEY_HINT = "Links are saved on this booth PC.";

/**
 * B23: dedicated WEB tab — URL bar + saved YouTube / web links, each addable
 * to the schedule so it projects live as an embedded feed in Main Output.
 */
export const WebTabView: React.FC<WebTabViewProps> = ({
  links,
  onSaveLink,
  onDeleteLink,
  onAddToSchedule,
  onOpenInBrowser,
}) => {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const embedPreview = url.trim() ? parseFeedEmbed(url.trim()) : null;
  const ytId = embedPreview?.kind === "youtube" ? embedPreview.youtubeId : null;

  const save = () => {
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      setNotice("Enter a full web address starting with http:// or https://");
      return;
    }
    onSaveLink({
      id: `web-${crypto.randomUUID()}`,
      name: name.trim() || trimmed.replace(/^https?:\/\//i, "").slice(0, 60),
      url: trimmed,
      createdAt: new Date().toISOString(),
    });
    setUrl("");
    setName("");
    setNotice(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-0.5 text-[11px] font-semibold text-blue-300">
        <Globe className="h-3.5 w-3.5" /> Web links
      </div>
      <div className="rounded-xl border border-neutral-800 bg-neutral-950/70 p-2 space-y-1.5">
        <input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setNotice(null);
          }}
          placeholder="https://youtube.com/watch?v=... or any web link"
          className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] text-white placeholder:text-neutral-600 focus:border-blue-500 focus:outline-none"
        />
        <div className="flex gap-1.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (optional)"
            className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-[11px] text-white placeholder:text-neutral-600 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={save}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-500"
          >
            <Plus className="h-3.5 w-3.5" /> Save
          </button>
        </div>
        {notice && <p className="text-[10px] text-amber-400">{notice}</p>}
        {!ytId && embedPreview && embedPreview.kind === "iframe" && embedPreview.url && (
          <p className="text-[10px] text-neutral-400">
            Non-YouTube link: when you go live it opens fullscreen on the projector as a real page (many sites refuse to load inside an embed).
          </p>
        )}
        {ytId && (
          <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900/60 p-1.5">
            <img
              src={`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`}
              alt="YouTube preview"
              className="h-8 w-14 rounded object-cover"
            />
            <span className="text-[10px] text-neutral-400">YouTube link detected — projects as a clean embed</span>
          </div>
        )}
      </div>

      {links.length === 0 ? (
        <p className="px-0.5 text-[10px] text-neutral-500">{WEB_STORAGE_KEY_HINT}</p>
      ) : (
        <div className="space-y-1">
          {links.map((link) => {
            const yt = parseFeedEmbed(link.url);
            const thumb = yt.kind === "youtube" && yt.youtubeId ? `https://i.ytimg.com/vi/${yt.youtubeId}/hqdefault.jpg` : null;
            return (
              <div
                key={link.id}
                className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900/70 px-2 py-1.5"
              >
                {thumb ? (
                  <img src={thumb} alt={link.name} className="h-9 w-16 shrink-0 rounded object-cover" />
                ) : (
                  <Globe className="h-4 w-4 shrink-0 text-neutral-500" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-medium text-neutral-200">{link.name}</p>
                  <p className="truncate text-[10px] text-neutral-500">{link.url}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onAddToSchedule(link)}
                  title="Add to schedule"
                  className="flex shrink-0 items-center gap-1 rounded bg-blue-600/80 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-500"
                >
                  <Plus className="h-3 w-3" /> Schedule
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInBrowser(link.url)}
                  title="Open the real page in your browser"
                  className="shrink-0 rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteLink(link.id)}
                  title="Delete saved link"
                  className="shrink-0 rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** Kept for typing alignment with the media library's asset shape. */
export type WebTabMediaAsset = MediaAsset;
