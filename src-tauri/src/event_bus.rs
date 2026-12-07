use futures_util::{SinkExt, StreamExt};
use serde_json::Value;
use std::sync::{Arc, RwLock};
use tokio::net::TcpListener;
use tokio::sync::broadcast;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;

pub const DEFAULT_BUS_PORT: u16 = 17890;

#[derive(Clone)]
pub struct EventBus {
    tx: broadcast::Sender<String>,
    latest_state: Arc<RwLock<Option<String>>>,
    pub port: u16,
}

impl EventBus {
    pub fn new(port: u16) -> Self {
        let (tx, _) = broadcast::channel(128);
        Self {
            tx,
            latest_state: Arc::new(RwLock::new(None)),
            port,
        }
    }

    /// Broadcast a JSON event envelope to all connected Output, Stage, and LAN subscribers.
    pub fn publish(&self, event: &Value) {
        if let Ok(serialized) = serde_json::to_string(event) {
            if event.get("type").and_then(|v| v.as_str()) == Some("STATE_SYNC") {
                if let Ok(mut guard) = self.latest_state.write() {
                    *guard = Some(serialized.clone());
                }
            }
            let _ = self.tx.send(serialized);
        }
    }

    pub fn spawn_server(&self, allow_lan: bool) {
        let bind_addr = if allow_lan {
            format!("0.0.0.0:{}", self.port)
        } else {
            format!("127.0.0.1:{}", self.port)
        };
        let tx = self.tx.clone();
        let latest_state = self.latest_state.clone();

        tauri::async_runtime::spawn(async move {
            let listener = match TcpListener::bind(&bind_addr).await {
                Ok(l) => l,
                Err(err) => {
                    eprintln!("[EventBus] Failed to bind {}: {}", bind_addr, err);
                    return;
                }
            };

            while let Ok((stream, _peer)) = listener.accept().await {
                let mut rx = tx.subscribe();
                let tx_in = tx.clone();
                let latest = latest_state.clone();

                tauri::async_runtime::spawn(async move {
                    let ws_stream = match accept_async(stream).await {
                        Ok(ws) => ws,
                        Err(_) => return,
                    };
                    let (mut write, mut read) = ws_stream.split();

                    // Immediately sync newly connected displays / LAN clients (drop RwLock guard before .await)
                    let initial_snapshot = latest.read().ok().and_then(|guard| guard.clone());
                    if let Some(snapshot) = initial_snapshot {
                        let _ = write.send(Message::Text(snapshot)).await;
                    }

                    let send_task = tauri::async_runtime::spawn(async move {
                        while let Ok(msg) = rx.recv().await {
                            if write.send(Message::Text(msg)).await.is_err() {
                                break;
                            }
                        }
                    });

                    while let Some(Ok(incoming)) = read.next().await {
                        if let Message::Text(text) = incoming {
                            // Forward remote commands (Phase 4 phone remote / secondary operator)
                            if let Ok(val) = serde_json::from_str::<Value>(&text) {
                                if val.get("type").and_then(|v| v.as_str()) == Some("STATE_SYNC") {
                                    if let Ok(mut guard) = latest.write() {
                                        *guard = Some(text.clone());
                                    }
                                }
                                let _ = tx_in.send(text);
                            }
                        }
                    }

                    send_task.abort();
                });
            }
        });
    }
}
