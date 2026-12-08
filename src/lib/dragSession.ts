import { DragItemPayload } from "../types/domain";

/**
 * In-memory mirror of the active HTML5 drag payload (B21).
 * Windows WebView2 occasionally strips custom MIME types during fast drags;
 * keeping an authoritative in-memory copy guarantees first-time drops and
 * instant clean cancellation on dragend / Escape.
 */
let activeDragPayload: DragItemPayload | null = null;

export function setActiveDragPayload(payload: DragItemPayload | null): void {
  activeDragPayload = payload;
}

export function getActiveDragPayload(): DragItemPayload | null {
  return activeDragPayload;
}

export function clearActiveDragPayload(): void {
  activeDragPayload = null;
}
