use serde::{Deserialize, Serialize};
use std::net::UdpSocket;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

pub const DEFAULT_REMOTE_HTTP_PORT: u16 = 17891;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteServerInfo {
    pub lan_ip: String,
    pub http_port: u16,
    pub ws_port: u16,
    pub remote_url: String,
    pub stage_url: String,
    pub obs_url: String,
}

/// Detects the booth PC's active local Wi-Fi/Ethernet LAN IPv4 address without internet traffic.
pub fn detect_lan_ip() -> String {
    if let Ok(socket) = UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("8.8.8.8:80").is_ok() {
            if let Ok(local_addr) = socket.local_addr() {
                return local_addr.ip().to_string();
            }
        }
    }
    "127.0.0.1".to_string()
}

pub fn build_remote_info(ws_port: u16) -> RemoteServerInfo {
    let lan_ip = detect_lan_ip();
    RemoteServerInfo {
        remote_url: format!("http://{}:{}/", lan_ip, DEFAULT_REMOTE_HTTP_PORT),
        stage_url: format!("http://{}:{}/stage", lan_ip, DEFAULT_REMOTE_HTTP_PORT),
        obs_url: format!("http://{}:{}/obs", lan_ip, DEFAULT_REMOTE_HTTP_PORT),
        lan_ip,
        http_port: DEFAULT_REMOTE_HTTP_PORT,
        ws_port,
    }
}

/// Spawns a lightweight local HTTP server on port 17891 serving a zero-install mobile
/// Phone/Tablet Remote deck that connects straight to the WebSocket Event Bus on `ws_port`.
pub fn spawn_mobile_remote_http(ws_port: u16) {
    let bind_addr = format!("0.0.0.0:{}", DEFAULT_REMOTE_HTTP_PORT);
    tauri::async_runtime::spawn(async move {
        let listener = match TcpListener::bind(&bind_addr).await {
            Ok(l) => l,
            Err(err) => {
                eprintln!("[RemoteHTTP] Failed to bind {}: {}", bind_addr, err);
                return;
            }
        };

        while let Ok((mut stream, _)) = listener.accept().await {
            tauri::async_runtime::spawn(async move {
                let mut buf = [0u8; 1024];
                let _ = stream.read(&mut buf).await;
                let html = mobile_remote_html(ws_port);
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html.len(),
                    html
                );
                let _ = stream.write_all(resp.as_bytes()).await;
            });
        }
    });
}

fn mobile_remote_html(ws_port: u16) -> String {
    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<title>Jewel City Presenter — Phone Remote</title>
<style>
  *{{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,sans-serif}}
  body{{margin:0;background:#0a0a0c;color:#fbf7f0;padding:16px;display:flex;flex-direction:column;gap:14px;min-height:100vh}}
  .hdr{{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #2b1a20;padding-bottom:10px}}
  .brand{{font-weight:800;letter-spacing:.12em;color:#d4af37;font-size:14px}}
  .badge{{font-size:11px;padding:3px 8px;border-radius:99px;background:#1e293b;color:#94a3b8}}
  .badge.ok{{background:#064e3b;color:#6ee7b7}}
  .card{{background:#18090e;border:1px solid #5b1426;border-radius:14px;padding:14px}}
  .lbl{{font-size:10px;text-transform:uppercase;letter-spacing:.1em;color:#d4af37;margin-bottom:6px}}
  .slide{{font-size:18px;line-height:1.4;white-space:pre-line;min-height:76px}}
  .grid2{{display:grid;grid-template-columns:1fr 1fr;gap:10px}}
  .grid4{{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}}
  button{{border:none;border-radius:12px;padding:16px 10px;font-size:15px;font-weight:700;cursor:pointer}}
  .primary{{background:#d4af37;color:#24060f}}
  .sec{{background:#1f1f24;color:#fbf7f0;border:1px solid #333}}
  .row{{display:flex;gap:8px}}
  input{{flex:1;background:#141418;border:1px solid #333;border-radius:10px;padding:12px;color:#fff;font-size:15px}}
</style>
</head>
<body>
  <div class="hdr">
    <div class="brand">JEWEL CITY REMOTE</div>
    <div id="st" class="badge">Connecting...</div>
  </div>
  <div class="card">
    <div id="item" class="lbl">LIVE OUTPUT</div>
    <div id="body" class="slide">Waiting for sync from Booth PC...</div>
  </div>
  <div class="grid2">
    <button class="sec" onclick="cmd('prev')">◀ Prev</button>
    <button class="primary" onclick="cmd('next')">Next ▶</button>
  </div>
  <div class="grid4">
    <button class="sec" onclick="cmd('live')">LIVE</button>
    <button class="sec" onclick="cmd('black')">Black</button>
    <button class="sec" onclick="cmd('clear')">Clear</button>
    <button class="sec" onclick="cmd('logo')">Logo</button>
  </div>
  <div class="row">
    <input id="ref" placeholder="Jump scripture (e.g. John 3:16)"/>
    <button class="primary" style="padding:12px 16px" onclick="jump()">Go</button>
  </div>
  <div class="row">
    <input id="pin" type="password" inputmode="numeric" maxlength="6" placeholder="Booth PIN (if set)"/>
    <button class="sec" style="padding:12px 16px" onclick="cmd('cycle_translation')">Switch Bible</button>
  </div>
<script>
const wsUrl = 'ws://' + location.hostname + ':{ws_port}';
let ws;
function connect(){{
  ws = new WebSocket(wsUrl);
  ws.onopen = () => {{
    const s = document.getElementById('st'); s.textContent = 'CONNECTED'; s.className = 'badge ok';
    ws.send(JSON.stringify({{type:'REQUEST_SYNC'}}));
  }};
  ws.onmessage = (e) => {{
    try {{
      const msg = JSON.parse(e.data);
      if (msg.type === 'STATE_SYNC') {{
        const p = msg.payload;
        document.getElementById('item').textContent = (p.outputMode||'').toUpperCase() + ' • ' + (p.liveItemTitle||'Standby');
        document.getElementById('body').textContent = p.liveSlide ? (p.liveSlide.body || p.liveSlide.label) : 'No active slide';
      }}
    }} catch {{}}
  }};
  ws.onclose = () => {{
    const s = document.getElementById('st'); s.textContent = 'Reconnecting...'; s.className = 'badge';
    setTimeout(connect, 1800);
  }};
}}
function cmd(command, scriptureQuery){{
  if (!ws || ws.readyState !== 1) return;
  const pin = document.getElementById('pin').value.trim();
  ws.send(JSON.stringify({{type:'REMOTE_COMMAND', payload:{{command, pin: pin || undefined, scriptureQuery}}}}));
}}
function jump(){{
  const el = document.getElementById('ref');
  if (!el.value.trim()) return;
  cmd('jump_scripture', el.value.trim());
  el.value = '';
}}
connect();
</script>
</body>
</html>"#
    )
}
