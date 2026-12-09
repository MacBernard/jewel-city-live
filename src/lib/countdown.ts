export interface CountdownReadout {
  /** e.g. "05:32", "1:04:59", "-00:07" once expired. */
  text: string;
  expired: boolean;
  remainingSec: number;
}

/**
 * Formats a target-epoch countdown (EasyWorship-style Stage Timer) for display on the
 * main output, the stage display, and the operator card. Negative remaining time is
 * reported as expired rather than hidden so the alert can fire on it.
 */
export function countdownReadout(targetEpochMs: number, nowMs: number): CountdownReadout {
  const remainingSec = Math.round((targetEpochMs - nowMs) / 1000);
  const expired = remainingSec < 0;
  const abs = Math.abs(remainingSec);
  const hours = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const pad = (n: number): string => String(n).padStart(2, "0");
  const body = hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  return { text: expired ? `-${body}` : body, expired, remainingSec };
}
