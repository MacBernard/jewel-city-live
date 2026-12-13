import React, { useMemo, useState } from "react";
import { Archive, ChevronDown, ChevronUp, Eye, Loader2, MonitorPlay, Pencil, Presentation, Plus, Trash2 } from "lucide-react";
import {
  MediaAsset,
  PresentationDeck,
  ScheduleItem,
  SermonArchive,
} from "../types/domain";
import {
  generateSermonSlides,
  sermonSlidesToScheduleItems,
  GeneratedSermonSlide,
  SavedDeck,
} from "../lib/agentic/sermonToSlides";

interface PresentationPanelProps {
  media: MediaAsset[];
  sermonArchives: SermonArchive[];
  translation: string;
  geminiApiKey: string;
  onAddItemsToSchedule: (items: ScheduleItem[]) => void;
  presentations: SavedDeck[];
  onSavePresentation: (deck: SavedDeck) => void;
  onDeletePresentation: (id: string) => void;
  /** B37: custom-built presentation decks saved in the Presentation Library. */
  customPresentations: PresentationDeck[];
  onAddDeckToSchedule: (deck: PresentationDeck) => void;
  onEditDeckMaster: (deck: PresentationDeck) => void;
  /** B52: preview or go live a library deck straight from the Presentation tab, no schedule detour. */
  onPreviewDeck: (item: ScheduleItem) => void;
  onGoLiveDeck: (item: ScheduleItem) => void;
  onDeleteCustomDeck: (id: string) => void;
}

/**
 * Presentation tab (Bug B29): decks, Sermon-to-Slides and quick advert/announcement
 * slides live here; Agentic Studio moved under Settings.
 */
export const PresentationPanel: React.FC<PresentationPanelProps> = ({
  media,
  sermonArchives,
  translation,
  geminiApiKey,
  onAddItemsToSchedule,
  presentations,
  onSavePresentation,
  onDeletePresentation,
  customPresentations,
  onAddDeckToSchedule,
  onEditDeckMaster,
  onPreviewDeck,
  onGoLiveDeck,
  onDeleteCustomDeck,
}) => {
  const [sermonTitle, setSermonTitle] = useState("");
  const [preacher, setPreacher] = useState("");
  const [outlineText, setOutlineText] = useState("");
  const [slidesBusy, setSlidesBusy] = useState(false);
  const [slidesStatus, setSlidesStatus] = useState("");
  const [generatedSlides, setGeneratedSlides] = useState<GeneratedSermonSlide[]>([]);
  const [selectedArchiveId, setSelectedArchiveId] = useState("");
  const [announceTitle, setAnnounceTitle] = useState("");
  const [announceBody, setAnnounceBody] = useState("");
  // B37: Presentation Library — two-step delete confirmation + collapsed generator sections
  const [deleteArmedId, setDeleteArmedId] = useState<string | null>(null);
  const [generatorsOpen, setGeneratorsOpen] = useState(false);

  const allLibraryDecks = useMemo(() => {
    const custom = customPresentations.map((d) => ({
      kind: "custom" as const,
      id: d.id,
      name: d.name,
      slideCount: d.slides.length,
      updatedAt: d.updatedAt,
      deck: d,
    }));
    const sermon = presentations.map((d) => ({
      kind: "sermon" as const,
      id: d.id,
      name: d.name,
      slideCount: d.slides.length,
      updatedAt: d.updatedAt,
      deck: d,
    }));
    return [...custom, ...sermon].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [customPresentations, presentations]);

  const armDelete = (id: string) => {
    if (deleteArmedId === id) {
      const isCustom = customPresentations.some((d) => d.id === id);
      if (isCustom) onDeleteCustomDeck(id);
      else onDeletePresentation(id);
      setDeleteArmedId(null);
      return;
    }
    setDeleteArmedId(id);
    window.setTimeout(() => setDeleteArmedId((cur) => (cur === id ? null : cur)), 4000);
  };

  const decks = useMemo(() => {
    const byFolder = new Map<string, MediaAsset[]>();
    for (const asset of media) {
      if (asset.kind !== "image") continue;
      const list = byFolder.get(asset.folder) ?? [];
      list.push(asset);
      byFolder.set(asset.folder, list);
    }
    return [...byFolder.entries()]
      .filter(([, assets]) => assets.length >= 2)
      .map(([folder, assets]) => ({
        folder,
        name: folder.split(/[\\/]/).filter(Boolean).pop() || folder,
        slides: assets,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [media]);

  const powerPointFiles = useMemo(
    () => media.filter((m) => m.kind === "document" && /\.(pptx|ppt)$/i.test(m.name)),
    [media]
  );

  const handleArchiveSelect = (id: string) => {
    setSelectedArchiveId(id);
    const archive = sermonArchives.find((a) => a.id === id);
    if (!archive) return;
    setSermonTitle(archive.title);
    setPreacher(archive.preacher);
    setOutlineText(archive.transcriptText);
  };

  const handleGenerateSlides = async () => {
    if (!outlineText.trim()) {
      setSlidesStatus("Paste an outline or pick a sermon archive first.");
      return;
    }
    setSlidesBusy(true);
    setSlidesStatus("Generating themed presentation slides...");
    try {
      const res = await generateSermonSlides({
        outlineText,
        sermonTitle,
        preacher,
        translation,
        geminiApiKey,
      });
      setGeneratedSlides(res.slides);
      setSlidesStatus(
        `Generated ${res.slides.length} slides via ${
          res.engine === "gemini" ? "Gemini AI" : "Offline Outline Parser"
        }. Review and add to schedule.`
      );
    } catch (err) {
      setSlidesStatus(
        `Could not generate slides: ${err instanceof Error ? err.message : "unknown error"}`
      );
    } finally {
      setSlidesBusy(false);
    }
  };

  const handlePushGeneratedSlides = () => {
    if (generatedSlides.length === 0) return;
    const items = sermonSlidesToScheduleItems(generatedSlides, sermonTitle || "Sermon Slides");
    onAddItemsToSchedule(items);
    setSlidesStatus(`Added ${items.length} schedule item(s) to the active service.`);
  };

  const handleSaveDeckToArchive = () => {
    onSavePresentation({
      id: `deck-${crypto.randomUUID()}`,
      name: sermonTitle.trim() || "Sermon Deck",
      slides: generatedSlides,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setSlidesStatus("Deck saved to the archive.");
  };

  const handleAddSavedDeck = (deck: SavedDeck) => {
    const items = sermonSlidesToScheduleItems(deck.slides, deck.name);
    onAddItemsToSchedule(items);
    setSlidesStatus(`"${deck.name}" added to the schedule.`);
  };

  // B52: build a preview/live ScheduleItem from any library deck so it can be sent
  // straight to the Preview panel or the live output without a schedule detour.
  const deckToLiveItem = (entry: {
    kind: "custom" | "sermon";
    deck: PresentationDeck | SavedDeck;
  }): ScheduleItem => {
    if (entry.kind === "custom") {
      const deck = entry.deck as PresentationDeck;
      return {
        id: `preview-deck-${deck.id}`,
        kind: "slide",
        title: deck.name,
        subtitle: `Presentation (${deck.slides.length} slides)`,
        customSlides: deck.slides,
        themeId: deck.themeId,
      };
    }
    const deck = entry.deck as SavedDeck;
    return {
      id: `preview-deck-${deck.id}`,
      kind: "slide",
      title: deck.name,
      subtitle: `Presentation (${deck.slides.length} slides)`,
      customSlides: deck.slides.map((s) => ({
        id: s.id,
        heading: s.heading,
        body: s.body,
        footer: s.footer,
      })),
    };
  };

  const handleAddDeck = (deck: { name: string; slides: MediaAsset[] }) => {
    const item: ScheduleItem = {
      id: `item-${crypto.randomUUID()}`,
      kind: "slide",
      title: deck.name,
      subtitle: "Presentation Deck",
      customSlides: deck.slides.map((asset) => ({
        id: `slide-${crypto.randomUUID()}`,
        body: "",
        mediaSrc: asset.src || undefined,
        mediaRelativePath: asset.relativePath,
        mediaKind: asset.kind,
      })),
    };
    onAddItemsToSchedule([item]);
    setSlidesStatus(`Added deck "${deck.name}" (${deck.slides.length} slides) to the schedule.`);
  };

  const handleAddAnnouncement = () => {
    if (!announceTitle.trim()) return;
    const item: ScheduleItem = {
      id: `item-${crypto.randomUUID()}`,
      kind: "announcement",
      title: announceTitle.trim(),
      subtitle: announceBody.trim() || undefined,
    };
    onAddItemsToSchedule([item]);
    setAnnounceTitle("");
    setAnnounceBody("");
    setSlidesStatus("Announcement slide added to the schedule.");
  };

  const card = "rounded-lg border border-neutral-800 bg-neutral-950/60 p-3 space-y-2";
  const inputCls =
    "w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-200";
  const btnCls =
    "flex items-center gap-1 rounded border border-blue-500/50 bg-blue-950/50 px-2.5 py-1 text-[11px] font-bold text-neutral-100 hover:bg-blue-600/30 disabled:opacity-50";

  return (
    <div className="h-full overflow-y-auto p-3 text-[11px] text-neutral-300">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center gap-2">
          <Presentation className="h-4 w-4 text-blue-400" />
          <h2 className="text-xs font-bold text-neutral-100">Presentation</h2>
          <span className="text-neutral-500">Library · Sermon-to-Slides · Advert &amp; announcement slides</span>
        </div>

        {/* B37: PRESENTATION LIBRARY — every deck ever created, masters first */}
        <div className={card}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-neutral-200">
              Presentation Library ({allLibraryDecks.length})
            </span>
            <span className="text-[10px] text-neutral-500">
              All decks ever created · add to any service anytime
            </span>
          </div>
          {allLibraryDecks.length === 0 ? (
            <p className="text-[11px] text-neutral-500">
              No presentations yet. Use <span className="font-semibold text-neutral-300">+ New → New Presentation</span> (top
              left) to build one; every deck you save lands here permanently, ready to add to any
              service.
            </p>
          ) : (
            <div className="space-y-1.5">
              {allLibraryDecks.map((entry) => {
                const armed = deleteArmedId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded border border-neutral-800/80 bg-neutral-900/50 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-medium text-neutral-100">{entry.name}</p>
                      <p className="text-[10px] text-neutral-500">
                        {entry.slideCount} slide{entry.slideCount === 1 ? "" : "s"} ·{" "}
                        <span
                          className={
                            entry.kind === "custom"
                              ? "text-amber-400/90"
                              : "text-sky-400/90"
                          }
                        >
                          {entry.kind === "custom" ? "custom deck" : "sermon deck"}
                        </span>{" "}
                        · updated {new Date(entry.updatedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {entry.kind === "custom" ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onGoLiveDeck(deckToLiveItem(entry))}
                            title="Send this presentation straight to the live output"
                            className="flex items-center gap-1 rounded border border-emerald-600 bg-emerald-950/50 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600 hover:text-white"
                          >
                            <MonitorPlay className="h-3 w-3" />
                            Go Live
                          </button>
                          <button
                            type="button"
                            onClick={() => onPreviewDeck(deckToLiveItem(entry))}
                            title="Load this presentation into the Preview panel"
                            className="rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-900"
                          >
                            <Eye className="h-3 w-3" />
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddDeckToSchedule(entry.deck)}
                            className={btnCls}
                          >
                            <Plus className="h-3 w-3" />
                            Add to schedule
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditDeckMaster(entry.deck)}
                            title="Edit the library master (updates linked schedule items)"
                            className="rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-900"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onGoLiveDeck(deckToLiveItem(entry))}
                            title="Send this presentation straight to the live output"
                            className="flex items-center gap-1 rounded border border-emerald-600 bg-emerald-950/50 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600 hover:text-white"
                          >
                            <MonitorPlay className="h-3 w-3" />
                            Go Live
                          </button>
                          <button
                            type="button"
                            onClick={() => onPreviewDeck(deckToLiveItem(entry))}
                            title="Load this presentation into the Preview panel"
                            className="rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-900"
                          >
                            <Eye className="h-3 w-3" />
                            Preview
                          </button>
                          <button type="button" onClick={() => handleAddSavedDeck(entry.deck)} className={btnCls}>
                            <Plus className="h-3 w-3" />
                            Add to schedule
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => armDelete(entry.id)}
                        title={armed ? "Click again to confirm" : "Delete deck"}
                        className={`rounded border px-2 py-1 text-[11px] transition ${
                          armed
                            ? "border-red-500 bg-red-600 font-bold text-white"
                            : "border-red-900/60 bg-neutral-950 text-red-300 hover:bg-red-950/40"
                        }`}
                      >
                        {armed ? "Confirm?" : <Trash2 className="h-3 w-3" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sermon-to-Slides */}
        <div className={card}>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setGeneratorsOpen((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-bold text-neutral-200 hover:text-white"
            >
              {generatorsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              Sermon-to-Slides
            </button>
            {sermonArchives.length > 0 && (
              <select
                value={selectedArchiveId}
                onChange={(e) => handleArchiveSelect(e.target.value)}
                className="rounded border border-neutral-800 bg-neutral-950 px-1.5 py-1 text-[11px] text-neutral-200"
              >
                <option value="">Load from sermon archive...</option>
                {sermonArchives.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} — {a.preacher || "Unknown"} ({a.serviceDate})
                  </option>
                ))}
              </select>
            )}
          </div>
          {generatorsOpen && (
          <>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={sermonTitle}
              onChange={(e) => setSermonTitle(e.target.value)}
              placeholder="Sermon title"
              className={inputCls}
            />
            <input
              value={preacher}
              onChange={(e) => setPreacher(e.target.value)}
              placeholder="Preacher"
              className={inputCls}
            />
          </div>
          <textarea
            value={outlineText}
            onChange={(e) => setOutlineText(e.target.value)}
            rows={4}
            placeholder="Paste the sermon outline or transcript here..."
            className={`${inputCls} resize-y font-mono leading-relaxed`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleGenerateSlides} disabled={slidesBusy} className={btnCls}>
              {slidesBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Presentation className="h-3 w-3" />}
              Generate slides
            </button>
            {generatedSlides.length > 0 && (
              <button type="button" onClick={handlePushGeneratedSlides} className={btnCls}>
                <Plus className="h-3 w-3" />
                Add {generatedSlides.length} slide{generatedSlides.length === 1 ? "" : "s"} to schedule
              </button>
            )}
            {generatedSlides.length > 0 && (
              <button type="button" onClick={handleSaveDeckToArchive} className={btnCls}>
                <Archive className="h-3 w-3" />
                Save deck to archive
              </button>
            )}
          </div>
          {slidesStatus && <p className="text-[11px] text-blue-300">{slidesStatus}</p>}
          </>
          )}
        </div>

                {/* Decks from the media library */}
        <div className={card}>
          <span className="text-[11px] font-bold text-neutral-200">Decks in your media library</span>
          {decks.length === 0 ? (
            <p className="text-[11px] text-neutral-500">
              Image folders with two or more slides show up here once imported (EasyWorship PowerPoint
              slides land in the library as images).
            </p>
          ) : (
            <div className="space-y-1.5">
              {decks.map((deck) => (
                <div
                  key={deck.folder}
                  className="flex items-center justify-between rounded border border-neutral-800/80 bg-neutral-900/50 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-neutral-100">{deck.name}</p>
                    <p className="text-[10px] text-neutral-500">{deck.slides.length} slides · {deck.folder}</p>
                  </div>
                  <button type="button" onClick={() => handleAddDeck(deck)} className={`${btnCls} shrink-0`}>
                    <Plus className="h-3 w-3" />
                    Add to schedule
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* PowerPoint files */}
        <div className={card}>
          <span className="text-[11px] font-bold text-neutral-200">PowerPoint files (.pptx / .ppt)</span>
          {powerPointFiles.length === 0 ? (
            <p className="text-[11px] text-neutral-500">
              No .pptx or .ppt files in the library yet. Import them from the Media tab and
              their slides appear here, ready to add to the schedule.
            </p>
          ) : (
            <div className="space-y-1">
              {powerPointFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center justify-between rounded border border-neutral-800/80 bg-neutral-900/50 px-2.5 py-1.5"
                >
                  <span className="truncate text-[11px] text-neutral-200">{file.name}</span>
                  <span className="text-[10px] text-neutral-500">{file.folder}</span>
                </div>
              ))}
              <p className="text-[10px] text-neutral-500">
                These files are stored in the library; EasyWorship-imported slide images appear under
                Decks above.
              </p>
            </div>
          )}
        </div>

        {/* Announcement / advert builder */}
        <div className={card}>
          <span className="text-[11px] font-bold text-neutral-200">Announcement / advert slide</span>
          <input
            value={announceTitle}
            onChange={(e) => setAnnounceTitle(e.target.value)}
            placeholder="Heading (e.g. Welcome to Jewel City)"
            className={inputCls}
          />
          <textarea
            value={announceBody}
            onChange={(e) => setAnnounceBody(e.target.value)}
            rows={2}
            placeholder="Body text for the slide..."
            className={`${inputCls} resize-y`}
          />
          <button type="button" onClick={handleAddAnnouncement} className={btnCls}>
            <Plus className="h-3 w-3" />
            Add to schedule
          </button>
        </div>
      </div>
    </div>
  );
};
