import { MediaAsset } from "../types/domain";
import { LS_PREFIX } from "./storage";

/**
 * B44: the standby (F3) logo screen normally shows the built-in diamond mark.
 * Benedict can right-click any media asset and set it as the default logo,
 * which replaces the diamond on the live-output standby screen until cleared.
 * The built-in artwork is never modified; this is purely an override.
 */
export interface LogoOverride {
  assetId: string;
  name: string;
  /** Resolved display URL (library path resolved at set time). */
  mediaSrc: string;
  kind: "image" | "video";
  setAt: string;
}

const LOGO_KEY = `${LS_PREFIX}logo_override`;

export function getLogoOverride(): LogoOverride | null {
  try {
    const raw = localStorage.getItem(LOGO_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LogoOverride;
    return parsed && parsed.mediaSrc ? parsed : null;
  } catch {
    return null;
  }
}

export function setLogoOverride(asset: MediaAsset, mediaSrc: string): LogoOverride {
  const override: LogoOverride = {
    assetId: asset.id,
    name: asset.name,
    mediaSrc,
    kind: asset.kind === "video" ? "video" : "image",
    setAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(LOGO_KEY, JSON.stringify(override));
  } catch {
    /* ignore quota errors */
  }
  return override;
}

export function clearLogoOverride(): void {
  try {
    localStorage.removeItem(LOGO_KEY);
  } catch {
    /* ignore */
  }
}
