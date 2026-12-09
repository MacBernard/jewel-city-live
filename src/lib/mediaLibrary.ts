import { MediaAsset, MediaCategory } from "../types/domain";
import { toAssetUrl } from "./tauriBridge";

export const MEDIA_CATEGORY_LIST: ReadonlyArray<{
  id: MediaCategory;
  label: string;
}> = [
  { id: "image", label: "Images" },
  { id: "video", label: "Videos" },
  { id: "audio", label: "Audio" },
  { id: "document", label: "Documents" },
  { id: "feed", label: "Feeds" },
];

export type MediaCategoryFilter = "all" | MediaCategory;

export interface OperatorMediaFilterState {
  category: MediaCategoryFilter;
  folder: string; // "all" or folder name
  tag: string; // "all" or tag name
  search: string;
}

const FILTER_STORAGE_KEY = "jcl_v1_media_filter_state";
const CUSTOM_FOLDERS_KEY = "jcl_v1_media_custom_folders";

export const DEFAULT_MEDIA_FILTER: OperatorMediaFilterState = {
  // B22 category-first loading: Media always opens on one category (Images first);
  // a full-library "all" view no longer exists.
  category: "image",
  folder: "all",
  tag: "all",
  search: "",
};

export function loadMediaFilterState(): OperatorMediaFilterState {
  try {
    const raw = localStorage.getItem(FILTER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MEDIA_FILTER };
    const parsed = JSON.parse(raw) as Partial<OperatorMediaFilterState>;
    const validCategories: MediaCategoryFilter[] = [
      "all",
      "image",
      "video",
      "audio",
      "document",
      "feed",
    ];
    return {
      category:
        parsed.category && (validCategories as string[]).includes(parsed.category) && parsed.category !== "all"
          ? (parsed.category as MediaCategory)
          : "image",
      folder: typeof parsed.folder === "string" && parsed.folder ? parsed.folder : "all",
      tag: typeof parsed.tag === "string" && parsed.tag ? parsed.tag : "all",
      search: typeof parsed.search === "string" ? parsed.search : "",
    };
  } catch {
    return { ...DEFAULT_MEDIA_FILTER };
  }
}

export function saveMediaFilterState(state: OperatorMediaFilterState): void {
  try {
    localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export type CustomFoldersByCategory = Record<MediaCategory, string[]>;

const EMPTY_CUSTOM_FOLDERS: CustomFoldersByCategory = {
  image: [],
  video: [],
  audio: [],
  document: [],
  feed: [],
};

export function loadCustomFolders(): CustomFoldersByCategory {
  try {
    const raw = localStorage.getItem(CUSTOM_FOLDERS_KEY);
    if (!raw) return { ...EMPTY_CUSTOM_FOLDERS };
    const parsed = JSON.parse(raw) as Partial<CustomFoldersByCategory>;
    return {
      image: Array.isArray(parsed.image) ? parsed.image : [],
      video: Array.isArray(parsed.video) ? parsed.video : [],
      audio: Array.isArray(parsed.audio) ? parsed.audio : [],
      document: Array.isArray(parsed.document) ? parsed.document : [],
      feed: Array.isArray(parsed.feed) ? parsed.feed : [],
    };
  } catch {
    return { ...EMPTY_CUSTOM_FOLDERS };
  }
}

export function saveCustomFolders(folders: CustomFoldersByCategory): void {
  try {
    localStorage.setItem(CUSTOM_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // ignore
  }
}

/**
 * Classifies any filename, path, MIME type, or live URL into one of the 5 media categories.
 */
export function classifyMediaKind(filenameOrUrl: string, mimeType?: string): MediaCategory {
  const trimmed = filenameOrUrl.trim();
  const lower = trimmed.toLowerCase();

  if (
    (lower.startsWith("http://") ||
      lower.startsWith("https://") ||
      lower.startsWith("rtsp://") ||
      lower.startsWith("rtmp://")) &&
    !lower.includes("asset.localhost")
  ) {
    return "feed";
  }

  if (mimeType) {
    const mt = mimeType.toLowerCase();
    if (mt.startsWith("image/")) return "image";
    if (mt.startsWith("video/")) return "video";
    if (mt.startsWith("audio/")) return "audio";
    if (
      mt.includes("pdf") ||
      mt.includes("presentation") ||
      mt.includes("powerpoint") ||
      mt.includes("wordprocessing") ||
      mt.includes("msword") ||
      mt.startsWith("text/")
    ) {
      return "document";
    }
  }

  const cleanNoQuery = lower.split("?")[0].split("#")[0];
  const dot = cleanNoQuery.lastIndexOf(".");
  const ext = dot >= 0 ? cleanNoQuery.slice(dot + 1) : "";

  if (["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "tif", "tiff", "avif"].includes(ext)) {
    return "image";
  }
  if (["mp4", "webm", "mov", "m4v", "wmv", "avi", "mkv", "mpg", "mpeg", "ogv"].includes(ext)) {
    return "video";
  }
  if (["mp3", "wav", "m4a", "ogg", "flac", "aac", "wma", "opus"].includes(ext)) {
    return "audio";
  }
  if (["pdf", "pptx", "ppt", "docx", "doc", "txt", "rtf", "xlsx", "csv"].includes(ext)) {
    return "document";
  }
  return "image";
}

export function defaultFolderForCategory(kind: MediaCategory): string {
  switch (kind) {
    case "image":
      return "Images";
    case "video":
      return "Videos";
    case "audio":
      return "Audio";
    case "document":
      return "Documents";
    case "feed":
      return "Live Feeds";
  }
}

/**
 * Strips any legacy absolute library path or baked `asset.localhost` URL into a portable
 * forward-slash path relative to the active Data Library root.
 */
export function toLibraryRelativePath(
  rawPathOrUrl: string,
  libraryPath: string | null
): string | null {
  const trimmed = rawPathOrUrl.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
    return null;
  }

  let candidate = trimmed;
  const lc = candidate.toLowerCase();
  for (const prefix of [
    "http://asset.localhost/",
    "https://asset.localhost/",
    "asset://localhost/",
  ]) {
    if (lc.startsWith(prefix)) {
      try {
        candidate = decodeURIComponent(candidate.slice(prefix.length));
      } catch {
        candidate = candidate.slice(prefix.length);
      }
      if (/^\/[A-Za-z]:/.test(candidate)) {
        candidate = candidate.slice(1);
      }
      break;
    }
  }

  const candLower = candidate.toLowerCase();
  if (
    candLower.startsWith("http://") ||
    candLower.startsWith("https://") ||
    candLower.startsWith("rtsp://") ||
    candLower.startsWith("rtmp://")
  ) {
    return null;
  }

  const normCand = candidate.replace(/\\/g, "/");
  // Already relative?
  if (!normCand.startsWith("/") && !/^[A-Za-z]:\//.test(normCand)) {
    const clean = normCand.replace(/^\.\//, "").replace(/^\/+/, "");
    return clean && !clean.includes("..") ? clean : null;
  }

  if (libraryPath) {
    const normLib = libraryPath.replace(/\\/g, "/").replace(/\/+$/, "");
    const prefix = `${normLib.toLowerCase()}/`;
    if (normCand.toLowerCase().startsWith(prefix)) {
      const rel = normCand.slice(prefix.length);
      return rel || null;
    }
  }

  const mediaIdx = normCand.toLowerCase().indexOf("/media/");
  if (mediaIdx !== -1) {
    return normCand.slice(mediaIdx + 1);
  }

  return null;
}

export function joinLibraryPath(libraryPath: string, relativePath: string): string {
  const usesBackslash = libraryPath.includes("\\");
  const sep = usesBackslash ? "\\" : "/";
  const base = libraryPath.replace(/[\\/]+$/, "");
  const cleanRel = relativePath.replace(/^[\\/]+/, "");
  const formattedRel = usesBackslash ? cleanRel.replace(/\//g, "\\") : cleanRel.replace(/\\/g, "/");
  return `${base}${sep}${formattedRel}`;
}

/**
 * Resolves a MediaAsset's playable/renderable URL dynamically against the current Data Library path
 * via Tauri's asset protocol (`convertFileSrc`), so moved libraries never break media URLs.
 */
export function resolveMediaAssetUrl(asset: MediaAsset, libraryPath: string | null): string {
  if (asset.kind === "feed") {
    return asset.src;
  }
  if (asset.relativePath && libraryPath) {
    return toAssetUrl(joinLibraryPath(libraryPath, asset.relativePath));
  }
  if (asset.src) {
    // Gracefully rescue any legacy absolute C:\ path stored before Bug 8 fix
    if (/^[A-Za-z]:[\\/]/.test(asset.src)) {
      return toAssetUrl(asset.src);
    }
    return asset.src;
  }
  return "";
}

/**
 * Resolves a MediaAsset's thumbnail or video poster URL via Tauri's asset protocol.
 * Falls back to the asset's own image URL if `kind === "image"` and no thumbnail file exists yet.
 */
export function resolveMediaThumbUrl(
  asset: MediaAsset,
  libraryPath: string | null
): string | null {
  if (asset.thumbnailRelativePath && libraryPath) {
    return toAssetUrl(joinLibraryPath(libraryPath, asset.thumbnailRelativePath));
  }
  if (asset.kind === "feed") {
    const parsed = parseFeedEmbed(asset.src);
    if (parsed.kind === "youtube" && parsed.youtubeId) {
      return `https://i.ytimg.com/vi/${parsed.youtubeId}/hqdefault.jpg`;
    }
    if (parsed.kind === "mjpeg") {
      return asset.src;
    }
    return null;
  }
  if (asset.kind === "image") {
    const resolved = resolveMediaAssetUrl(asset, libraryPath);
    return resolved || null;
  }
  return null;
}

export interface ParsedFeedEmbed {
  kind: "youtube" | "video" | "mjpeg" | "iframe";
  url: string;
  youtubeId?: string;
}

/**
 * Validates that a user-supplied feed URL uses only `http:` or `https:` schemes,
 * blocking `javascript:`, `data:`, `file:`, and `vbscript:` injection vectors.
 */
export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Parses a live stream URL (YouTube Live, HLS/MP4 stream, IP camera MJPEG, or web embed)
 * into a directly renderable output target for SlideCanvas.
 * Rejects non-http(s) protocols (`javascript:`, `data:`, `file:`) to prevent iframe XSS.
 */
export function parseFeedEmbed(rawUrl: string, muted = false): ParsedFeedEmbed {
  const url = rawUrl.trim();
  if (!isSafeHttpUrl(url)) {
    return { kind: "iframe", url: "" };
  }
  const ytMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
  );
  if (ytMatch) {
    const youtubeId = ytMatch[1];
    return {
      kind: "youtube",
      youtubeId,
      url: `https://www.youtube.com/embed/${youtubeId}?autoplay=1&mute=${muted ? 1 : 0}&rel=0&playsinline=1`,
    };
  }

  const lower = url.toLowerCase();
  if (/\.(mp4|webm|ogg|m3u8)(\?|$)/i.test(lower)) {
    return { kind: "video", url };
  }
  if (/\.(mjpg|mjpeg|jpg|jpeg)(\?|$)/i.test(lower) || lower.includes("action=stream") || lower.includes("/mjpeg")) {
    return { kind: "mjpeg", url };
  }
  return { kind: "iframe", url };
}

/**
 * Normalizes any MediaAsset (including legacy EasyWorship imports) to ensure it has valid
 * category, folder, tags, and library-relative path where applicable.
 */
export function normalizeMediaAsset(
  asset: MediaAsset,
  libraryPath: string | null
): MediaAsset {
  const rel =
    asset.relativePath ||
    (asset.src ? toLibraryRelativePath(asset.src, libraryPath) : null) ||
    undefined;
  const inferredKind: MediaCategory =
    asset.kind === "feed" || (!rel && asset.src && classifyMediaKind(asset.src) === "feed")
      ? "feed"
      : asset.kind && ["image", "video", "audio", "document", "feed"].includes(asset.kind)
      ? asset.kind
      : classifyMediaKind(rel || asset.src || asset.name, asset.mimeType);

  return {
    ...asset,
    kind: inferredKind,
    folder: asset.folder?.trim() || defaultFolderForCategory(inferredKind),
    tags: Array.isArray(asset.tags) ? asset.tags : [],
    relativePath: rel,
    src: rel ? "" : asset.src,
  };
}
