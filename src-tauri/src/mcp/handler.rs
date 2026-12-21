//! Implementasi `rmcp::ServerHandler` untuk Local MCP Bridge (`trawangan`).
//! Menyediakan 13 Resource (12 statis + 1 template RFC 6570), 27 Tool (16 *read-only* + 11 *opt-in mutations*),
//! 8 Prompt terstruktur, serta dukungan push subscription (`2026-07-28` & `2025-11-25`).

use crate::mcp::catalog::{execute_tool_with_policy, ToolExecError, ToolExecOutput};
use crate::mcp::data::{
    capture_chart_snapshot_data, get_active_chart_state_data, get_active_trading_plans_data,
    get_derivatives_telemetry_data, get_macro_events_data, get_ohlcv_candles_data,
    get_terminal_context_data, read_pine_scripts, read_price_alerts, read_providers_list,
    read_trading_plan_vault, read_watchlists, read_workspaces_list, ToolCallerPolicy,
};
use crate::mcp::state::{McpContext, McpDomainEvent, SubscriberGuard, MAX_MCP_SUBSCRIBERS};
use rmcp::{
    ErrorData as McpError, RoleServer, ServerHandler,
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock,
        GetPromptRequestParams, GetPromptResponse, GetPromptResult, Implementation,
        ListPromptsResult, ListResourceTemplatesResult, ListResourcesResult, ListToolsResult,
        PaginatedRequestParams, Prompt, PromptArgument, PromptMessage, ProtocolVersion,
        ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult, Resource,
        ResourceContents, ResourceTemplate, ResourceUpdatedNotification,
        ResourceUpdatedNotificationParam, Role, ServerCapabilities, ServerConfig,
        ServerNotification, SubscribeRequestParams, SubscriptionFilter, Tool, ToolAnnotations,
        UnsubscribeRequestParams,
    },
    service::{RequestContext, SubscriptionContext, SubscriptionSendError},
};
use serde_json::{json, Value};
use std::{
    borrow::Cow,
    collections::HashSet,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Instant,
};
use tokio::sync::broadcast::error::RecvError;

/// Handler utama MCP `trawangan` Fase 3 (Read-Only Context + Subscriptions + Opt-In Workspace Mutations).
#[derive(Clone)]
pub struct TrawanganMcpHandler {
    pub ctx: McpContext,
    tools: Vec<Tool>,
    resources: Vec<Resource>,
    resource_templates: Vec<ResourceTemplate>,
    prompts: Vec<Prompt>,
    legacy_uris: Arc<Mutex<HashSet<String>>>,
    legacy_task_started: Arc<AtomicBool>,
}

fn tool_exec_output_to_call_response(output: ToolExecOutput) -> CallToolResponse {
    match output {
        ToolExecOutput::Json(val) => CallToolResult::structured(val).into(),
        ToolExecOutput::ImageAndJson {
            image_base64,
            mime_type,
            meta,
        } => CallToolResult::success(vec![
            ContentBlock::image(image_base64, mime_type),
            ContentBlock::text(meta.to_string()),
        ])
        .into(),
    }
}

fn tool_exec_error_to_mcp(err: ToolExecError) -> Result<CallToolResponse, McpError> {
    match err {
        ToolExecError::NotFound(_) => {
            Err(McpError::method_not_found::<rmcp::model::CallToolRequestMethod>())
        }
        ToolExecError::InvalidParams(msg) => Err(McpError::invalid_params(msg, None)),
        ToolExecError::Execution(msg) => {
            Ok(CallToolResult::structured_error(json!({ "error": msg })).into())
        }
    }
}

fn json_resource_response(uri: &str, outcome: Result<Value, String>) -> Result<ReadResourceResponse, McpError> {
    let val = outcome.map_err(|e| McpError::internal_error(e, None))?;
    let text = serde_json::to_string_pretty(&val)
        .map_err(|e| McpError::internal_error(format!("Gagal serialisasi JSON resource: {e}"), None))?;
    let contents = ResourceContents::text(text, uri).with_mime_type("application/json");
    Ok(ReadResourceResult::new(vec![contents]).into())
}

fn readonly_annotations(open_world: bool) -> ToolAnnotations {
    ToolAnnotations::new()
        .read_only(true)
        .destructive(false)
        .idempotent(true)
        .open_world(open_world)
}

fn mutation_annotations(destructive: bool, idempotent: bool) -> ToolAnnotations {
    ToolAnnotations::new()
        .read_only(false)
        .destructive(destructive)
        .idempotent(idempotent)
        .open_world(false)
}

fn make_resource(uri: &str, name: &str, description: &str) -> Resource {
    Resource::new(uri, name)
        .with_description(description)
        .with_mime_type("application/json")
}

fn build_catalog_tools() -> Vec<Tool> {
    crate::mcp::catalog::all_tool_definitions()
        .into_iter()
        .map(|def| {
            let schema_obj = def.parameters.as_object().cloned().unwrap_or_default();
            let annotations = if def.is_mutation {
                mutation_annotations(def.destructive, def.idempotent)
            } else {
                readonly_annotations(def.open_world)
            };
            Tool::new(def.name, def.description, Arc::new(schema_obj)).with_annotations(annotations)
        })
        .collect()
}

fn build_catalog_resources() -> (Vec<Resource>, Vec<ResourceTemplate>) {
    let resources = vec![
        make_resource(
            "trawangan://workspace/active",
            "active_workspace",
            "Konteks terminal aktif: workspaceId, layout, activeCellIndex, symbol, providerId, timeframe, dan daftar cells.",
        ),
        make_resource(
            "trawangan://workspaces/list",
            "saved_workspaces",
            "Daftar seluruh workspace tersimpan di SQLite lokal.",
        ),
        make_resource(
            "trawangan://chart/active/state",
            "active_chart_state",
            "Kondisi detail chart aktif: instrumen, harga terakhir, visibleRange, indikator aktif, dan jumlah drawing.",
        ),
        make_resource(
            "trawangan://chart/active/plan",
            "active_trading_plan",
            "Active Trading Plan kanonikal pada grafik aktif beserta entry, SL, target multi-TP, dan context zones.",
        ),
        make_resource(
            "trawangan://chart/active/derivatives",
            "active_derivatives_telemetry",
            "Snapshot telemetri derivatif sel aktif (Open Interest, Funding Rate, 24H Volume).",
        ),
        make_resource(
            "trawangan://alerts/list",
            "price_alerts",
            "Daftar seluruh PriceAlert (price & trendline) beserta status aktif/terpicu dan kaitan planId.",
        ),
        make_resource(
            "trawangan://watchlists/registry",
            "watchlist_registry",
            "Multi-Watchlist Registry lengkap beserta simbol ter-parsing (`providerId:symbol`).",
        ),
        make_resource(
            "trawangan://vault/plans",
            "trading_plan_vault",
            "Arsip historis Trade Plan Vault (maksimal 50 entri terbaru).",
        ),
        make_resource(
            "trawangan://providers/list",
            "market_providers",
            "Daftar provider data pasar yang tersedia di trawangan tanpa kredensial privat.",
        ),
        make_resource(
            "trawangan://scripts/list",
            "saved_pine_scripts",
            "Daftar metadata skrip Pine Script v6 kustom yang tersimpan di SQLite.",
        ),
        make_resource(
            "trawangan://macro/events",
            "macro_events",
            "Jadwal kalender ekonomi dan event makro aktif.",
        ),
        Resource::new("trawangan://chart/active/snapshot.png", "active_chart_snapshot_png")
            .with_description("Tangkapan layar PNG bersih kanvas WebGL2 chart aktif (maks 2 MB).")
            .with_mime_type("image/png"),
    ];

    let templates = vec![ResourceTemplate::new(
        "trawangan://market/ohlcv/{provider}/{symbol}/{timeframe}",
        "market_ohlcv_series",
    )
    .with_description("Akses seri OHLCV 200 bar terakhir untuk pasangan provider/symbol/timeframe tertentu.")
    .with_mime_type("application/json")];

    (resources, templates)
}

fn build_catalog_prompts() -> Vec<Prompt> {
    crate::mcp::prompts::all_builtin_prompts()
        .iter()
        .map(|def| {
            let args = match def.mcp_name {
                "analyze_active_chart_setup" => Some(vec![
                    PromptArgument::new("focus_style")
                        .with_description("Gaya analisis (mis. smc, price_action, orderflow)")
                        .with_required(false),
                    PromptArgument::new("lookback_bars")
                        .with_description("Jumlah candle referensi (mis. 200)")
                        .with_required(false),
                ]),
                "review_active_trading_plan" => Some(vec![PromptArgument::new("plan_id")
                    .with_description("ID plan spesifik (opsional)")
                    .with_required(false)]),
                "audit_pine_strategy_performance" => Some(vec![PromptArgument::new("cell_index")
                    .with_description("Indeks sel multi-chart (opsional)")
                    .with_required(false)]),
                "macro_event_risk_check" => Some(vec![
                    PromptArgument::new("scope")
                        .with_description("Filter kalender: us_crypto, major, atau all")
                        .with_required(false),
                    PromptArgument::new("symbol")
                        .with_description("Simbol target (opsional, default ke chart aktif)")
                        .with_required(false),
                ]),
                "review_pine_script_code" => Some(vec![PromptArgument::new("script_id")
                    .with_description("ID skrip Pine yang akan diaudit")
                    .with_required(true)]),
                "visual_chart_audit" => Some(vec![PromptArgument::new("focus_style")
                    .with_description("Gaya analisis visual (mis. smc, price_action, breakout)")
                    .with_required(false)]),
                "annotate_market_structure" => Some(vec![
                    PromptArgument::new("symbol")
                        .with_description("Simbol target (opsional, default ke chart aktif)")
                        .with_required(false),
                    PromptArgument::new("timeframes")
                        .with_description("Daftar timeframe analisis (mis. '4h,1h,15m')")
                        .with_required(false),
                    PromptArgument::new("style")
                        .with_description("Pendekatan anotasi (mis. smc, sr, price_action)")
                        .with_required(false),
                ]),
                "build_and_plot_trade_plan" => Some(vec![
                    PromptArgument::new("symbol")
                        .with_description("Simbol target (opsional, default ke chart aktif)")
                        .with_required(false),
                    PromptArgument::new("timeframe")
                        .with_description("Timeframe eksekusi (mis. 15m, 1h, 4h)")
                        .with_required(false),
                    PromptArgument::new("risk_percent")
                        .with_description("Persentase risiko modal per setup (default 1)")
                        .with_required(false),
                    PromptArgument::new("setup_bias")
                        .with_description("Preferensi arah atau kondisi (opsional: auto, long, short)")
                        .with_required(false),
                ]),
                _ => None,
            };
            Prompt::new(def.mcp_name, Some(def.description_id), args)
        })
        .collect()
}

impl TrawanganMcpHandler {
    pub fn new(ctx: McpContext) -> Self {
        let (resources, resource_templates) = build_catalog_resources();
        Self {
            ctx,
            tools: build_catalog_tools(),
            resources,
            resource_templates,
            prompts: build_catalog_prompts(),
            legacy_uris: Arc::new(Mutex::new(HashSet::new())),
            legacy_task_started: Arc::new(AtomicBool::new(false)),
        }
    }

    /// Mengurai URI template `trawangan://market/ohlcv/{provider}/{symbol}/{timeframe}`.
    fn parse_ohlcv_template_uri(uri: &str) -> Option<(String, String, String)> {
        let rest = uri.strip_prefix("trawangan://market/ohlcv/")?;
        let parts: Vec<&str> = rest.split('/').collect();
        if parts.len() != 3 || parts.iter().any(|p| p.trim().is_empty()) {
            return None;
        }
        Some((
            parts[0].trim().to_string(),
            parts[1].trim().to_string(),
            parts[2].trim().to_string(),
        ))
    }
}

impl ServerHandler for TrawanganMcpHandler {
    fn get_info(&self) -> ServerConfig {
        let caps = ServerCapabilities::builder()
            .enable_tools()
            .enable_resources()
            .enable_resources_subscribe()
            .enable_resources_list_changed()
            .enable_prompts()
            .build();
        ServerConfig::new(caps)
            .with_protocol_version(ProtocolVersion::V_2026_07_28)
            .with_server_info(Implementation::new("trawangan", env!("CARGO_PKG_VERSION")))
            .with_instructions(
                "Local MCP Bridge for trawangan desktop charting terminal (Read-Only by default). \
                 Inspect live chart context, OHLCV candles, indicators, Pine strategies, \
                 derivatives telemetry, macro calendar, alerts, watchlists, and Trading Plans. \
                 Autonomous canvas/plan/alert mutations are available only when allowMutations is explicitly enabled; \
                 broker order execution remains strictly isolated and blocked (ADR-0031).",
            )
    }

    fn supported_protocol_versions(&self) -> Cow<'static, [ProtocolVersion]> {
        Cow::Borrowed(&[
            ProtocolVersion::V_2026_07_28,
            ProtocolVersion::V_2025_11_25,
            ProtocolVersion::V_2025_06_18,
            ProtocolVersion::V_2025_03_26,
        ])
    }

    async fn list_resources(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, McpError> {
        Ok(ListResourcesResult::with_all_items(self.resources.clone()))
    }

    async fn list_resource_templates(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourceTemplatesResult, McpError> {
        Ok(ListResourceTemplatesResult::with_all_items(
            self.resource_templates.clone(),
        ))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, McpError> {
        let started = Instant::now();
        let uri = request.uri.as_str();
        let outcome: Result<ReadResourceResponse, McpError> = match uri {
            "trawangan://workspace/active" => {
                json_resource_response(uri, get_terminal_context_data(&self.ctx).await)
            }
            "trawangan://workspaces/list" => {
                let list = read_workspaces_list(&self.ctx);
                json_resource_response(uri, list.map(|w| json!({ "workspaces": w })))
            }
            "trawangan://chart/active/state" => {
                json_resource_response(uri, get_active_chart_state_data(&self.ctx).await)
            }
            "trawangan://chart/active/plan" => {
                json_resource_response(uri, get_active_trading_plans_data(&self.ctx, None).await)
            }
            "trawangan://chart/active/derivatives" => json_resource_response(
                uri,
                get_derivatives_telemetry_data(&self.ctx, None, None).await,
            ),
            "trawangan://alerts/list" => {
                let alerts = read_price_alerts(&self.ctx, None, false);
                json_resource_response(uri, alerts.map(|a| json!({ "alerts": a })))
            }
            "trawangan://watchlists/registry" => {
                json_resource_response(uri, read_watchlists(&self.ctx, None))
            }
            "trawangan://vault/plans" => {
                let plans = read_trading_plan_vault(&self.ctx, None, 50);
                json_resource_response(uri, plans.map(|p| json!({ "plans": p })))
            }
            "trawangan://providers/list" => {
                let providers = read_providers_list(&self.ctx);
                json_resource_response(uri, providers.map(|p| json!({ "providers": p })))
            }
            "trawangan://scripts/list" => {
                json_resource_response(uri, read_pine_scripts(&self.ctx, None))
            }
            "trawangan://macro/events" => {
                json_resource_response(uri, get_macro_events_data(&self.ctx, None, None, None).await)
            }
            "trawangan://chart/active/snapshot.png" => {
                match capture_chart_snapshot_data(&self.ctx, Some("active"), false, false, Some(1)).await {
                    Ok((b64, _meta)) => {
                        let contents = ResourceContents::blob(b64, uri).with_mime_type("image/png");
                        Ok(ReadResourceResult::new(vec![contents]).into())
                    }
                    Err(err) => Err(McpError::internal_error(err, None)),
                }
            }
            _ => {
                if let Some((provider, symbol, timeframe)) = Self::parse_ohlcv_template_uri(uri) {
                    let data = get_ohlcv_candles_data(
                        &self.ctx,
                        &symbol,
                        Some(&provider),
                        &timeframe,
                        Some(200),
                        Some("live"),
                        false,
                    )
                    .await;
                    json_resource_response(uri, data)
                } else {
                    Err(McpError::resource_not_found(
                        format!("Resource URI tidak dikenal: {uri}"),
                        None,
                    ))
                }
            }
        };

        let dur = started.elapsed().as_millis() as u64;
        match &outcome {
            Ok(_) => self.ctx.record_activity("resources/read", Some(uri), true, dur, None),
            Err(err) => self.ctx.record_activity(
                "resources/read",
                Some(uri),
                false,
                dur,
                Some(&err.message),
            ),
        }
        outcome
    }

    fn accepted_subscription_filter(
        &self,
        requested: &SubscriptionFilter,
    ) -> Option<SubscriptionFilter> {
        let mut builder = SubscriptionFilter::builder();
        if requested.resources_list_changed == Some(true) {
            builder = builder.resources_list_changed();
        }
        if let Some(uris) = &requested.resource_subscriptions {
            let valid_uris: Vec<String> = uris
                .iter()
                .filter(|u| u.starts_with("trawangan://"))
                .cloned()
                .collect();
            if !valid_uris.is_empty() {
                builder = builder.resource_subscriptions(valid_uris);
            }
        }
        Some(builder.build())
    }

    async fn listen(&self, context: SubscriptionContext) -> Result<(), McpError> {
        let _guard = SubscriberGuard::try_acquire(
            self.ctx.active_subscribers.clone(),
            MAX_MCP_SUBSCRIBERS,
        )
        .map_err(|err| McpError::internal_error(err, None))?;

        let mut rx = self.ctx.event_bus.subscribe();
        loop {
            tokio::select! {
                _ = context.cancelled() => break,
                ev = rx.recv() => {
                    match ev {
                        Ok(McpDomainEvent::ResourceUpdated(uri)) => {
                            match context.sink().notify_resource_updated(uri).await {
                                Ok(()) | Err(SubscriptionSendError::NotificationNotAccepted(_)) => {}
                                Err(_) => break,
                            }
                        }
                        Ok(McpDomainEvent::ResourcesListChanged) => {
                            match context.sink().notify_resource_list_changed().await {
                                Ok(()) | Err(SubscriptionSendError::NotificationNotAccepted(_)) => {}
                                Err(_) => break,
                            }
                        }
                        Err(RecvError::Lagged(_)) => continue,
                        Err(RecvError::Closed) => break,
                    }
                }
            }
        }
        Ok(())
    }

    #[allow(deprecated)]
    async fn subscribe(
        &self,
        request: SubscribeRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<(), McpError> {
        if !request.uri.starts_with("trawangan://") {
            return Err(McpError::invalid_params(
                format!("URI resource tidak didukung untuk subscribe: {}", request.uri),
                None,
            ));
        }

        {
            let mut uris = self.legacy_uris.lock().unwrap_or_else(|e| e.into_inner());
            uris.insert(request.uri);
        }

        if !self.legacy_task_started.swap(true, Ordering::SeqCst) {
            let Ok(guard) = SubscriberGuard::try_acquire(
                self.ctx.active_subscribers.clone(),
                MAX_MCP_SUBSCRIBERS,
            ) else {
                self.legacy_task_started.store(false, Ordering::SeqCst);
                return Err(McpError::internal_error(
                    format!("Batas maksimal {MAX_MCP_SUBSCRIBERS} subscriber MCP tercapai"),
                    None,
                ));
            };

            let peer = context.peer.clone();
            let uris_ref = self.legacy_uris.clone();
            let flag_ref = self.legacy_task_started.clone();
            let mut rx = self.ctx.event_bus.subscribe();

            tokio::spawn(async move {
                let _guard = guard;
                while !peer.is_transport_closed() {
                    match rx.recv().await {
                        Ok(McpDomainEvent::ResourceUpdated(uri)) => {
                            let is_subscribed = {
                                let set = uris_ref.lock().unwrap_or_else(|e| e.into_inner());
                                set.contains(&uri)
                            };
                            if is_subscribed {
                                let notif = ServerNotification::ResourceUpdatedNotification(
                                    ResourceUpdatedNotification::new(
                                        ResourceUpdatedNotificationParam::new(uri),
                                    ),
                                );
                                if peer.send_notification(notif).await.is_err() {
                                    break;
                                }
                            }
                        }
                        Ok(McpDomainEvent::ResourcesListChanged) => {
                            if peer.notify_resource_list_changed().await.is_err() {
                                break;
                            }
                        }
                        Err(RecvError::Lagged(_)) => continue,
                        Err(RecvError::Closed) => break,
                    }
                }
                flag_ref.store(false, Ordering::SeqCst);
            });
        }

        Ok(())
    }

    #[allow(deprecated)]
    async fn unsubscribe(
        &self,
        request: UnsubscribeRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<(), McpError> {
        let mut uris = self.legacy_uris.lock().unwrap_or_else(|e| e.into_inner());
        uris.remove(&request.uri);
        Ok(())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, McpError> {
        Ok(ListToolsResult::with_all_items(self.tools.clone()))
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.tools.iter().find(|t| t.name == name).cloned()
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, McpError> {
        let started = Instant::now();
        let name = request.name.as_ref().to_string();
        let args = Value::Object(request.arguments.unwrap_or_default());
        let policy = ToolCallerPolicy::mcp(&self.ctx);
        let outcome = match execute_tool_with_policy(&self.ctx, policy, &name, args).await {
            Ok(output) => Ok(tool_exec_output_to_call_response(output)),
            Err(err) => tool_exec_error_to_mcp(err),
        };

        let dur = started.elapsed().as_millis() as u64;
        match &outcome {
            Ok(CallToolResponse::Complete(res)) if res.is_error == Some(true) => {
                self.ctx.record_activity("tools/call", Some(&name), false, dur, Some("tool_error"));
            }
            Ok(_) => self.ctx.record_activity("tools/call", Some(&name), true, dur, None),
            Err(err) => self.ctx.record_activity(
                "tools/call",
                Some(&name),
                false,
                dur,
                Some(&err.message),
            ),
        }
        outcome
    }

    async fn list_prompts(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListPromptsResult, McpError> {
        Ok(ListPromptsResult::with_all_items(self.prompts.clone()))
    }

    async fn get_prompt(
        &self,
        request: GetPromptRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<GetPromptResponse, McpError> {
        let args = request.arguments.unwrap_or_default();
        let arg_str = |key: &str, default: &str| -> String {
            args.get(key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(default)
                .to_string()
        };

        let (description, prompt_text) = match request.name.as_str() {
            "analyze_active_chart_setup" => {
                let style = arg_str("focus_style", "price_action");
                let lookback = arg_str("lookback_bars", "200");
                (
                    "Analisis setup chart aktif secara objektif",
                    format!(
                        "Baca konteks terminal lewat `get_terminal_context` dan `trawangan://chart/active/state`. \
                         Ambil {lookback} candle untuk timeframe aktif (serta timeframe lebih tinggi untuk struktur) melalui `get_ohlcv_candles`. \
                         Periksa indikator via `list_active_indicators` dan gambar kanvas via `list_chart_drawings`. \
                         Susun analisis bergaya '{style}' hanya berdasarkan angka yang benar-benar terobservasi di data tool."
                    ),
                )
            }
            "review_active_trading_plan" => {
                let plan_id = arg_str("plan_id", "aktif saat ini");
                (
                    "Review Active Trading Plan terhadap struktur harga & alert",
                    format!(
                        "Periksa Trading Plan ({plan_id}) melalui `get_active_trading_plans` (dan `list_trading_plan_vault` jika historis). \
                         Bandingkan level Entry, Stop Loss, dan TP dengan candle terbaru via `get_ohlcv_candles`, lalu verifikasi cakupan alert lewat `list_price_alerts`."
                    ),
                )
            }
            "audit_pine_strategy_performance" => {
                let cell = arg_str("cell_index", "aktif");
                (
                    "Audit performa strategi Pine Script",
                    format!(
                        "Ambil laporan strategi pada sel {cell} menggunakan `get_pine_strategy_report` (dengan `includeTrades: true`) \
                         serta parameter indikator aktif lewat `list_active_indicators`. Evaluasi profit factor, max drawdown, win rate, dan risiko overfit."
                    ),
                )
            }
            "macro_event_risk_check" => {
                let scope = arg_str("scope", "us_crypto");
                let symbol = arg_str("symbol", "instrumen aktif");
                (
                    "Pemeriksaan risiko event makro & derivatif",
                    format!(
                        "Ambil kalender ekonomi via `list_macro_events` (scope: '{scope}'), periksa Open Interest & Funding Rate untuk {symbol} lewat `get_derivatives_telemetry`, \
                         dan tinjau eksposur setup aktif dari `get_active_trading_plans`."
                    ),
                )
            }
            "review_pine_script_code" => {
                let script_id = arg_str("script_id", "");
                if script_id.is_empty() {
                    self.ctx.record_activity(
                        "prompts/get",
                        Some(&request.name),
                        false,
                        0,
                        Some("missing script_id"),
                    );
                    return Err(McpError::invalid_params(
                        "Argumen 'script_id' wajib diisi untuk prompt review_pine_script_code",
                        None,
                    ));
                }
                (
                    "Audit kode Pine Script v6 lokal",
                    format!(
                        "Ambil source code skrip '{script_id}' menggunakan `get_pine_script` dan bandingkan dengan laporan runtime dari `get_pine_strategy_report`. \
                         Periksa potensi repainting (`request.security` dengan `lookahead_on`), kebocoran bar masa depan, serta efisiensi loop."
                    ),
                )
            }
            "visual_chart_audit" => {
                let style = arg_str("focus_style", "price_action");
                (
                    "Audit visual grafik berbasis multimodal PNG",
                    format!(
                        "Panggil `capture_chart_snapshot` (default clean mode) bersama `get_terminal_context` dan `get_active_trading_plans`. \
                         Bandingkan struktur visual candlestick, zona likuiditas, serta posisi level entry/SL/TP untuk analisis bergaya '{style}'."
                    ),
                )
            }
            "annotate_market_structure" => {
                let symbol = arg_str("symbol", "chart aktif");
                let tfs = arg_str("timeframes", "4h,1h,15m");
                let style = arg_str("style", "smc");
                (
                    "Analisis & coret struktur pasar langsung di kanvas dengan self-check visual",
                    format!(
                        "1) Baca konteks aktif lewat `get_terminal_context` (fokuskan simbol {symbol} via `focus_chart_symbol` jika diperlukan). \
                         2) Ambil candle multi-timeframe ({tfs}) lewat `get_multi_timeframe_ohlcv` dan potret kanvas awal lewat `capture_chart_snapshot`. \
                         3) Gambar level kunci dan struktur '{style}' (OB/FVG `box`, garis `trendline`/`hline`, `fibretracement`, atau `text`) lewat `add_chart_drawings` dengan koordinat `{{\"time\", \"price\"}}` yang presisi dari OHLCV. \
                         4) Panggil `capture_chart_snapshot` lagi untuk memverifikasi kejelasan visual coretanmu, lalu perbaiki lewat `update_chart_drawing` bila masih berdesakan."
                    ),
                )
            }
            "build_and_plot_trade_plan" => {
                let symbol = arg_str("symbol", "chart aktif");
                let tf = arg_str("timeframe", "1h");
                let risk = arg_str("risk_percent", "1");
                let bias = arg_str("setup_bias", "auto");
                (
                    "Riset end-to-end, susun Trade Plan ke kanvas, & pasang Price Alert",
                    format!(
                        "1) Fokuskan chart ke {symbol} ({tf}) jika belum aktif, lalu baca OHLCV via `get_multi_timeframe_ohlcv`, derivatif via `get_derivatives_telemetry`, kalender makro via `list_macro_events`, dan gambar yang ada via `list_chart_drawings`. \
                         2) Bila butuh konfirmasi indikator tambahan, pasang indikator relevan lewat `manage_chart_indicators`. \
                         3) Tentukan setup (bias: '{bias}') hanya jika R:R objektif memadai; proyeksikan ke kanvas & Tab Plan lewat `create_trading_plan` (riskPercent: {risk}, saveToVault: false). \
                         4) Pasang Price Alert pada area entry utama dan invalidasi lewat `create_price_alert`, lalu panggil `capture_chart_snapshot` untuk audit akhir."
                    ),
                )
            }
            _ => {
                self.ctx.record_activity(
                    "prompts/get",
                    Some(&request.name),
                    false,
                    0,
                    Some("prompt not found"),
                );
                return Err(McpError::invalid_params(
                    format!("Prompt '{}' tidak ditemukan", request.name),
                    None,
                ))
            }
        };

        self.ctx
            .record_activity("prompts/get", Some(&request.name), true, 0, None);
        Ok(
            GetPromptResult::new(vec![PromptMessage::new_text(Role::User, prompt_text)])
                .with_description(description)
                .into(),
        )
    }
}
