//! Kumpulan Tauri IPC commands untuk fitur **`Rembug`** (profil LLM, custom persona,
//! built-in & custom slash commands, thread global, thumbnail lokal, Vision snapshot,
//! streaming via `tauri::ipc::Channel`, dan resolusi batch `Ask Before Mutate`).

use crate::ai::context_guard::estimate_tools_tokens;
use crate::ai::export::{render_thread_markdown, suggested_export_filename};
use crate::ai::personas::{list_all_personas, resolve_persona, RembugPersonaView};
use crate::ai::providers::{
    builtin_provider_presets, classify_endpoint_security, fetch_provider_models, test_connection,
    EndpointSecurity, ProviderPreset,
};
use crate::ai::slash_commands::{
    expand_slash_command, list_all_slash_commands, RembugSlashCommandView,
};
use crate::ai::turn_runner::{
    build_history_from_db, execute_rembug_turn, resolve_active_tools, validate_attachments,
    ImageAttachmentInput,
};
use crate::ai::{AiChatState, AiStreamEvent, MutationBatchDecision};
use crate::db::ai_chat::{
    create_thread_with_mode, decrypt_profile_api_key, delete_custom_command, delete_custom_persona,
    delete_last_assistant_message, delete_profile, delete_thread, get_profile_record, get_thread,
    insert_message, list_custom_commands, list_custom_personas, list_messages, list_profiles,
    list_threads, normalize_mutation_mode, remove_thread_thumbnail_dir, search_threads,
    update_thread, upsert_custom_command, upsert_custom_persona, upsert_profile, AiCustomCommand,
    AiCustomCommandInput, AiCustomPersona, AiCustomPersonaInput, AiMessage, AiProfilePublic,
    AiProfileUpsertInput, AiThread, AiThreadSearchHit,
};
use crate::db::{resolve_app_data_dir, DbState};
use crate::mcp::data::capture_chart_snapshot_data;
use crate::mcp::McpServerState;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use tauri::ipc::Channel;
use tauri::State;

fn sanitize_path_token(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EndpointCheckResult {
    pub security: EndpointSecurity,
    pub is_local: bool,
    pub requires_insecure_ack: bool,
}

#[tauri::command]
pub fn ai_get_presets() -> Vec<ProviderPreset> {
    builtin_provider_presets()
}

#[tauri::command]
pub fn ai_classify_endpoint(base_url: String) -> Result<EndpointCheckResult, String> {
    let security = classify_endpoint_security(&base_url)?;
    Ok(EndpointCheckResult {
        security,
        is_local: security.is_local(),
        requires_insecure_ack: security.requires_insecure_ack(),
    })
}

#[tauri::command]
pub fn ai_list_profiles(db: State<'_, DbState>) -> Result<Vec<AiProfilePublic>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    list_profiles(&conn).map_err(|e| format!("Gagal memuat profil LLM: {e}"))
}

#[tauri::command]
pub fn ai_save_profile(
    app_handle: tauri::AppHandle,
    db: State<'_, DbState>,
    input: AiProfileUpsertInput,
) -> Result<AiProfilePublic, String> {
    let security = classify_endpoint_security(&input.base_url)?;
    if security.requires_insecure_ack() && !input.allow_insecure_http {
        return Err(
            "Endpoint publik memakai http:// tanpa TLS. Centang konfirmasi risiko keamanan sebelum menyimpan."
                .to_string(),
        );
    }
    let data_dir = resolve_app_data_dir(&app_handle);
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    upsert_profile(&conn, &data_dir, &input)
}

#[tauri::command]
pub fn ai_delete_profile(db: State<'_, DbState>, id: String) -> Result<bool, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    delete_profile(&conn, &id).map_err(|e| format!("Gagal menghapus profil LLM: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestProfileInput {
    pub profile_id: Option<String>,
    pub protocol: String,
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
    #[serde(default)]
    pub allow_insecure_http: bool,
}

#[tauri::command]
pub async fn ai_test_profile(
    app_handle: tauri::AppHandle,
    db: State<'_, DbState>,
    ai_state: State<'_, AiChatState>,
    input: TestProfileInput,
) -> Result<String, String> {
    let effective_key = resolve_effective_api_key(
        &app_handle,
        &db,
        input.profile_id.as_deref(),
        input.api_key.as_deref(),
    )?;
    test_connection(
        &ai_state.http_client,
        &input.protocol,
        &input.base_url,
        &input.model,
        &effective_key,
        input.allow_insecure_http,
    )
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchModelsInput {
    pub profile_id: Option<String>,
    pub protocol: String,
    pub base_url: String,
    pub api_key: Option<String>,
    #[serde(default)]
    pub allow_insecure_http: bool,
}

#[tauri::command]
pub async fn ai_fetch_models(
    app_handle: tauri::AppHandle,
    db: State<'_, DbState>,
    ai_state: State<'_, AiChatState>,
    input: FetchModelsInput,
) -> Result<Vec<String>, String> {
    let effective_key = resolve_effective_api_key(
        &app_handle,
        &db,
        input.profile_id.as_deref(),
        input.api_key.as_deref(),
    )?;
    let security = classify_endpoint_security(&input.base_url)?;
    if security.requires_insecure_ack() && !input.allow_insecure_http && !effective_key.is_empty() {
        return Err(
            "Endpoint publik http:// tanpa TLS memerlukan konfirmasi risiko sebelum mengirim API key."
                .to_string(),
        );
    }
    fetch_provider_models(
        &ai_state.http_client,
        &input.protocol,
        &input.base_url,
        &effective_key,
    )
    .await
}

fn resolve_effective_api_key(
    app_handle: &tauri::AppHandle,
    db: &State<'_, DbState>,
    profile_id: Option<&str>,
    override_key: Option<&str>,
) -> Result<String, String> {
    if let Some(raw) = override_key {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    if let Some(pid) = profile_id.map(str::trim).filter(|s| !s.is_empty()) {
        let data_dir = resolve_app_data_dir(app_handle);
        let conn = db
            .conn
            .lock()
            .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
        if let Ok(Some(record)) = get_profile_record(&conn, pid) {
            return decrypt_profile_api_key(&record, &data_dir);
        }
    }
    Ok(String::new())
}

// ============================================================================
// Personas
// ============================================================================

#[tauri::command]
pub fn ai_list_personas(
    db: State<'_, DbState>,
    lang: String,
) -> Result<Vec<RembugPersonaView>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    let custom = list_custom_personas(&conn).map_err(|e| format!("Gagal memuat persona: {e}"))?;
    Ok(list_all_personas(&lang, custom))
}

#[tauri::command]
pub fn ai_save_persona(
    db: State<'_, DbState>,
    input: AiCustomPersonaInput,
) -> Result<AiCustomPersona, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    upsert_custom_persona(&conn, &input)
}

#[tauri::command]
pub fn ai_delete_persona(db: State<'_, DbState>, id: String) -> Result<bool, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    delete_custom_persona(&conn, &id).map_err(|e| format!("Gagal menghapus persona: {e}"))
}

// ============================================================================
// Slash Commands (8 Built-in + Custom `ai_commands`)
// ============================================================================

#[tauri::command]
pub fn ai_list_commands(
    db: State<'_, DbState>,
    lang: String,
) -> Result<Vec<RembugSlashCommandView>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    let custom = list_custom_commands(&conn).map_err(|e| format!("Gagal memuat commands: {e}"))?;
    Ok(list_all_slash_commands(&lang, custom))
}

#[tauri::command]
pub fn ai_save_command(
    db: State<'_, DbState>,
    input: AiCustomCommandInput,
) -> Result<AiCustomCommand, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    upsert_custom_command(&conn, &input)
}

#[tauri::command]
pub fn ai_delete_command(db: State<'_, DbState>, id: String) -> Result<bool, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    delete_custom_command(&conn, &id).map_err(|e| format!("Gagal menghapus command: {e}"))
}

// ============================================================================
// Vision Snapshot & Thumbnail Lokal Non-SQLite
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanSnapshotOutput {
    pub mime_type: String,
    pub data_base64: String,
    pub meta: Value,
}

#[tauri::command]
pub async fn ai_capture_clean_snapshot(
    mcp_state: State<'_, McpServerState>,
) -> Result<CleanSnapshotOutput, String> {
    let (b64, meta) =
        capture_chart_snapshot_data(&mcp_state.ctx, Some("active"), false, false, Some(1)).await?;
    Ok(CleanSnapshotOutput {
        mime_type: "image/png".to_string(),
        data_base64: b64,
        meta,
    })
}

#[tauri::command]
pub fn ai_save_thumbnail(
    app_handle: tauri::AppHandle,
    thread_id: String,
    thumb_id: String,
    data_base64: String,
) -> Result<String, String> {
    let clean_thread = sanitize_path_token(&thread_id);
    let clean_thumb = sanitize_path_token(&thumb_id);
    if clean_thread.is_empty() || clean_thumb.is_empty() {
        return Err("ID thread atau thumbnail tidak valid.".to_string());
    }
    let clean_b64 = data_base64
        .trim()
        .split_once(",")
        .map(|(_, rest)| rest)
        .unwrap_or(data_base64.trim());
    let bytes = BASE64
        .decode(clean_b64)
        .map_err(|e| format!("Payload thumbnail base64 tidak valid: {e}"))?;
    if bytes.len() >= 25 * 1024 {
        return Err("Ukuran thumbnail melebihi batas 25 KB.".to_string());
    }

    let dir = resolve_app_data_dir(&app_handle)
        .join("rembug_thumbs")
        .join(&clean_thread);
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal membuat folder thumbnail: {e}"))?;
    let file_name = format!("{clean_thumb}.jpg");
    fs::write(dir.join(&file_name), bytes)
        .map_err(|e| format!("Gagal menyimpan thumbnail: {e}"))?;
    Ok(file_name)
}

#[tauri::command]
pub fn ai_read_thumbnail(
    app_handle: tauri::AppHandle,
    thread_id: String,
    file_name: String,
) -> Result<String, String> {
    let clean_thread = sanitize_path_token(&thread_id);
    if clean_thread.is_empty()
        || !file_name.ends_with(".jpg")
        || file_name.contains("..")
        || file_name.contains('/')
        || file_name.contains('\\')
    {
        return Err("Path thumbnail tidak valid.".to_string());
    }
    let dir = resolve_app_data_dir(&app_handle)
        .join("rembug_thumbs")
        .join(&clean_thread);
    let base_canon = dir
        .canonicalize()
        .map_err(|e| format!("Folder thumbnail tidak ditemukan: {e}"))?;
    let path_canon = dir
        .join(&file_name)
        .canonicalize()
        .map_err(|e| format!("Thumbnail tidak ditemukan: {e}"))?;
    if !path_canon.starts_with(&base_canon) {
        return Err("Akses thumbnail di luar direktori ditolak.".to_string());
    }
    let bytes = fs::read(&path_canon).map_err(|e| format!("Thumbnail tidak ditemukan: {e}"))?;
    Ok(format!("data:image/jpeg;base64,{}", BASE64.encode(bytes)))
}

// ============================================================================
// Resolusi Batch `Ask Before Mutate`
// ============================================================================

#[tauri::command]
pub fn ai_resolve_mutation_batch(
    ai_state: State<'_, AiChatState>,
    batch_id: String,
    decision: MutationBatchDecision,
) -> bool {
    ai_state.resolve_approval(&batch_id, decision)
}

// ============================================================================
// Threads & Messages
// ============================================================================

#[tauri::command]
pub fn ai_list_threads(
    db: State<'_, DbState>,
    symbol_filter: Option<String>,
) -> Result<Vec<AiThread>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    list_threads(&conn, symbol_filter.as_deref())
        .map_err(|e| format!("Gagal memuat daftar thread Rembug: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateThreadInput {
    pub title: Option<String>,
    pub profile_id: Option<String>,
    pub persona_id: Option<String>,
    pub mutation_mode: Option<String>,
    pub symbol_hint: Option<String>,
    pub timeframe_hint: Option<String>,
}

#[tauri::command]
pub fn ai_create_thread(
    db: State<'_, DbState>,
    input: CreateThreadInput,
) -> Result<AiThread, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    create_thread_with_mode(
        &conn,
        input.title.as_deref().unwrap_or("Rembug Anyar"),
        input.profile_id.as_deref(),
        input.persona_id.as_deref(),
        input.mutation_mode.as_deref(),
        input.symbol_hint.as_deref(),
        input.timeframe_hint.as_deref(),
    )
    .map_err(|e| format!("Gagal membuat thread baru: {e}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateThreadInput {
    pub id: String,
    pub title: Option<String>,
    pub profile_id: Option<String>,
    pub clear_profile: Option<bool>,
    pub persona_id: Option<String>,
    pub mutation_mode: Option<String>,
    pub symbol_hint: Option<String>,
    pub timeframe_hint: Option<String>,
}

#[tauri::command]
pub fn ai_update_thread(
    db: State<'_, DbState>,
    input: UpdateThreadInput,
) -> Result<Option<AiThread>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    let profile_update = if input.clear_profile == Some(true) {
        Some(None)
    } else {
        input.profile_id.as_deref().map(Some)
    };
    update_thread(
        &conn,
        &input.id,
        input.title.as_deref(),
        profile_update,
        input.persona_id.as_deref(),
        input.mutation_mode.as_deref(),
        input.symbol_hint.as_deref(),
        input.timeframe_hint.as_deref(),
    )
    .map_err(|e| format!("Gagal memperbarui thread: {e}"))
}

#[tauri::command]
pub fn ai_delete_thread(
    app_handle: tauri::AppHandle,
    ai_state: State<'_, AiChatState>,
    db: State<'_, DbState>,
    id: String,
) -> Result<bool, String> {
    ai_state.cancel_stream(&id);
    let data_dir = resolve_app_data_dir(&app_handle);
    remove_thread_thumbnail_dir(&data_dir, &id);
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    delete_thread(&conn, &id).map_err(|e| format!("Gagal menghapus thread: {e}"))
}

#[tauri::command]
pub fn ai_get_messages(db: State<'_, DbState>, thread_id: String) -> Result<Vec<AiMessage>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    list_messages(&conn, &thread_id).map_err(|e| format!("Gagal memuat pesan thread: {e}"))
}

#[tauri::command]
pub fn ai_cancel_stream(ai_state: State<'_, AiChatState>, thread_id: String) -> bool {
    ai_state.cancel_stream(&thread_id)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendMessageInput {
    pub thread_id: String,
    pub content: String,
    pub lang: String,
    pub profile_id: Option<String>,
    pub persona_id: Option<String>,
    pub mutation_mode: Option<String>,
    #[serde(default = "default_true")]
    pub include_auto_context: bool,
    pub auto_context_text: Option<String>,
    pub symbol_hint: Option<String>,
    pub timeframe_hint: Option<String>,
    #[serde(default)]
    pub attachments: Vec<ImageAttachmentInput>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolsetTokenEstimate {
    pub tool_count: usize,
    pub estimated_tokens: u64,
    pub is_compact: bool,
}

#[tauri::command]
pub fn ai_estimate_toolset_tokens(
    toolset_profile: String,
    mutation_mode: Option<String>,
    context_window: Option<u32>,
    supports_tools: Option<bool>,
) -> ToolsetTokenEstimate {
    let cw = context_window.unwrap_or(16_384).max(512);
    let mode = mutation_mode.as_deref().unwrap_or("read_only");
    let (tools, is_compact) =
        resolve_active_tools(supports_tools.unwrap_or(true), &toolset_profile, mode, cw);
    ToolsetTokenEstimate {
        tool_count: tools.len(),
        estimated_tokens: estimate_tools_tokens(&tools),
        is_compact,
    }
}

#[tauri::command]
pub fn ai_search_threads(
    db: State<'_, DbState>,
    query: String,
    symbol_filter: Option<String>,
) -> Result<Vec<AiThreadSearchHit>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    search_threads(&conn, &query, symbol_filter.as_deref())
        .map_err(|e| format!("Gagal mencari riwayat thread Rembug: {e}"))
}

fn prepare_thread_markdown(
    db: &State<'_, DbState>,
    thread_id: &str,
    lang: &str,
) -> Result<(String, String), String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;
    let thread = get_thread(&conn, thread_id)
        .map_err(|e| format!("Gagal membaca thread: {e}"))?
        .ok_or_else(|| "Thread tidak ditemukan.".to_string())?;
    let messages = list_messages(&conn, thread_id)
        .map_err(|e| format!("Gagal memuat pesan thread: {e}"))?;
    let custom_personas = list_custom_personas(&conn).unwrap_or_default();
    let persona = resolve_persona(lang, &custom_personas, &thread.persona_id);
    let model_name = thread
        .profile_id
        .as_deref()
        .and_then(|pid| get_profile_record(&conn, pid).ok().flatten())
        .map(|rec| rec.public.model)
        .unwrap_or_else(|| "unknown".to_string());
    let filename = suggested_export_filename(&thread);
    let md = render_thread_markdown(&thread, &messages, &persona.name, &model_name);
    Ok((filename, md))
}

#[tauri::command]
pub fn ai_render_thread_markdown(
    db: State<'_, DbState>,
    thread_id: String,
    lang: Option<String>,
) -> Result<String, String> {
    let (_, md) = prepare_thread_markdown(&db, &thread_id, lang.as_deref().unwrap_or("jv"))?;
    Ok(md)
}

#[tauri::command]
pub async fn ai_export_thread_markdown(
    db: State<'_, DbState>,
    thread_id: String,
    lang: Option<String>,
) -> Result<Option<String>, String> {
    let (filename, md) = prepare_thread_markdown(&db, &thread_id, lang.as_deref().unwrap_or("jv"))?;
    let file_handle = rfd::AsyncFileDialog::new()
        .add_filter("Markdown", &["md"])
        .set_file_name(&filename)
        .save_file()
        .await;
    let Some(handle) = file_handle else {
        return Ok(None);
    };
    let path = handle.path().to_path_buf();
    fs::write(&path, md.as_bytes())
        .map_err(|e| format!("Gagal menulis berkas Markdown: {e}"))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn ai_send_message(
    app_handle: tauri::AppHandle,
    db: State<'_, DbState>,
    ai_state: State<'_, AiChatState>,
    mcp_state: State<'_, McpServerState>,
    input: SendMessageInput,
    on_event: Channel<AiStreamEvent>,
) -> Result<(), String> {
    let raw_user_text = input.content.trim().to_string();
    if raw_user_text.is_empty() && input.attachments.is_empty() {
        return Err("Pesan tidak boleh kosong.".to_string());
    }

    let validated_attachments = validate_attachments(&input.attachments)?;
    let attachments_meta_json = if input.attachments.is_empty() {
        None
    } else {
        serde_json::to_string(
            &input
                .attachments
                .iter()
                .map(|a| {
                    json!({
                        "mimeType": a.mime_type,
                        "thumbFile": a.thumb_file,
                        "label": a.label
                    })
                })
                .collect::<Vec<_>>(),
        )
        .ok()
    };

    let data_dir = resolve_app_data_dir(&app_handle);

    // 1. Muat thread, profil LLM, persona, custom commands, dan simpan pesan user
    let (profile_rec, api_key, persona, effective_mode, history_rows, expanded_prompt) = {
        let conn = db
            .conn
            .lock()
            .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;

        let thread = get_thread(&conn, &input.thread_id)
            .map_err(|e| format!("Gagal membaca thread: {e}"))?
            .ok_or_else(|| "Thread tidak ditemukan.".to_string())?;

        let target_profile_id = input
            .profile_id
            .as_deref()
            .or(thread.profile_id.as_deref())
            .ok_or_else(|| "Belum ada profil LLM dipilih. Buka Settings -> Rembug.".to_string())?;

        let profile_rec = get_profile_record(&conn, target_profile_id)
            .map_err(|e| format!("Gagal membaca profil LLM: {e}"))?
            .ok_or_else(|| "Profil LLM tidak ditemukan.".to_string())?;

        let api_key = decrypt_profile_api_key(&profile_rec, &data_dir)?;

        let security = classify_endpoint_security(&profile_rec.public.base_url)?;
        if security.requires_insecure_ack() && !profile_rec.public.allow_insecure_http {
            return Err(
                "Endpoint publik http:// belum dikonfirmasi risikonya di Settings -> Rembug."
                    .to_string(),
            );
        }

        let target_persona_id = input.persona_id.as_deref().unwrap_or(&thread.persona_id);
        let custom_personas = list_custom_personas(&conn).unwrap_or_default();
        let persona = resolve_persona(&input.lang, &custom_personas, target_persona_id);

        let custom_commands = list_custom_commands(&conn).unwrap_or_default();
        let expanded = expand_slash_command(&raw_user_text, &input.lang, &custom_commands);

        let effective_mode = normalize_mutation_mode(
            input
                .mutation_mode
                .as_deref()
                .unwrap_or(&thread.mutation_mode),
        );

        let existing_messages = list_messages(&conn, &input.thread_id)
            .map_err(|e| format!("Gagal memuat riwayat pesan: {e}"))?;

        let auto_title = if existing_messages.is_empty()
            && (thread.title == "Rembug Anyar"
                || thread.title == "Diskusi Baru"
                || thread.title == "New Thread")
        {
            Some(raw_user_text.chars().take(52).collect::<String>())
        } else {
            None
        };

        let _ = update_thread(
            &conn,
            &input.thread_id,
            auto_title.as_deref(),
            input.profile_id.as_deref().map(Some),
            input.persona_id.as_deref(),
            Some(&effective_mode),
            input.symbol_hint.as_deref(),
            input.timeframe_hint.as_deref(),
        );

        insert_message(
            &conn,
            &input.thread_id,
            "user",
            &raw_user_text,
            None,
            attachments_meta_json.as_deref(),
            None,
            None,
            None,
        )
        .map_err(|e| format!("Gagal menyimpan pesan pengguna: {e}"))?;

        let rows = list_messages(&conn, &input.thread_id)
            .map_err(|e| format!("Gagal memuat ulang pesan: {e}"))?;

        (
            profile_rec,
            api_key,
            persona,
            effective_mode,
            rows,
            expanded.expanded_text,
        )
    };

    // 2. Jalankan eksekusi turn bersama (`execute_rembug_turn`)
    let mut history = build_history_from_db(&history_rows, validated_attachments);
    if let Some(last_msg) = history.last_mut() {
        if last_msg.role == "user" && !expanded_prompt.is_empty() {
            last_msg.content = expanded_prompt;
        }
    }

    execute_rembug_turn(
        db.inner(),
        ai_state.inner(),
        &mcp_state.ctx,
        &input.thread_id,
        &profile_rec,
        &api_key,
        &persona,
        &effective_mode,
        input.include_auto_context,
        input.auto_context_text.as_deref(),
        history,
        |ev| {
            let _ = on_event.send(ev);
        },
    )
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegenerateInput {
    pub thread_id: String,
    pub profile_id: Option<String>,
    pub persona_id: Option<String>,
    pub mutation_mode: Option<String>,
    #[serde(default)]
    pub lang: String,
    #[serde(default = "default_true")]
    pub include_auto_context: bool,
    pub auto_context_text: Option<String>,
}

/// Menghapus jawaban assistant terakhir pada thread lalu menjalankan ulang turn menggunakan
/// profil LLM, persona, dan mode mutasi yang aktif saat ini di header (ADR-0035 Fase 3 Q8).
#[tauri::command]
pub async fn ai_regenerate_last_response(
    app_handle: tauri::AppHandle,
    db: State<'_, DbState>,
    ai_state: State<'_, AiChatState>,
    mcp_state: State<'_, McpServerState>,
    input: RegenerateInput,
    on_event: Channel<AiStreamEvent>,
) -> Result<(), String> {
    let data_dir = resolve_app_data_dir(&app_handle);

    let (profile_rec, api_key, persona, effective_mode, history_rows, expanded_prompt) = {
        let conn = db
            .conn
            .lock()
            .map_err(|_| "Kunci database SQLite sedang sibuk.".to_string())?;

        let thread = get_thread(&conn, &input.thread_id)
            .map_err(|e| format!("Gagal membaca thread: {e}"))?
            .ok_or_else(|| "Thread tidak ditemukan.".to_string())?;

        let target_profile_id = input
            .profile_id
            .as_deref()
            .or(thread.profile_id.as_deref())
            .ok_or_else(|| "Belum ada profil LLM dipilih. Buka Settings -> Rembug.".to_string())?;

        let profile_rec = get_profile_record(&conn, target_profile_id)
            .map_err(|e| format!("Gagal membaca profil LLM: {e}"))?
            .ok_or_else(|| "Profil LLM tidak ditemukan.".to_string())?;

        let api_key = decrypt_profile_api_key(&profile_rec, &data_dir)?;
        let security = classify_endpoint_security(&profile_rec.public.base_url)?;
        if security.requires_insecure_ack() && !profile_rec.public.allow_insecure_http {
            return Err(
                "Endpoint publik http:// belum dikonfirmasi risikonya di Settings -> Rembug."
                    .to_string(),
            );
        }

        // Hapus pesan assistant terakhir secara atomik sebelum regenerasi
        let _ = delete_last_assistant_message(&conn, &input.thread_id)
            .map_err(|e| format!("Gagal menghapus jawaban terakhir: {e}"))?;

        let rows = list_messages(&conn, &input.thread_id)
            .map_err(|e| format!("Gagal memuat ulang pesan: {e}"))?;
        let Some(last_user) = rows.last().filter(|m| m.role == "user") else {
            return Err("Tidak ada pesan pengguna terakhir untuk diulang.".to_string());
        };

        let target_persona_id = input.persona_id.as_deref().unwrap_or(&thread.persona_id);
        let custom_personas = list_custom_personas(&conn).unwrap_or_default();
        let persona = resolve_persona(&input.lang, &custom_personas, target_persona_id);

        let custom_commands = list_custom_commands(&conn).unwrap_or_default();
        let expanded = expand_slash_command(&last_user.content, &input.lang, &custom_commands);

        let effective_mode = normalize_mutation_mode(
            input
                .mutation_mode
                .as_deref()
                .unwrap_or(&thread.mutation_mode),
        );

        let _ = update_thread(
            &conn,
            &input.thread_id,
            None,
            input.profile_id.as_deref().map(Some),
            input.persona_id.as_deref(),
            Some(&effective_mode),
            None,
            None,
        );

        (
            profile_rec,
            api_key,
            persona,
            effective_mode,
            rows,
            expanded.expanded_text,
        )
    };

    // Base64 gambar tidak disimpan di SQLite: gunakan isi teks saja + catatan ringan bila ada lampiran lama
    let mut history = build_history_from_db(&history_rows, Vec::new());
    if let Some(last_msg) = history.last_mut() {
        if last_msg.role == "user" && !expanded_prompt.is_empty() {
            let had_att = history_rows
                .last()
                .and_then(|m| m.attachments_json.as_deref())
                .is_some();
            last_msg.content = if had_att {
                format!("{expanded_prompt}\n[Catatan: gambar lampiran sebelumnya tidak disertakan saat regenerasi]")
            } else {
                expanded_prompt
            };
        }
    }

    execute_rembug_turn(
        db.inner(),
        ai_state.inner(),
        &mcp_state.ctx,
        &input.thread_id,
        &profile_rec,
        &api_key,
        &persona,
        &effective_mode,
        input.include_auto_context,
        input.auto_context_text.as_deref(),
        history,
        |ev| {
            let _ = on_event.send(ev);
        },
    )
    .await
}
