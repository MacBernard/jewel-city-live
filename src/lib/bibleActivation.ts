import { bibleStore } from "./bibleStore";
import {
  ApiBibleDownloadProgress,
  downloadFullApiBible,
  listAvailableApiBibles,
  loadApiBibleKey,
  matchApiBiblesToCatalog,
} from "./apiBibleClient";
import { BibleTranslationMeta } from "../types/domain";

export type BibleSelectStatus =
  | "installed"
  | "ready_to_download"
  | "needs_api_key"
  | "unavailable";

export interface BibleSelectOption {
  code: string;
  name: string;
  status: BibleSelectStatus;
  /** Option label shown in the Bible dropdown, e.g. "NIV — New International Version (tap to download)". */
  label: string;
}

const STATUS_SUFFIX: Record<BibleSelectStatus, string> = {
  installed: "",
  ready_to_download: " (tap to download)",
  needs_api_key: " (needs API.Bible key)",
  unavailable: " (not available)",
};

/** Real, current status of one catalog translation for picker UIs. */
export function getStatusFor(code: string, hasApiKey: boolean): BibleSelectStatus {
  if (bibleStore.isInstalled(code)) return "installed";
  switch (bibleStore.getStatus(code, hasApiKey)) {
    case "ready_to_download":
      return "ready_to_download";
    case "needs_api_key":
      return "needs_api_key";
    default:
      return "unavailable";
  }
}

/**
 * All 18 catalog translations sorted for pickers: installed first (alphabetical), then the ones
 * the saved API.Bible key carries (ready to download), then key-needed, then unavailable.
 */
export function getBibleSelectOptions(hasApiKey: boolean): BibleSelectOption[] {
  const rank: Record<BibleSelectStatus, number> = {
    installed: 0,
    ready_to_download: 1,
    needs_api_key: 2,
    unavailable: 3,
  };
  return bibleStore
    .listCatalog()
    .map((meta: BibleTranslationMeta) => {
      const status = getStatusFor(meta.code, hasApiKey);
      return {
        code: meta.code,
        name: meta.name,
        status,
        label: `${meta.code} — ${meta.name}${STATUS_SUFFIX[status] ?? ""}`,
      };
    })
    .sort((a, b) => rank[a.status] - rank[b.status] || a.code.localeCompare(b.code));
}

/**
 * Downloads and caches one translation from API.Bible for fully offline use.
 * Re-syncs the catalog from the saved key when the in-memory mapping is cold (app restart),
 * throws a user-readable error when the translation is not enabled on the key.
 */
export async function ensureTranslationInstalled(
  code: string,
  onProgress?: (p: ApiBibleDownloadProgress) => void
): Promise<void> {
  const upper = code.toUpperCase();
  if (bibleStore.isInstalled(upper)) return;
  const key = loadApiBibleKey().trim();
  if (!key) {
    throw new Error(`${upper} needs your API.Bible key — save it in Settings first.`);
  }
  let meta = bibleStore.listCatalog().find((c) => c.code.toUpperCase() === upper);
  if (!meta) {
    throw new Error(`${upper} is not in the Jewel City translation catalog.`);
  }
  if (!meta.apiBibleId) {
    const entries = await listAvailableApiBibles(key);
    const matches = matchApiBiblesToCatalog(entries);
    bibleStore.applyApiBibleCatalog(matches, true);
    meta = bibleStore.listCatalog().find((c) => c.code.toUpperCase() === upper);
  }
  if (!meta?.apiBibleId) {
    throw new Error(
      meta?.followUpNote ||
        `${upper} is not enabled on your API.Bible key. Enable it in your API.Bible dashboard.`
    );
  }
  const books = await downloadFullApiBible(key, meta.apiBibleId, upper, onProgress);
  await bibleStore.registerAndCacheTranslation(
    { ...meta, source: "licensed_api", installed: true, availabilityStatus: "downloaded" },
    books
  );
}
