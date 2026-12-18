//! Lapisan transport HTTP dan keamanan Local MCP Bridge.
//! - Bind eksklusif ke `127.0.0.1` (dengan fallback port ephemeral `0`).
//! - Validasi `Host` loopback & penolakan ketat `Origin` browser (`403 Forbidden`) via `rmcp`.
//! - Autentikasi `Authorization: Bearer <token>` dengan perbandingan *constant-time* (`401 Unauthorized`).

use crate::mcp::config::{write_runtime_file, McpRuntimeInfo};
use crate::mcp::handler::TrawanganMcpHandler;
use crate::mcp::state::{McpContext, RunningMcpServer};
use axum::{
    extract::Request,
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    Router,
};
use rmcp::transport::streamable_http_server::{
    session::local::LocalSessionManager,
    tower::{StreamableHttpServerConfig, StreamableHttpService},
};
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;

/// Membandingkan dua string secara *constant-time* untuk mencegah *timing side-channel* pada Bearer Token.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let a_bytes = a.as_bytes();
    let b_bytes = b.as_bytes();
    let max_len = a_bytes.len().max(b_bytes.len());
    let mut diff: u8 = if a_bytes.len() != b_bytes.len() { 1 } else { 0 };
    for i in 0..max_len {
        let x = *a_bytes.get(i).unwrap_or(&0);
        let y = *b_bytes.get(i).unwrap_or(&0);
        diff |= x ^ y;
    }
    diff == 0
}

#[derive(Clone)]
struct AuthState {
    expected_token: Arc<String>,
}

/// Middleware Axum yang mewajibkan header `Authorization: Bearer <token>`.
async fn bearer_auth_middleware(
    axum::extract::State(state): axum::extract::State<AuthState>,
    req: Request,
    next: Next,
) -> Response {
    let auth_header = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok());

    let provided = auth_header.and_then(|raw| {
        let (scheme, token) = raw.split_once(' ')?;
        if scheme.eq_ignore_ascii_case("bearer") {
            Some(token.trim())
        } else {
            None
        }
    });

    match provided {
        Some(tok) if !tok.is_empty() && constant_time_eq(tok, &state.expected_token) => {
            next.run(req).await
        }
        _ => (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer realm=\"trawangan-mcp\"")],
            "Unauthorized: valid Bearer token required",
        )
            .into_response(),
    }
}

/// Membangun `axum::Router` dengan proteksi Bearer Token + `StreamableHttpService` (`2026-07-28` & `2025-11-25`).
pub fn build_mcp_router(ctx: McpContext, token: String, cancel: CancellationToken) -> Router {
    let config = StreamableHttpServerConfig::default()
        .enforce_origin_validation()
        .with_json_response(true)
        .with_legacy_session_mode(true)
        .with_cancellation_token(cancel);

    let session_manager = Arc::new(LocalSessionManager::default());
    let service_ctx = ctx.clone();
    let mcp_service = StreamableHttpService::new(
        move || Ok(TrawanganMcpHandler::new(service_ctx.clone())),
        session_manager,
        config,
    );

    let auth_state = AuthState {
        expected_token: Arc::new(token),
    };

    Router::new()
        .route_service("/mcp", mcp_service)
        .layer(middleware::from_fn_with_state(auth_state, bearer_auth_middleware))
}

/// Membuka listener eksklusif `127.0.0.1:<preferred_port>` (fallback `127.0.0.1:0` jika bentrok)
/// dan men-spawn server Axum MCP secara asinkron.
pub async fn bind_and_spawn_mcp_server(
    ctx: McpContext,
    preferred_port: u16,
    token: String,
    write_runtime: bool,
) -> Result<RunningMcpServer, String> {
    let primary_addr: SocketAddr = ([127, 0, 0, 1], preferred_port).into();
    let listener = match TcpListener::bind(primary_addr).await {
        Ok(l) => l,
        Err(_) => TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0)))
            .await
            .map_err(|e| format!("Gagal membuka listener loopback MCP: {e}"))?,
    };

    let bound_port = listener
        .local_addr()
        .map_err(|e| format!("Gagal membaca port lokal MCP: {e}"))?
        .port();

    if write_runtime {
        let info = McpRuntimeInfo {
            port: bound_port,
            pid: std::process::id(),
            token: token.clone(),
        };
        write_runtime_file(&ctx.app_data_dir, &info)?;
    }

    let cancel = CancellationToken::new();
    let router = build_mcp_router(ctx, token.clone(), cancel.clone());
    let shutdown_cancel = cancel.clone();

    let task = tokio::spawn(async move {
        let server = axum::serve(listener, router).with_graceful_shutdown(async move {
            shutdown_cancel.cancelled().await;
        });
        if let Err(err) = server.await {
            eprintln!("[MCP] Server Streamable HTTP berhenti dengan galat: {err}");
        }
    });

    Ok(RunningMcpServer {
        bound_port,
        token,
        cancel,
        task,
    })
}
