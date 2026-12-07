/**
 * Dynamic Gemini Flash model resolver.
 * Prevents hardcoded model names (e.g. `gemini-2.5-flash`) from failing with HTTP 404
 * when Google retires, renames, or regionalizes a model version on a given API key.
 */

const PREFERRED_FLASH_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-flash-latest",
  "gemini-1.5-flash",
];

const cachedModelByKey = new Map<string, string>();

interface GeminiModelsListResponse {
  models?: {
    name?: string;
    supportedGenerationMethods?: string[];
  }[];
}

export function clearCachedGeminiModel(apiKey?: string): void {
  if (apiKey) {
    cachedModelByKey.delete(apiKey.trim());
  } else {
    cachedModelByKey.clear();
  }
}

export function getCachedOrDefaultGeminiModel(apiKey: string): string {
  return cachedModelByKey.get(apiKey.trim()) ?? PREFERRED_FLASH_MODELS[0];
}

/**
 * Queries `GET /v1beta/models` using the user's `x-goog-api-key` and selects the best
 * `generateContent`-capable Flash model actually available on their key.
 */
export async function discoverActiveGeminiFlashModel(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<string> {
  const key = apiKey.trim();
  if (!key) return PREFERRED_FLASH_MODELS[0];

  try {
    const resp = await fetchImpl(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
      {
        method: "GET",
        headers: { "x-goog-api-key": key },
        signal,
      }
    );
    if (!resp.ok) {
      return PREFERRED_FLASH_MODELS[0];
    }
    const payload = (await resp.json()) as GeminiModelsListResponse;
    const available = (payload.models ?? [])
      .filter((m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent")
      )
      .map((m) => (m.name ?? "").replace(/^models\//, "").trim())
      .filter(Boolean);

    if (available.length === 0) {
      return PREFERRED_FLASH_MODELS[0];
    }

    // 1. Check preferred list in order (exact match first)
    for (const pref of PREFERRED_FLASH_MODELS) {
      if (available.includes(pref)) {
        cachedModelByKey.set(key, pref);
        return pref;
      }
    }

    // 2. Otherwise pick the newest non-image/non-tts/non-thinking-only Gemini Flash model
    const flashCandidates = available
      .filter((name) => {
        const lower = name.toLowerCase();
        return (
          lower.startsWith("gemini-") &&
          lower.includes("flash") &&
          !lower.includes("image") &&
          !lower.includes("tts") &&
          !lower.includes("audio-only") &&
          !lower.includes("embedding")
        );
      })
      .sort((a, b) => b.localeCompare(a));

    const chosen = flashCandidates[0] ?? available.find((n) => n.startsWith("gemini-")) ?? available[0];
    cachedModelByKey.set(key, chosen);
    return chosen;
  } catch {
    return PREFERRED_FLASH_MODELS[0];
  }
}

/**
 * Executes a Gemini `generateContent` POST request against the cached/default Flash model,
 * and if Google returns HTTP 404 (model retired/unavailable on this key), automatically
 * discovers the active Flash model from `/v1beta/models` and retries once seamlessly.
 */
export async function postGeminiGenerateContent(params: {
  apiKey: string;
  body: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<{ response: Response; model: string }> {
  const fetcher = params.fetchImpl ?? fetch;
  const key = params.apiKey.trim();

  const callModel = async (model: string): Promise<Response> => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;
    return fetcher(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      signal: params.signal,
      body: JSON.stringify(params.body),
    });
  };

  let model = getCachedOrDefaultGeminiModel(key);
  let response = await callModel(model);

  if (response.status === 404) {
    clearCachedGeminiModel(key);
    const discovered = await discoverActiveGeminiFlashModel(key, fetcher, params.signal);
    if (discovered && discovered !== model) {
      model = discovered;
      response = await callModel(model);
    }
  }

  // Some older Flash models (e.g. gemini-2.0-flash) reject `thinkingConfig` with HTTP 400;
  // strip `thinkingConfig` and retry once transparently.
  if (
    response.status === 400 &&
    params.body.generationConfig &&
    typeof params.body.generationConfig === "object" &&
    "thinkingConfig" in (params.body.generationConfig as Record<string, unknown>)
  ) {
    const { thinkingConfig: _drop, ...restGen } = params.body
      .generationConfig as Record<string, unknown>;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;
    response = await fetcher(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      signal: params.signal,
      body: JSON.stringify({ ...params.body, generationConfig: restGen }),
    });
  }

  return { response, model };
}

/** Extracts a concise human-readable error message from a non-OK Gemini HTTP response. */
export async function readGeminiErrorDetail(resp: Response, model: string): Promise<string> {
  try {
    const payload = (await resp.json()) as { error?: { message?: string; status?: string } };
    if (payload?.error?.message) {
      return `HTTP ${resp.status} (${model}): ${payload.error.message}`;
    }
  } catch {
    // ignore non-JSON body
  }
  return `HTTP ${resp.status} (${model})`;
}
