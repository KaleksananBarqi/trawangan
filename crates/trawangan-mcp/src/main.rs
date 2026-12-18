//! Binary pendamping tipis `trawangan-mcp` sebagai proxy `stdio`-to-Streamable-HTTP konkuren
//! untuk klien MCP berbasis subprocess (Claude Desktop, Cursor, dsb.).
//! Mendukung streaming SSE `subscriptions/listen` paralel dengan request lain, serta `notifications/cancelled`.
//! Seluruh pesan diagnostik wajib diarahkan ke `stderr` agar `stdout` murni berisi JSON-RPC.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::Mutex;
use tokio::task::AbortHandle;

const APP_IDENTIFIER: &str = "com.trawangan.app";
const RUNTIME_FILENAME: &str = "mcp-runtime.json";
const DEFAULT_PROTOCOL_VERSION: &str = "2026-07-28";

/// Struktur isi berkas `<app_data_dir>/mcp-runtime.json` yang ditulis oleh aplikasi desktop `trawangan`.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpRuntimeInfo {
    pub port: u16,
    pub pid: u32,
    pub token: String,
}

/// Keadaan sesi ringan proxy untuk mendukung klien `2025-11-25` maupun stateless `2026-07-28`.
#[derive(Debug, Default)]
pub struct ProxySessionState {
    pub protocol_version: Option<String>,
    pub mcp_session_id: Option<String>,
}

/// Menentukan lokasi `mcp-runtime.json` sesuai konvensi `app_data_dir` Tauri (`com.trawangan.app`).
pub fn resolve_runtime_path() -> PathBuf {
    if let Ok(override_path) = std::env::var("TRAWANGAN_MCP_RUNTIME_PATH") {
        let trimmed = override_path.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Some(base) = dirs::data_dir().or_else(dirs::config_dir) {
        return base.join(APP_IDENTIFIER).join(RUNTIME_FILENAME);
    }
    PathBuf::from(RUNTIME_FILENAME)
}

/// Membentuk pesan error JSON-RPC yang ramah LLM ketika aplikasi `trawangan` sedang tutup atau MCP nonaktif.
pub fn offline_jsonrpc_error(id: Option<Value>, detail: &str) -> Option<String> {
    let req_id = id?;
    let payload = json!({
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {
            "code": -32001,
            "message": format!(
                "trawangan desktop app is not running or Local MCP Bridge is disabled. \
                 Please launch trawangan and enable Local MCP Bridge in Settings -> MCP. ({detail})"
            )
        }
    });
    serde_json::to_string(&payload).ok()
}

/// Mengekstrak pasangan `(Mcp-Method, Mcp-Name)` dari payload JSON-RPC.
fn extract_mcp_headers(msg: &Value) -> (Option<String>, Option<String>) {
    let method = msg
        .get("method")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let name = match method.as_deref() {
        Some("tools/call") | Some("prompts/get") => msg
            .get("params")
            .and_then(|p| p.get("name"))
            .and_then(|v| v.as_str())
            .map(str::to_string),
        Some("resources/read") => msg
            .get("params")
            .and_then(|p| p.get("uri"))
            .and_then(|v| v.as_str())
            .map(str::to_string),
        _ => None,
    };
    (method, name)
}

/// Memproses buffer SSE inkremental dan mengeluarkan setiap blok event JSON yang sudah selesai.
fn drain_sse_events(buffer: &mut String, flush_tail: bool) -> Vec<String> {
    let mut results = Vec::new();
    let normalized = buffer.replace("\r\n", "\n");
    *buffer = normalized;

    while let Some(sep_idx) = buffer.find("\n\n") {
        let block = buffer[..sep_idx].to_string();
        buffer.drain(..sep_idx + 2);
        if let Some(json_line) = parse_sse_block(&block) {
            results.push(json_line);
        }
    }

    if flush_tail && !buffer.trim().is_empty() {
        let tail = std::mem::take(buffer);
        if let Some(json_line) = parse_sse_block(&tail) {
            results.push(json_line);
        }
    }

    results
}

fn parse_sse_block(block: &str) -> Option<String> {
    let mut data_buf = String::new();
    for line in block.lines() {
        if let Some(rest) = line.strip_prefix("data:") {
            if !data_buf.is_empty() {
                data_buf.push('\n');
            }
            data_buf.push_str(rest.trim_start());
        }
    }
    let trimmed = data_buf.trim();
    if trimmed.is_empty() {
        return None;
    }
    let val = serde_json::from_str::<Value>(trimmed).ok()?;
    serde_json::to_string(&val).ok()
}

/// Menulis satu atau beberapa baris JSON-RPC ke sink output dengan penguncian mutex.
async fn write_lines<W: AsyncWrite + Unpin>(sink: &Arc<Mutex<W>>, lines: &[String]) {
    if lines.is_empty() {
        return;
    }
    let mut out = sink.lock().await;
    for line in lines {
        if let Err(err) = out.write_all(line.as_bytes()).await {
            eprintln!("[trawangan-mcp] Gagal menulis ke stdout: {err}");
            return;
        }
        if let Err(err) = out.write_all(b"\n").await {
            eprintln!("[trawangan-mcp] Gagal menulis newline ke stdout: {err}");
            return;
        }
    }
    if let Err(err) = out.flush().await {
        eprintln!("[trawangan-mcp] Gagal flush stdout: {err}");
    }
}

/// Mengirim satu request JSON-RPC ke server HTTP dan mengalirkan respons (JSON tunggal atau SSE bertahap) ke `sink`.
pub async fn forward_jsonrpc_streaming<W: AsyncWrite + Unpin>(
    raw_line: &str,
    client: &reqwest::Client,
    runtime_path: &Path,
    session: &Arc<Mutex<ProxySessionState>>,
    sink: &Arc<Mutex<W>>,
) {
    let trimmed = raw_line.trim();
    if trimmed.is_empty() {
        return;
    }

    let msg: Value = match serde_json::from_str(trimmed) {
        Ok(v) => v,
        Err(err) => {
            let parse_err = json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": {
                    "code": -32700,
                    "message": format!("Parse error: {err}")
                }
            });
            if let Ok(line) = serde_json::to_string(&parse_err) {
                write_lines(sink, &[line]).await;
            }
            return;
        }
    };

    let req_id = msg.get("id").cloned();

    let (proto_version, session_id_hdr) = {
        let mut s = session.lock().await;
        if let Some(ver) = msg
            .get("params")
            .and_then(|p| p.get("_meta"))
            .and_then(|m| m.get("io.modelcontextprotocol/protocolVersion"))
            .and_then(|v| v.as_str())
            .or_else(|| {
                msg.get("params")
                    .and_then(|p| p.get("protocolVersion"))
                    .and_then(|v| v.as_str())
            })
        {
            s.protocol_version = Some(ver.to_string());
        }
        (
            s.protocol_version
                .clone()
                .unwrap_or_else(|| DEFAULT_PROTOCOL_VERSION.to_string()),
            s.mcp_session_id.clone(),
        )
    };

    let runtime_raw = match std::fs::read_to_string(runtime_path) {
        Ok(raw) => raw,
        Err(err) => {
            if let Some(err_line) =
                offline_jsonrpc_error(req_id, &format!("runtime file unavailable: {err}"))
            {
                write_lines(sink, &[err_line]).await;
            }
            return;
        }
    };

    let runtime: McpRuntimeInfo = match serde_json::from_str(&runtime_raw) {
        Ok(info) => info,
        Err(err) => {
            if let Some(err_line) =
                offline_jsonrpc_error(req_id, &format!("invalid runtime file: {err}"))
            {
                write_lines(sink, &[err_line]).await;
            }
            return;
        }
    };

    let endpoint = format!("http://127.0.0.1:{}/mcp", runtime.port);
    let (mcp_method, mcp_name) = extract_mcp_headers(&msg);

    let mut req = client
        .post(&endpoint)
        .header("Accept", "application/json, text/event-stream")
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", runtime.token))
        .header("MCP-Protocol-Version", &proto_version);

    if let Some(ref method) = mcp_method {
        req = req.header("Mcp-Method", method);
    }
    if let Some(ref name) = mcp_name {
        req = req.header("Mcp-Name", name);
    }
    if let Some(ref sid) = session_id_hdr {
        req = req.header("Mcp-Session-Id", sid);
    }

    let mut resp = match req.body(trimmed.to_string()).send().await {
        Ok(r) => r,
        Err(err) => {
            if let Some(err_line) =
                offline_jsonrpc_error(req_id, &format!("connection failed: {err}"))
            {
                write_lines(sink, &[err_line]).await;
            }
            return;
        }
    };

    if let Some(sid) = resp
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
    {
        session.lock().await.mcp_session_id = Some(sid);
    }

    let status = resp.status();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();

    if status == reqwest::StatusCode::ACCEPTED {
        return;
    }

    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        if let Some(id) = req_id {
            let err_payload = json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": {
                    "code": -32002,
                    "message": format!("HTTP {} from trawangan Local MCP Bridge: {}", status.as_u16(), err_body.trim())
                }
            });
            if let Ok(line) = serde_json::to_string(&err_payload) {
                write_lines(sink, &[line]).await;
            }
        }
        return;
    }

    if content_type.contains("text/event-stream") {
        let mut sse_buf = String::new();
        while let Ok(Some(chunk)) = resp.chunk().await {
            sse_buf.push_str(&String::from_utf8_lossy(&chunk));
            let ready = drain_sse_events(&mut sse_buf, false);
            write_lines(sink, &ready).await;
        }
        let tail = drain_sse_events(&mut sse_buf, true);
        write_lines(sink, &tail).await;
        return;
    }

    if let Ok(body_text) = resp.text().await {
        if let Ok(val) = serde_json::from_str::<Value>(body_text.trim()) {
            if let Ok(compact) = serde_json::to_string(&val) {
                write_lines(sink, &[compact]).await;
            }
        }
    }
}

fn json_id_key(val: &Value) -> Option<String> {
    if val.is_null() {
        None
    } else {
        serde_json::to_string(val).ok()
    }
}

#[tokio::main]
async fn main() {
    let runtime_path = Arc::new(resolve_runtime_path());
    // Tanpa timeout global keras agar stream `subscriptions/listen` berumur panjang tetap hidup.
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(5))
        .build()
        .unwrap_or_default();

    let stdin = tokio::io::stdin();
    let stdout = Arc::new(Mutex::new(tokio::io::stdout()));
    let session = Arc::new(Mutex::new(ProxySessionState::default()));
    let inflight: Arc<Mutex<HashMap<String, AbortHandle>>> = Arc::new(Mutex::new(HashMap::new()));
    let mut lines = BufReader::new(stdin).lines();

    while let Ok(Some(line)) = lines.next_line().await {
        if line.trim().is_empty() {
            continue;
        }

        // Tangani pembatalan stream (`notifications/cancelled`) terhadap request aktif
        if let Ok(parsed) = serde_json::from_str::<Value>(&line) {
            if parsed.get("method").and_then(|v| v.as_str()) == Some("notifications/cancelled") {
                if let Some(target_key) = parsed
                    .get("params")
                    .and_then(|p| p.get("requestId"))
                    .and_then(json_id_key)
                {
                    if let Some(abort) = inflight.lock().await.remove(&target_key) {
                        abort.abort();
                    }
                }
                continue;
            }

            let id_key = parsed.get("id").and_then(json_id_key);
            let c = client.clone();
            let rp = runtime_path.clone();
            let sess = session.clone();
            let out = stdout.clone();
            let inflight_ref = inflight.clone();
            let id_key_done = id_key.clone();

            let handle = tokio::spawn(async move {
                forward_jsonrpc_streaming(&line, &c, &rp, &sess, &out).await;
                if let Some(k) = id_key_done {
                    inflight_ref.lock().await.remove(&k);
                }
            });

            if let Some(k) = id_key {
                inflight.lock().await.insert(k, handle.abort_handle());
            }
        } else {
            forward_jsonrpc_streaming(&line, &client, &runtime_path, &session, &stdout).await;
        }
    }

    // Saat stdin ditutup, batalkan seluruh stream yang masih terbuka
    let handles: Vec<AbortHandle> = inflight.lock().await.drain().map(|(_, h)| h).collect();
    for h in handles {
        h.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn run_line_to_vec(
        line: &str,
        client: &reqwest::Client,
        runtime_path: &Path,
        session: &Arc<Mutex<ProxySessionState>>,
    ) -> Vec<String> {
        let buf = Arc::new(Mutex::new(Vec::<u8>::new()));
        forward_jsonrpc_streaming(line, client, runtime_path, session, &buf).await;
        let bytes = buf.lock().await;
        String::from_utf8_lossy(&bytes)
            .lines()
            .map(str::to_string)
            .collect()
    }

    #[tokio::test]
    async fn test_offline_returns_llm_friendly_error_when_runtime_missing() {
        let missing_path = std::env::temp_dir().join("non_existent_trawangan_mcp_runtime.json");
        let _ = std::fs::remove_file(&missing_path);
        let client = reqwest::Client::new();
        let session = Arc::new(Mutex::new(ProxySessionState::default()));

        let req = r#"{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}"#;
        let out = run_line_to_vec(req, &client, &missing_path, &session).await;
        assert_eq!(out.len(), 1);
        let parsed: Value = serde_json::from_str(&out[0]).unwrap();
        assert_eq!(parsed["id"], json!(1));
        assert_eq!(parsed["error"]["code"], json!(-32001));
        let msg = parsed["error"]["message"].as_str().unwrap();
        assert!(msg.contains("trawangan desktop app is not running"));
        assert!(msg.contains("Settings -> MCP"));
    }

    #[tokio::test]
    async fn test_proxy_streams_multiple_sse_events_incrementally() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let runtime_path =
            std::env::temp_dir().join(format!("trawangan_mcp_proxy_test_{}.json", std::process::id()));
        std::fs::write(
            &runtime_path,
            serde_json::to_string(&McpRuntimeInfo {
                port,
                pid: std::process::id(),
                token: "test-secret-token".to_string(),
            })
            .unwrap(),
        )
        .unwrap();

        let server_task = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let n = socket.read(&mut buf).await.unwrap();
            let req_text = String::from_utf8_lossy(&buf[..n]).to_lowercase();
            assert!(req_text.contains("authorization: bearer test-secret-token"));
            assert!(req_text.contains("mcp-method: subscriptions/listen"));

            let headers = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n";
            socket.write_all(headers.as_bytes()).await.unwrap();

            let ev1 = "data: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/subscriptions/acknowledged\",\"params\":{}}\n\n";
            let chunk1 = format!("{:x}\r\n{}\r\n", ev1.len(), ev1);
            socket.write_all(chunk1.as_bytes()).await.unwrap();
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;

            let ev2 = "data: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/resources/updated\",\"params\":{\"uri\":\"trawangan://alerts/list\"}}\n\n";
            let chunk2 = format!("{:x}\r\n{}\r\n0\r\n\r\n", ev2.len(), ev2);
            socket.write_all(chunk2.as_bytes()).await.unwrap();
        });

        let client = reqwest::Client::new();
        let session = Arc::new(Mutex::new(ProxySessionState::default()));
        let req = r#"{"jsonrpc":"2.0","id":42,"method":"subscriptions/listen","params":{}}"#;
        let out = run_line_to_vec(req, &client, &runtime_path, &session).await;

        server_task.await.unwrap();
        let _ = std::fs::remove_file(&runtime_path);

        assert_eq!(out.len(), 2);
        let p1: Value = serde_json::from_str(&out[0]).unwrap();
        let p2: Value = serde_json::from_str(&out[1]).unwrap();
        assert_eq!(p1["method"], json!("notifications/subscriptions/acknowledged"));
        assert_eq!(p2["method"], json!("notifications/resources/updated"));
        assert_eq!(p2["params"]["uri"], json!("trawangan://alerts/list"));
    }
}
