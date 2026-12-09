/**
 * Connection health & idle-timeout protection (PRD P1 roadmap).
 *
 * Two jobs:
 *  1. A single, explicit connection-health classification the operator can read
 *     at a glance in the header: ONLINE / OFFLINE / NO SIGNAL.
 *  2. An idle-timeout that stops a long-running Listen session after a long
 *     stretch with no signal, protecting the hall PC from a silently hung
 *     worker (e.g. a mixer cable pulled out mid-service).
 */

export type ConnectionHealthStatus = "online" | "offline" | "degraded";

export const CONNECTION_STALE_AFTER_MS = 60_000;

/** Listen auto-stops after this many seconds with zero pipeline activity (30 minutes). */
export const LISTEN_IDLE_TIMEOUT_SECONDS = 30 * 60;

/**
 * Classify connection health.
 * - `online`: browser reports a connection and (when an online engine is active)
 *   the last engine event arrived within `staleAfterMs`.
 * - `degraded`: browser reports online, but an online engine has been running
 *   with no response for longer than `staleAfterMs` — likely a hung worker or a
 *   half-broken uplink.
 * - `offline`: the browser reports no connection.
 * When no online engine is active (`onlineEngineActive: false`), browser
 * state alone decides: an offline Whisper service needs no uplink.
 */
export function classifyConnection(params: {
  browserOnline: boolean;
  onlineEngineActive: boolean;
  lastOnlineEngineEventAtMs: number | null;
  now: number;
  staleAfterMs?: number;
}): ConnectionHealthStatus {
  const { browserOnline, onlineEngineActive, lastOnlineEngineEventAtMs, now } = params;
  const staleAfterMs = params.staleAfterMs ?? CONNECTION_STALE_AFTER_MS;
  if (!browserOnline) return "offline";
  if (onlineEngineActive && lastOnlineEngineEventAtMs !== null) {
    return now - lastOnlineEngineEventAtMs <= staleAfterMs ? "online" : "degraded";
  }
  return "online";
}

/** Human label for the header pill. */
export function connectionStatusLabel(status: ConnectionHealthStatus): string {
  switch (status) {
    case "online":
      return "READY";
    case "offline":
      return "OFFLINE";
    case "degraded":
      return "NO SIGNAL";
  }
}

/** Seconds since the last pipeline activity while a Listen session is running. */
export function listenIdleSeconds(
  lastActivityAtMs: number | null,
  startedAtMs: number,
  now: number,
): number {
  const anchor = lastActivityAtMs ?? startedAtMs;
  return Math.max(0, Math.floor((now - anchor) / 1000));
}

/** True when a running Listen session has been idle long enough to auto-stop. */
export function shouldAutoStopListening(
  lastActivityAtMs: number | null,
  startedAtMs: number,
  now: number,
  timeoutSeconds = LISTEN_IDLE_TIMEOUT_SECONDS,
): boolean {
  return listenIdleSeconds(lastActivityAtMs, startedAtMs, now) >= timeoutSeconds;
}
