import { BusEvent } from "../types/domain";
import { isTauriRuntime, tauriGetBusPort, tauriPublishBusEvent } from "./tauriBridge";

const CHANNEL_NAME = "jewel-city-presenter-bus";

type BusListener = (event: BusEvent) => void;

/**
 * Unified local event bus:
 * - In Tauri 2: connects to Rust's local WebSocket server (ws://127.0.0.1:17890)
 *   AND mirrors over BroadcastChannel for instant zero-hop same-origin delivery.
 * - In browser dev mode: uses BroadcastChannel seamlessly so Main Output and Stage Display
 *   windows stay synchronized in real time.
 */
class PresentationEventBus {
  private bc: BroadcastChannel | null = null;
  private ws: WebSocket | null = null;
  private listeners = new Set<BusListener>();
  private reconnectTimer: number | null = null;
  private started = false;

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;

    if ("BroadcastChannel" in window) {
      try {
        this.bc = new BroadcastChannel(CHANNEL_NAME);
        this.bc.onmessage = (ev) => {
          if (ev.data && typeof ev.data === "object" && "type" in ev.data) {
            this.dispatch(ev.data as BusEvent);
          }
        };
      } catch {
        this.bc = null;
      }
    }

    if (isTauriRuntime()) {
      void this.connectWebSocket();
    }
  }

  private async connectWebSocket(): Promise<void> {
    try {
      const port = await tauriGetBusPort();
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      this.ws = ws;

      ws.onopen = () => {
        try {
          ws.send(JSON.stringify({ type: "REQUEST_SYNC" }));
        } catch {
          // ignore send race
        }
      };

      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as BusEvent;
          this.dispatch(parsed);
        } catch {
          // ignore malformed event
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect cleanly
      };

      ws.onclose = () => {
        this.ws = null;
        if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => {
          void this.connectWebSocket();
        }, 1500);
      };
    } catch {
      // BroadcastChannel remains active as fallback
    }
  }

  private dispatch(event: BusEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  subscribe(listener: BusListener): () => void {
    this.start();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(event: BusEvent): void {
    this.start();
    if (this.bc) {
      try {
        this.bc.postMessage(event);
      } catch {
        // ignore closed channel
      }
    }
    if (isTauriRuntime()) {
      void tauriPublishBusEvent(event);
    } else if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(event));
    }
  }
}

export const presentationBus = new PresentationEventBus();
