/**
 * API.Bible licensed translation provider client.
 * API keys live strictly in local app settings (never hardcoded in source).
 */

const API_BIBLE_BASE = "https://api.scripture.api.bible/v1";
const API_KEY_STORAGE = "jcl_v1_apibible_key";

export interface ApiBibleEntry {
  id: string;
  abbreviation: string;
  name: string;
  language: { id: string; name: string };
}

export function loadApiBibleKey(): string {
  try {
    return localStorage.getItem(API_KEY_STORAGE) ?? "";
  } catch {
    return "";
  }
}

export function saveApiBibleKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (!trimmed) {
      localStorage.removeItem(API_KEY_STORAGE);
    } else {
      localStorage.setItem(API_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

export async function listAvailableApiBibles(apiKey: string): Promise<ApiBibleEntry[]> {
  const resp = await fetch(`${API_BIBLE_BASE}/bibles`, {
    headers: { "api-key": apiKey.trim() },
  });
  if (!resp.ok) {
    throw new Error(`API.Bible returned ${resp.status} — verify your API key.`);
  }
  const payload = (await resp.json()) as { data?: ApiBibleEntry[] };
  return payload.data ?? [];
}
