export type ApiKeyValidationStatus = "idle" | "validating" | "valid" | "invalid" | "offline";

export interface ApiKeyValidationResult {
  status: ApiKeyValidationStatus;
  message: string;
  checkedKey: string;
  checkedAt: string;
}

export const IDLE_KEY_VALIDATION: ApiKeyValidationResult = {
  status: "idle",
  message: "Not configured",
  checkedKey: "",
  checkedAt: "",
};

function isNavigatorOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Validates a Gemini API key with a single lightweight `models?pageSize=1` call.
 * Returns `valid` (green), `invalid` (red + provider reason), or `offline` (amber, saved unverified).
 */
export async function validateGeminiApiKey(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<ApiKeyValidationResult> {
  const trimmed = apiKey.trim();
  const now = new Date().toISOString();
  if (!trimmed) {
    return { status: "idle", message: "No key configured", checkedKey: "", checkedAt: now };
  }
  if (isNavigatorOffline()) {
    return {
      status: "offline",
      message: "No internet connection right now — key saved locally and will verify once you are online",
      checkedKey: trimmed,
      checkedAt: now,
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1`;
  try {
    const resp = await fetchWithTimeout(
      endpoint,
      { method: "GET", headers: { "x-goog-api-key": trimmed } },
      8000,
      fetchImpl
    );
    if (resp.ok) {
      return {
        status: "valid",
        message: "Valid — Gemini API connected",
        checkedKey: trimmed,
        checkedAt: now,
      };
    }

    let reason = resp.statusText || `HTTP ${resp.status}`;
    try {
      const payload = (await resp.json()) as { error?: { message?: string; status?: string } };
      if (payload?.error?.message) {
        reason = payload.error.message;
      }
    } catch {
      // ignore non-JSON error bodies
    }

    return {
      status: "invalid",
      message: reason,
      checkedKey: trimmed,
      checkedAt: now,
    };
  } catch {
    // navigator.onLine is authoritative here: Gemini validation over the same network
    // succeeds, while Deepgram's REST endpoint refuses CORS preflights from desktop-app
    // origins (HTTP 400 "Origin is not allowed to make this request"), so an online PC
    // can never complete this HTTP check. Live streaming uses a WebSocket, which CORS
    // does not gate, so the badge must not read as "streaming is broken".
    if (!isNavigatorOffline()) {
      return {
        status: "offline",
        message:
          "Deepgram refuses key checks from inside desktop apps — this does not block live streaming. Start Listen to test.",
        checkedKey: trimmed,
        checkedAt: now,
      };
    }
    return {
      status: "offline",
      message: "No internet connection right now — key saved locally and will verify once you are online",
      checkedKey: trimmed,
      checkedAt: now,
    };
  }
}

/**
 * Validates a Deepgram API key with a single lightweight `GET /v1/projects` call.
 * Returns `valid` (green), `invalid` (red + provider reason), or `offline` (amber, saved unverified).
 */
export async function validateDeepgramApiKey(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<ApiKeyValidationResult> {
  const trimmed = apiKey.trim();
  const now = new Date().toISOString();
  if (!trimmed) {
    return { status: "idle", message: "No key configured", checkedKey: "", checkedAt: now };
  }
  if (isNavigatorOffline()) {
    return {
      status: "offline",
      message: "No internet connection right now — key saved locally and will verify once you are online",
      checkedKey: trimmed,
      checkedAt: now,
    };
  }

  try {
    const resp = await fetchWithTimeout(
      "https://api.deepgram.com/v1/projects",
      {
        method: "GET",
        headers: {
          Authorization: `Token ${trimmed}`,
        },
      },
      8000,
      fetchImpl
    );
    if (resp.ok) {
      return {
        status: "valid",
        message: "Valid — Deepgram API connected",
        checkedKey: trimmed,
        checkedAt: now,
      };
    }

    let reason = resp.statusText || `HTTP ${resp.status}`;
    try {
      const payload = (await resp.json()) as { err_msg?: string; message?: string; err_code?: string };
      if (payload?.err_msg) reason = payload.err_msg;
      else if (payload?.message) reason = payload.message;
    } catch {
      // ignore non-JSON error bodies
    }

    return {
      status: "invalid",
      message: reason,
      checkedKey: trimmed,
      checkedAt: now,
    };
  } catch {
    // navigator.onLine is authoritative here: Gemini validation over the same network
    // succeeds, while Deepgram's REST endpoint refuses CORS preflights from desktop-app
    // origins (HTTP 400 "Origin is not allowed to make this request"), so an online PC
    // can never complete this HTTP check. Live streaming uses a WebSocket, which CORS
    // does not gate, so the badge must not read as "streaming is broken".
    if (!isNavigatorOffline()) {
      return {
        status: "offline",
        message:
          "Deepgram refuses key checks from inside desktop apps — this does not block live streaming. Start Listen to test.",
        checkedKey: trimmed,
        checkedAt: now,
      };
    }
    return {
      status: "offline",
      message: "No internet connection right now — key saved locally and will verify once you are online",
      checkedKey: trimmed,
      checkedAt: now,
    };
  }
}

/**
 * Strict Bug 9 gate: "Pass B: Armed" turns green ONLY after the current Gemini key
 * has genuinely passed live provider validation, never merely because text was typed.
 */
export function isPassBArmed(
  passBEnabled: boolean,
  geminiApiKey: string,
  validation: ApiKeyValidationResult
): boolean {
  const trimmed = geminiApiKey.trim();
  return (
    passBEnabled &&
    trimmed.length > 0 &&
    validation.status === "valid" &&
    validation.checkedKey === trimmed
  );
}
