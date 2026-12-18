//! Tauri IPC Commands untuk mengontrol siklus hidup Local MCP Bridge
//! serta menyinkronkan `MCP Live State Mirror` dari frontend Svelte.

use crate::mcp::config::{
    generate_bearer_token, remove_runtime_file, save_config, DEFAULT_MCP_PORT,
};
use crate::mcp::security::bind_and_spawn_mcp_server;
use crate::mcp::state::{
    detect_trawangan_mcp_binary_path, McpActivityEntry, McpDomainEvent, McpLiveSnapshot,
    McpServerState, McpStatusPayload, MAX_MCP_SUBSCRIBERS,
};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use std::time::Instant;
use tauri::State;

/// Membangun payload status MCP untuk Settings Tab UI.
pub fn build_status_payload(state: &McpServerState) -> McpStatusPayload {
    let cfg = state.config.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let running_guard = state.running.lock().unwrap_or_else(|e| e.into_inner());
    let last_error = state
        .last_error
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();

    let active_port = running_guard.as_ref().map(|r| r.bound_port);
    let is_running = running_guard.is_some();
    let endpoint_url = active_port.map(|p| format!("http://127.0.0.1:{p}/mcp"));
    let runtime_file_path = state
        .ctx
        .app_data_dir
        .join(crate::mcp::config::MCP_RUNTIME_FILENAME)
        .to_string_lossy()
        .to_string();

    McpStatusPayload {
        enabled: cfg.enabled,
        allow_mutations: cfg.allow_mutations,
        running: is_running,
        configured_port: cfg.port,
        active_port,
        token: cfg.token,
        endpoint_url,
        runtime_file_path,
        last_error,
        active_subscribers: state.ctx.active_subscribers.load(Ordering::SeqCst),
        max_subscribers: MAX_MCP_SUBSCRIBERS,
        proxy_binary_path: detect_trawangan_mcp_binary_path(),
    }
}

/// Menghentikan server MCP aktif secara bersih dan menghapus `mcp-runtime.json`.
pub async fn stop_mcp_server(state: &McpServerState) {
    let prev = {
        let mut guard = state.running.lock().unwrap_or_else(|e| e.into_inner());
        guard.take()
    };
    if let Some(running) = prev {
        running.cancel.cancel();
        let _ = tokio::time::timeout(std::time::Duration::from_secs(2), running.task).await;
    }
    remove_runtime_file(&state.ctx.app_data_dir);
}

/// Menyalakan server MCP sesuai konfigurasi saat ini (jika belum berjalan).
pub async fn start_mcp_server(state: &McpServerState) -> Result<(), String> {
    stop_mcp_server(state).await;

    let cfg = {
        let mut guard = state.config.lock().unwrap_or_else(|e| e.into_inner());
        if guard.token.trim().len() < 32 {
            guard.token = generate_bearer_token()?;
            save_config(&state.ctx.app_data_dir, &guard)?;
        }
        guard.clone()
    };

    let running = bind_and_spawn_mcp_server(state.ctx.clone(), cfg.port, cfg.token, true).await;
    match running {
        Ok(srv) => {
            *state.running.lock().unwrap_or_else(|e| e.into_inner()) = Some(srv);
            *state.last_error.lock().unwrap_or_else(|e| e.into_inner()) = None;
            Ok(())
        }
        Err(err) => {
            *state.last_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.clone());
            Err(err)
        }
    }
}

#[tauri::command]
pub fn get_mcp_status(state: State<'_, McpServerState>) -> McpStatusPayload {
    build_status_payload(&state)
}

#[tauri::command]
pub async fn set_mcp_config(
    state: State<'_, McpServerState>,
    enabled: bool,
    port: Option<u16>,
    allow_mutations: Option<bool>,
) -> Result<McpStatusPayload, String> {
    let target_port = match port {
        Some(p) if p >= 1024 => p,
        Some(_) => return Err("Port MCP harus berada di antara 1024 dan 65535.".to_string()),
        None => DEFAULT_MCP_PORT,
    };

    let (need_start, need_restart) = {
        let mut cfg = state.config.lock().unwrap_or_else(|e| e.into_inner());
        let port_changed = cfg.port != target_port;
        cfg.enabled = enabled;
        cfg.port = target_port;
        if let Some(mutations) = allow_mutations {
            cfg.allow_mutations = mutations;
            state.ctx.set_allow_mutations(mutations);
        }
        if cfg.token.trim().len() < 32 {
            cfg.token = generate_bearer_token()?;
        }
        save_config(&state.ctx.app_data_dir, &cfg)?;
        let is_running = state
            .running
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some();
        (enabled && !is_running, enabled && is_running && port_changed)
    };

    if !enabled {
        stop_mcp_server(&state).await;
        *state.last_error.lock().unwrap_or_else(|e| e.into_inner()) = None;
    } else if need_start || need_restart {
        start_mcp_server(&state).await?;
    }

    Ok(build_status_payload(&state))
}

#[tauri::command]
pub async fn regenerate_mcp_token(
    state: State<'_, McpServerState>,
) -> Result<McpStatusPayload, String> {
    let new_token = generate_bearer_token()?;
    let should_restart = {
        let mut cfg = state.config.lock().unwrap_or_else(|e| e.into_inner());
        cfg.token = new_token;
        save_config(&state.ctx.app_data_dir, &cfg)?;
        let running = state.running.lock().unwrap_or_else(|e| e.into_inner());
        cfg.enabled || running.is_some()
    };

    if should_restart {
        // `start_mcp_server` otomatis menulis ulang `mcp-runtime.json` dengan token baru.
        start_mcp_server(&state).await?;
    }

    Ok(build_status_payload(&state))
}

#[tauri::command]
pub async fn sync_mcp_live_state(
    state: State<'_, McpServerState>,
    snapshot: McpLiveSnapshot,
) -> Result<(), String> {
    let mut guard = state.ctx.snapshot.write().await;
    *guard = snapshot;
    Ok(())
}

#[tauri::command]
pub fn resolve_mcp_frontend_response(
    state: State<'_, McpServerState>,
    req_id: String,
    ok: bool,
    data: Option<Value>,
    error: Option<String>,
) -> Result<(), String> {
    state.ctx.resolve_frontend(&req_id, ok, data, error);
    Ok(())
}

#[tauri::command]
pub fn emit_mcp_domain_event(
    state: State<'_, McpServerState>,
    event_type: String,
    uri: Option<String>,
) -> Result<bool, String> {
    let event = match event_type.trim() {
        "resource_updated" => {
            let target = uri
                .map(|u| u.trim().to_string())
                .filter(|u| u.starts_with("trawangan://"))
                .ok_or_else(|| "URI resource_updated tidak valid.".to_string())?;
            McpDomainEvent::ResourceUpdated(target)
        }
        "resources_list_changed" => McpDomainEvent::ResourcesListChanged,
        other => return Err(format!("Jenis event MCP tidak dikenal: {other}")),
    };
    Ok(state.ctx.event_bus.emit(event))
}

#[tauri::command]
pub fn get_mcp_activity_log(state: State<'_, McpServerState>) -> Vec<McpActivityEntry> {
    state.ctx.recent_activity()
}

#[tauri::command]
pub async fn test_mcp_self_check(state: State<'_, McpServerState>) -> Result<Value, String> {
    let (port, token) = {
        let guard = state.running.lock().unwrap_or_else(|e| e.into_inner());
        let srv = guard
            .as_ref()
            .ok_or_else(|| "Local MCP Bridge belum aktif. Nyalakan sakelar terlebih dahulu.".to_string())?;
        (srv.bound_port, srv.token.clone())
    };

    let url = format!("http://127.0.0.1:{port}/mcp");
    let started = Instant::now();
    let payload = json!({
        "jsonrpc": "2.0",
        "id": "self-check",
        "method": "server/discover",
        "params": {
            "_meta": {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientCapabilities": {},
                "io.modelcontextprotocol/clientInfo": { "name": "trawangan-self-test", "version": env!("CARGO_PKG_VERSION") }
            }
        }
    });

    let res = state
        .ctx
        .http_client
        .post(&url)
        .header("Accept", "application/json, text/event-stream")
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {token}"))
        .header("MCP-Protocol-Version", "2026-07-28")
        .header("Mcp-Method", "server/discover")
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Gagal menghubungi endpoint loopback MCP: {e}"))?;

    let status = res.status();
    let latency_ms = started.elapsed().as_millis() as u64;
    if !status.is_success() {
        return Err(format!("Self-test MCP gagal dengan HTTP {status}"));
    }

    let body: Value = res
        .json()
        .await
        .map_err(|e| format!("Gagal mem-parsing respons server/discover: {e}"))?;

    let server_info = &body["result"]["_meta"]["io.modelcontextprotocol/serverInfo"];
    Ok(json!({
        "ok": true,
        "endpoint": url,
        "latencyMs": latency_ms,
        "supportedVersions": body["result"]["supportedVersions"],
        "serverName": server_info["name"],
        "serverVersion": server_info["version"]
    }))
}
