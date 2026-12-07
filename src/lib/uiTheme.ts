export type UiThemePreference = "system" | "dark" | "light";
export type ResolvedUiTheme = "dark" | "light";

const STORAGE_KEY = "jcl_v1_ui_theme_pref";

/**
 * Follows OS preference on first launch (defaulting to dark if unsupported),
 * and remembers explicit dark/light/system selection per operator afterwards.
 */
export function loadUiThemePreference(): UiThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "dark" || raw === "light" || raw === "system") {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "system";
}

export function saveUiThemePreference(pref: UiThemePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // ignore
  }
}

export function resolveUiTheme(pref: UiThemePreference): ResolvedUiTheme {
  if (pref === "dark" || pref === "light") return pref;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      if (window.matchMedia("(prefers-color-scheme: light)").matches) {
        return "light";
      }
    } catch {
      // fall through to dark default
    }
  }
  return "dark";
}

export function applyUiThemeToDocument(pref: UiThemePreference): ResolvedUiTheme {
  const resolved = resolveUiTheme(pref);
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-ui-theme", resolved);
    document.documentElement.style.colorScheme = resolved;
  }
  return resolved;
}
