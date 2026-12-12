import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Music,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { DragItemPayload, MediaAsset, MediaCategory, MediaLayout } from "../types/domain";
import {
  classifyMediaKind,
  CustomFoldersByCategory,
  defaultFolderForCategory,
  loadCustomFolders,
  loadMediaFilterState,
  MEDIA_CATEGORY_LIST,
  MediaCategoryFilter,
  OperatorMediaFilterState,
  resolveMediaAssetUrl,
  resolveMediaThumbUrl,
  saveCustomFolders,
  saveMediaFilterState,
} from "../lib/mediaLibrary";
import { clearLogoOverride, getLogoOverride, setLogoOverride } from "../lib/logoOverride";
import { MediaLayoutModal } from "./MediaLayoutModal";
import {
  isTauriRuntime,
  tauriMediaImportFiles,
  tauriMediaPickFiles,
  tauriMediaReindexThumbnails,
} from "../lib/tauriBridge";

interface MediaLibraryViewProps {
  media: MediaAsset[];
  libraryPath: string | null;
  onImportMedia: (asset: MediaAsset) => void;
  onUpdateMediaAsset: (asset: MediaAsset) => void;
  onReplaceAllMedia: (assets: MediaAsset[]) => void;
  onDeleteMedia: (id: string) => void;
  onAddMediaToSchedule: (asset: MediaAsset) => void;
  onPreviewMedia: (asset: MediaAsset) => void;
  onGoLiveMedia: (asset: MediaAsset) => void;
  startLibraryDrag: (e: React.DragEvent, payload: DragItemPayload) => void;
}

const CARD_ROW_HEIGHT = 154; // Fixed row height for crisp, jank-free windowed virtualization
const OVERSCAN_ROWS = 2;

const MediaCardThumb: React.FC<{
  asset: MediaAsset;
  thumbUrl: string | null;
}> = ({ asset, thumbUrl }) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [thumbUrl]);

  const FallbackIcon = () => {
    switch (asset.kind) {
      case "video":
        return <Film className="h-6 w-6 text-neutral-400" />;
      case "audio":
        return <Music className="h-6 w-6 text-neutral-400" />;
      case "document":
        return <FileText className="h-6 w-6 text-neutral-400" />;
      case "feed":
        return <Radio className="h-6 w-6 text-blue-400" />;
      default:
        return <ImageIcon className="h-6 w-6 text-neutral-400" />;
    }
  };

  return (
    <div className="relative h-[96px] w-full shrink-0 overflow-hidden bg-neutral-950 flex items-center justify-center">
      {thumbUrl && !failed ? (
        <>
          {!loaded && (
            <div className="absolute inset-0 flex items-center justify-center bg-neutral-900/70">
              <FallbackIcon />
            </div>
          )}
          <img
            src={thumbUrl}
            alt={asset.name}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`h-full w-full object-cover transition-opacity duration-150 ${
              loaded ? "opacity-100" : "opacity-0"
            }`}
          />
        </>
      ) : (
        <div className="flex flex-col items-center justify-center gap-1 text-neutral-500">
          <FallbackIcon />
          <span className="text-[9px] uppercase tracking-wider">{asset.kind}</span>
        </div>
      )}

      {/* Kind badge pill */}
      <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-neutral-200">
        {asset.kind === "feed" ? "LIVE FEED" : asset.kind}
      </span>
      {asset.legacyWmv && (
        <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-amber-900/90 px-1 py-0.5 text-[8px] font-bold text-amber-200">
          WMV
        </span>
      )}
    </div>
  );
};

export const MediaLibraryView: React.FC<MediaLibraryViewProps> = ({
  media,
  libraryPath,
  onImportMedia,
  onUpdateMediaAsset,
  onReplaceAllMedia,
  onDeleteMedia,
  onAddMediaToSchedule,
  onPreviewMedia,
  onGoLiveMedia,
  startLibraryDrag,
}) => {
  const [filter, setFilter] = useState<OperatorMediaFilterState>(() => loadMediaFilterState());
  // B36: two-step inline delete confirmation (first click arms, second click deletes, 4s auto-reset)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // B44: right-click menu on media cards (layout editor + set as default logo)
  const [ctxMenu, setCtxMenu] = useState<{ asset: MediaAsset; x: number; y: number } | null>(null);
  const [layoutAsset, setLayoutAsset] = useState<MediaAsset | null>(null);
  const [logoAssetId, setLogoAssetId] = useState<string | null>(() => getLogoOverride()?.assetId ?? null);
  const confirmDeleteTimerRef = useRef<number | null>(null);
  const armOrConfirmDelete = (id: string, doDelete: () => void) => {
    if (confirmDeleteId === id) {
      setConfirmDeleteId(null);
      doDelete();
      return;
    }
    setConfirmDeleteId(id);
    if (confirmDeleteTimerRef.current) window.clearTimeout(confirmDeleteTimerRef.current);
    confirmDeleteTimerRef.current = window.setTimeout(() => setConfirmDeleteId(null), 4000);
  };
  const [customFolders, setCustomFolders] = useState<CustomFoldersByCategory>(() =>
    loadCustomFolders()
  );
  const [reindexing, setReindexing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Inline dialogs: Add Live Feed, Create Folder, Edit Item Folder/Tags
  const [showAddFeed, setShowAddFeed] = useState(false);
  const [feedTitle, setFeedTitle] = useState("");
  const [feedUrl, setFeedUrl] = useState("");
  const [feedFolder, setFeedFolder] = useState("Live Feeds");

  const [showAddFolder, setShowAddFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderCategory, setNewFolderCategory] = useState<MediaCategory>("image");

  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [editFolderInput, setEditFolderInput] = useState("");
  const [editTagsInput, setEditTagsInput] = useState("");

  // Virtualized grid state
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerWidth, setContainerWidth] = useState(720);
  const [containerHeight, setContainerHeight] = useState(320);

  // Persist last-used filter per operator
  useEffect(() => {
    saveMediaFilterState(filter);
  }, [filter]);

  // Measure grid container for responsive column count & virtualized row window
  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const measure = () => {
      setContainerWidth(el.clientWidth || 720);
      setContainerHeight(el.clientHeight || 320);
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // Category counts across full media library
  const categoryCounts = useMemo(() => {
    const counts: Record<MediaCategoryFilter, number> = {
      all: media.length,
      image: 0,
      video: 0,
      audio: 0,
      document: 0,
      feed: 0,
    };
    for (const m of media) {
      if (m.kind in counts) {
        counts[m.kind] += 1;
      }
    }
    return counts;
  }, [media]);

  // Available folders & tags inside the currently selected category
  const { availableFolders, availableTags } = useMemo(() => {
    const folderSet = new Set<string>();
    const tagSet = new Set<string>();

    if (filter.category === "all") {
      for (const cat of MEDIA_CATEGORY_LIST) {
        for (const f of customFolders[cat.id]) folderSet.add(f);
      }
    } else {
      for (const f of customFolders[filter.category]) folderSet.add(f);
    }

    for (const m of media) {
      if (filter.category !== "all" && m.kind !== filter.category) continue;
      if (m.folder?.trim()) folderSet.add(m.folder.trim());
      if (Array.isArray(m.tags)) {
        for (const t of m.tags) {
          if (t.trim()) tagSet.add(t.trim());
        }
      }
    }
    return {
      availableFolders: Array.from(folderSet).sort((a, b) => a.localeCompare(b)),
      availableTags: Array.from(tagSet).sort((a, b) => a.localeCompare(b)),
    };
  }, [media, filter.category, customFolders]);

  // Filtered media items
  const filteredMedia = useMemo(() => {
    const q = filter.search.trim().toLowerCase();
    return media.filter((m) => {
      if (filter.category !== "all" && m.kind !== filter.category) return false;
      if (filter.folder !== "all" && (m.folder || "") !== filter.folder) return false;
      if (filter.tag !== "all" && !(m.tags ?? []).includes(filter.tag)) return false;
      if (q) {
        const hay = `${m.name} ${m.folder} ${(m.tags ?? []).join(" ")} ${m.kind}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [media, filter]);

  // Responsive column count for virtualized grid
  const colCount = useMemo(() => {
    if (containerWidth >= 960) return 5;
    if (containerWidth >= 700) return 4;
    if (containerWidth >= 460) return 3;
    return 2;
  }, [containerWidth]);

  const totalRows = Math.ceil(filteredMedia.length / colCount);
  const startRow = Math.max(0, Math.floor(scrollTop / CARD_ROW_HEIGHT) - OVERSCAN_ROWS);
  const visibleRowCount = Math.ceil(containerHeight / CARD_ROW_HEIGHT) + OVERSCAN_ROWS * 2;
  const endRow = Math.min(totalRows, startRow + visibleRowCount);

  const visibleSlice = useMemo(() => {
    const startIdx = startRow * colCount;
    const endIdx = Math.min(filteredMedia.length, endRow * colCount);
    return filteredMedia.slice(startIdx, endIdx);
  }, [filteredMedia, startRow, endRow, colCount]);

  // Reset scroll when category/folder filter changes
  const updateFilter = (patch: Partial<OperatorMediaFilterState>) => {
    setFilter((prev) => {
      const next = { ...prev, ...patch };
      if (patch.category !== undefined && patch.category !== prev.category) {
        next.folder = "all";
        next.tag = "all";
      }
      return next;
    });
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  };

  // Native Tauri multi-file import (copies into Data Library + generates thumbnails + stores relative paths)
  const handleNativeImportClick = async () => {
    if (!isTauriRuntime()) return;
    setImporting(true);
    setNotice(null);
    try {
      const picked = await tauriMediaPickFiles();
      if (picked.length === 0) return;
      const targetFolder = filter.folder !== "all" ? filter.folder : undefined;
      const targetTags = filter.tag !== "all" ? [filter.tag] : [];
      const imported = await tauriMediaImportFiles({
        sourcePaths: picked,
        folder: targetFolder,
        tags: targetTags,
      });
      for (const asset of imported) {
        onImportMedia(asset);
      }
      setNotice(`Imported ${imported.length} file(s) into Data Library with thumbnails.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to import media files.");
    } finally {
      setImporting(false);
    }
  };

  // Browser preview fallback file upload (categorizes Images, Videos, Audio, Documents)
  const handleBrowserFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => {
      const kind = classifyMediaKind(file.name, file.type);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          onImportMedia({
            id: `media-${crypto.randomUUID()}`,
            name: file.name.replace(/\.[^/.]+$/, ""),
            folder: filter.folder !== "all" ? filter.folder : defaultFolderForCategory(kind),
            tags: filter.tag !== "all" ? [filter.tag] : [],
            kind,
            src: reader.result,
            mimeType: file.type,
            createdAt: new Date().toISOString(),
          });
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  // Re-index all thumbnails & poster frames + normalize any legacy absolute C:\ paths
  const handleReindex = async () => {
    if (!isTauriRuntime()) {
      setNotice("Thumbnail re-indexing runs inside the Windows .exe.");
      return;
    }
    setReindexing(true);
    setNotice("Re-indexing thumbnails, video poster frames, and library-relative paths...");
    try {
      const res = await tauriMediaReindexThumbnails();
      onReplaceAllMedia(res.assets);
      setNotice(
        `Re-indexed ${res.totalItems} item(s): ${res.thumbnailsGenerated} image thumb(s), ${res.videoPostersGenerated} video poster(s), ${res.pathsNormalized} path(s) normalized.${
          res.missingFiles > 0 ? ` (${res.missingFiles} missing on disk)` : ""
        }`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Thumbnail re-index failed.");
    } finally {
      setReindexing(false);
    }
  };

  // Add a Live Feed (YouTube Live or IP Camera URL)
  const handleCreateFeed = (e: React.FormEvent) => {
    e.preventDefault();
    const url = feedUrl.trim();
    if (!url) return;
    const asset: MediaAsset = {
      id: `feed-${crypto.randomUUID()}`,
      name: feedTitle.trim() || "Live Feed",
      folder: feedFolder.trim() || "Live Feeds",
      tags: filter.tag !== "all" ? [filter.tag] : ["live-feed"],
      kind: "feed",
      src: url,
      createdAt: new Date().toISOString(),
    };
    onImportMedia(asset);
    setFeedTitle("");
    setFeedUrl("");
    setShowAddFeed(false);
    updateFilter({ category: "feed" });
    setNotice(`Added live feed "${asset.name}". Click Live to project it like a video.`);
  };

  // Create a custom folder inside a category
  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    const cat: MediaCategory =
      filter.category !== "all" ? filter.category : newFolderCategory;
    const next: CustomFoldersByCategory = {
      ...customFolders,
      [cat]: customFolders[cat].includes(name) ? customFolders[cat] : [...customFolders[cat], name],
    };
    setCustomFolders(next);
    saveCustomFolders(next);
    setNewFolderName("");
    setShowAddFolder(false);
    updateFilter({ category: cat, folder: name });
    setNotice(`Created folder "${name}" in ${cat}.`);
  };

  const openMetaEditor = (asset: MediaAsset) => {
    setEditingMetaId(asset.id);
    setEditFolderInput(asset.folder || defaultFolderForCategory(asset.kind));
    setEditTagsInput((asset.tags ?? []).join(", "));
  };

  const saveMetaEditor = (asset: MediaAsset) => {
    const cleanFolder = editFolderInput.trim() || defaultFolderForCategory(asset.kind);
    const cleanTags = editTagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    onUpdateMediaAsset({
      ...asset,
      folder: cleanFolder,
      tags: Array.from(new Set(cleanTags)),
    });
    setEditingMetaId(null);
  };

  const saveLayoutEditor = (asset: MediaAsset, layout: MediaLayout | undefined) => {
    const next = { ...asset };
    if (layout) {
      next.layout = layout;
    } else {
      delete next.layout;
    }
    onUpdateMediaAsset(next);
    setLayoutAsset(null);
  };

  const handleSetLogo = (asset: MediaAsset) => {
    if (asset.kind !== "image" && asset.kind !== "video") {
      setNotice("Only images and videos can be set as the logo.");
      setCtxMenu(null);
      return;
    }
    const src = resolveMediaAssetUrl(asset, libraryPath);
    setLogoOverride(asset, src);
    setLogoAssetId(asset.id);
    setNotice(`"${asset.name}" is now the standby logo. Press F3 (Logo) to see it.`);
    setCtxMenu(null);
  };

  const handleClearLogo = () => {
    clearLogoOverride();
    setLogoAssetId(null);
    setNotice("Logo reset to the built-in diamond.");
    setCtxMenu(null);
  };

  const editingAsset = editingMetaId ? media.find((m) => m.id === editingMetaId) ?? null : null;

  return (
    <div className="flex h-full flex-col gap-2 overflow-hidden">
      {/* Row 1: Category Filter Chips with Live Counts + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          {MEDIA_CATEGORY_LIST.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => updateFilter({ category: cat.id })}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                filter.category === cat.id
                  ? "bg-blue-600 text-white"
                  : "border border-neutral-800 bg-neutral-900 text-neutral-300 hover:bg-neutral-800"
              }`}
            >
              {cat.label} ({categoryCounts[cat.id]})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setNewFolderCategory(filter.category === "all" ? "image" : filter.category);
              setShowAddFolder((v) => !v);
              setShowAddFeed(false);
            }}
            title="Create custom folder inside category"
            className="flex items-center gap-1 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-800"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Folder
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAddFeed((v) => !v);
              setShowAddFolder(false);
            }}
            title="Add a YouTube Live link or IP camera stream feed"
            className="flex items-center gap-1 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-800"
          >
            <Radio className="h-3.5 w-3.5 text-blue-400" />
            + Feed
          </button>

          <button
            type="button"
            disabled={reindexing}
            onClick={() => void handleReindex()}
            title="Regenerate image thumbnails & video poster frames and normalize library-relative paths"
            className="flex items-center gap-1 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200 hover:bg-neutral-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reindexing ? "animate-spin text-blue-400" : ""}`} />
            {reindexing ? "Re-indexing..." : "Re-index"}
          </button>

          {isTauriRuntime() ? (
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleNativeImportClick()}
              className="flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? "Importing..." : "Import Media"}
            </button>
          ) : (
            <label className="flex cursor-pointer items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500">
              <Upload className="h-3.5 w-3.5" />
              Import Media
              <input
                type="file"
                accept="image/*,video/*,audio/*,.pdf,.pptx,.ppt,.docx,.txt"
                multiple
                onChange={handleBrowserFileUpload}
                className="hidden"
              />
            </label>
          )}
        </div>
      </div>

      {/* Row 2: Search + Folder & Tag filters */}
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-neutral-500" />
          <input
            value={filter.search}
            onChange={(e) => updateFilter({ search: e.target.value })}
            placeholder="Filter media by title, folder, or tag..."
            className="w-full rounded-md border border-neutral-800 bg-neutral-900 py-1 pl-7 pr-2 text-[11px] text-neutral-100 placeholder-neutral-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <select
          value={filter.folder}
          onChange={(e) => updateFilter({ folder: e.target.value })}
          className="rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200"
          title="Filter by folder"
        >
          <option value="all">All Folders ({availableFolders.length})</option>
          {availableFolders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>

        {availableTags.length > 0 && (
          <select
            value={filter.tag}
            onChange={(e) => updateFilter({ tag: e.target.value })}
            className="rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-200"
            title="Filter by tag"
          >
            <option value="all">All Tags ({availableTags.length})</option>
            {availableTags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Inline Add Live Feed Form */}
      {showAddFeed && (
        <form
          onSubmit={handleCreateFeed}
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-blue-500/40 bg-neutral-900 p-2 text-[11px] shrink-0"
        >
          <input
            value={feedTitle}
            onChange={(e) => setFeedTitle(e.target.value)}
            placeholder="Feed title (e.g. Hall Camera 1 or YouTube Live)"
            required
            className="min-w-[160px] flex-1 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-neutral-100"
          />
          <input
            value={feedUrl}
            onChange={(e) => setFeedUrl(e.target.value)}
            placeholder="https://youtube.com/live/... or http://192.168.1.50/stream.mjpg"
            required
            className="min-w-[220px] flex-[2] rounded border border-neutral-700 bg-neutral-950 px-2 py-1 font-mono text-neutral-100"
          />
          <input
            value={feedFolder}
            onChange={(e) => setFeedFolder(e.target.value)}
            placeholder="Folder"
            className="w-28 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-neutral-100"
          />
          <button
            type="submit"
            className="rounded bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-500"
          >
            Add Feed
          </button>
          <button
            type="button"
            onClick={() => setShowAddFeed(false)}
            className="rounded p-1 text-neutral-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      )}

      {/* Inline Create Custom Folder Form */}
      {showAddFolder && (
        <form
          onSubmit={handleCreateFolder}
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 p-2 text-[11px] shrink-0"
        >
          <select
            value={filter.category === "all" ? newFolderCategory : filter.category}
            disabled={filter.category !== "all"}
            onChange={(e) => setNewFolderCategory(e.target.value as MediaCategory)}
            className="rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-neutral-200"
          >
            {MEDIA_CATEGORY_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="New folder name (e.g. Easter Series, Worship Loops)..."
            required
            className="flex-1 min-w-[180px] rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-neutral-100"
          />
          <button
            type="submit"
            className="rounded bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-500"
          >
            Create
          </button>
          <button
            type="button"
            onClick={() => setShowAddFolder(false)}
            className="rounded p-1 text-neutral-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      )}

      {/* Inline Folder / Tag Assignment Bar */}
      {editingAsset && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-blue-500/40 bg-neutral-900 p-2 text-[11px] shrink-0">
          <span className="font-semibold text-neutral-200 truncate max-w-[160px]">
            Organize: {editingAsset.name}
          </span>
          <input
            value={editFolderInput}
            onChange={(e) => setEditFolderInput(e.target.value)}
            list="jcl-media-folder-options"
            placeholder="Folder name"
            className="w-36 rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-neutral-100"
          />
          <datalist id="jcl-media-folder-options">
            {availableFolders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
          <input
            value={editTagsInput}
            onChange={(e) => setEditTagsInput(e.target.value)}
            placeholder="Tags (comma-separated: worship, sunday, loop)"
            className="flex-1 min-w-[160px] rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-neutral-100"
          />
          <button
            type="button"
            onClick={() => saveMetaEditor(editingAsset)}
            className="rounded bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-500"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditingMetaId(null)}
            className="rounded p-1 text-neutral-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-blue-500/30 bg-blue-950/30 px-2.5 py-1 text-[11px] text-blue-200 shrink-0">
          <span className="truncate">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-neutral-400 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Virtualized, Lazy-Loaded Media Grid */}
      {filteredMedia.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-neutral-800 p-4 text-center text-xs text-neutral-500">
          <span>
            {media.length === 0
              ? 'No media imported yet. Click "Import Media" or "+ Feed" to add images, videos, audio, documents, or live streams.'
              : "No media items match the current category, folder, or search filter."}
          </span>
          {media.length > 0 && (
            <button
              type="button"
              onClick={() => updateFilter({ category: filter.category, folder: "all", tag: "all", search: "" })}
              className="rounded bg-neutral-800 px-2.5 py-1 text-[11px] text-neutral-200 hover:bg-neutral-700"
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : (
        <div
          ref={gridScrollRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="relative flex-1 overflow-y-auto pr-1"
        >
          <div style={{ height: `${totalRows * CARD_ROW_HEIGHT}px`, position: "relative" }}>
            <div
              className="grid gap-2"
              style={{
                position: "absolute",
                top: `${startRow * CARD_ROW_HEIGHT}px`,
                left: 0,
                right: 0,
                gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
              }}
            >
              {visibleSlice.map((asset) => {
                const thumbUrl = resolveMediaThumbUrl(asset, libraryPath);
                return (
                  <div
                    key={asset.id}
                    draggable
                    onClick={() => onPreviewMedia(asset)}
                    onDoubleClick={() => onGoLiveMedia(asset)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setCtxMenu({ asset, x: e.clientX, y: e.clientY });
                    }}
                    onDragStart={(e) =>
                      startLibraryDrag(e, { source: "library", kind: "media", mediaId: asset.id })
                    }
                    style={{ height: `${CARD_ROW_HEIGHT - 8}px` }}
                    title={`${asset.name} (${asset.folder}) • Click to preview • Double-click for Live • Drag into Schedule`}
                    className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 hover:border-blue-500/60 active:cursor-grabbing"
                  >
                    <MediaCardThumb asset={asset} thumbUrl={thumbUrl} />

                    {/* Always-visible title + action strip even before thumbnail loads */}
                    <div className="flex flex-1 flex-col justify-between gap-0.5 px-2 py-1 min-h-0">
                      <div className="flex items-center justify-between gap-1 min-w-0">
                        <span className="truncate text-[11px] font-medium text-neutral-100">
                          {asset.name}
                        </span>
                      </div>
                      <div
                        className="flex items-center justify-between gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="truncate text-[9px] text-neutral-500">
                          {asset.folder}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openMetaEditor(asset)}
                            title="Edit folder & tags"
                            className="rounded p-0.5 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
                          >
                            <Tag className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddMediaToSchedule(asset)}
                            title="Add to schedule"
                            className="rounded bg-neutral-800 px-1 py-0.5 text-[9px] text-neutral-200 hover:bg-neutral-700"
                          >
                            <Plus className="h-2.5 w-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onGoLiveMedia(asset)}
                            title="Send live"
                            className="flex items-center gap-0.5 rounded bg-blue-600 px-1.5 py-0.5 text-[9px] font-semibold text-white hover:bg-blue-500"
                          >
                            <Play className="h-2.5 w-2.5" />
                            Live
                          </button>
                          <button
                            type="button"
                            onClick={() => armOrConfirmDelete(asset.id, () => onDeleteMedia(asset.id))}
                            title={confirmDeleteId === asset.id ? "Click again to delete permanently" : "Delete media"}
                            className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                              confirmDeleteId === asset.id
                                ? "bg-red-600 text-white hover:bg-red-500"
                                : "text-neutral-500 hover:text-red-400"
                            }`}
                          >
                            {confirmDeleteId === asset.id ? "Confirm?" : <Trash2 className="h-3 w-3" />}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {layoutAsset && (
        <MediaLayoutModal
          asset={layoutAsset}
          libraryPath={libraryPath}
          onSave={(layout) => saveLayoutEditor(layoutAsset, layout)}
          onClose={() => setLayoutAsset(null)}
        />
      )}

      {ctxMenu && (
        <>
          <div
            className="fixed inset-0 z-[90]"
            onClick={() => setCtxMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu(null);
            }}
          />
          <div
            className="fixed z-[91] min-w-[190px] overflow-hidden rounded-lg border border-neutral-700 bg-neutral-900 py-1 shadow-2xl"
            style={{ left: Math.min(ctxMenu.x, window.innerWidth - 210), top: Math.min(ctxMenu.y, window.innerHeight - 140) }}
          >
            <div className="truncate px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              {ctxMenu.asset.name}
            </div>
            {ctxMenu.asset.kind === "image" || ctxMenu.asset.kind === "video" ? (
              <button
                type="button"
                onClick={() => {
                  setLayoutAsset(ctxMenu.asset);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-neutral-200 hover:bg-neutral-800"
              >
                Edit layout (stretch, zoom, position)
              </button>
            ) : (
              <div className="px-3 py-1.5 text-[11px] text-neutral-600">Layout editing: images and videos only</div>
            )}
            {ctxMenu.asset.kind === "image" || ctxMenu.asset.kind === "video" ? (
              logoAssetId === ctxMenu.asset.id ? (
                <button
                  type="button"
                  onClick={handleClearLogo}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-amber-300 hover:bg-neutral-800"
                >
                  Reset logo to built-in diamond
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSetLogo(ctxMenu.asset)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-neutral-200 hover:bg-neutral-800"
                >
                  Set as default logo (F3 screen)
                </button>
              )
            ) : null}
          </div>
        </>
      )}
    </div>
  );
};
