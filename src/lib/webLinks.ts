/** B23 WEB tab: saved YouTube / web links, persisted locally in the console profile. */

export interface WebLink {
  id: string;
  name: string;
  url: string;
  createdAt: string;
}

const STORAGE_KEY = "jcl_v1_web_links";

export function loadWebLinks(): WebLink[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as WebLink[];
    return Array.isArray(parsed)
      ? parsed.filter((l) => l && typeof l.url === "string" && typeof l.name === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveWebLinks(links: WebLink[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
  } catch {
    // storage unavailable: links stay in memory for this session
  }
}
