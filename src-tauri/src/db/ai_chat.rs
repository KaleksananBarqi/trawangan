//! Sub-modul persistensi SQLite v6 untuk fitur `Rembug` (AI Chat & Custom LLM Hub).
//!
//! Seluruh tabel `ai_*` terisolasi penuh dari `Local MCP Bridge` dan ekspor `SavedWorkspace`.
//! API key disimpan terenkripsi AEAD (`ChaCha20-Poly1305`) via `crate::crypto_vault` dan hanya
//! dikembalikan ke WebView dalam bentuk tersamarkan (`api_key_hint`).

use crate::crypto_vault::{mask_api_key, open_secret_in_dir, seal_secret_in_dir};
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Membuat 4 tabel terisolasi `Rembug` dan indeks riwayat pesan (migrasi v6).
pub fn create_tables(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS ai_profiles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            protocol TEXT NOT NULL,
            base_url TEXT NOT NULL,
            model TEXT NOT NULL,
            api_key_enc TEXT NOT NULL DEFAULT '',
            api_key_hint TEXT NOT NULL DEFAULT '',
            allow_insecure_http INTEGER NOT NULL DEFAULT 0,
            supports_tools INTEGER NOT NULL DEFAULT 1,
            supports_vision INTEGER NOT NULL DEFAULT 0,
            toolset_profile TEXT NOT NULL DEFAULT 'core_read_only',
            temperature REAL,
            max_tokens INTEGER,
            is_default INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ai_personas (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            system_prompt TEXT NOT NULL,
            forked_from TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ai_threads (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            profile_id TEXT REFERENCES ai_profiles(id) ON DELETE SET NULL,
            persona_id TEXT NOT NULL DEFAULT 'kresna',
            mutation_mode TEXT NOT NULL DEFAULT 'ask',
            symbol_hint TEXT,
            timeframe_hint TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ai_messages (
            id TEXT PRIMARY KEY,
            thread_id TEXT NOT NULL REFERENCES ai_threads(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            content TEXT NOT NULL DEFAULT '',
            reasoning_content TEXT,
            attachments_json TEXT,
            tool_calls_json TEXT,
            tool_results_json TEXT,
            usage_json TEXT,
            created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_ai_messages_thread_created
            ON ai_messages(thread_id, created_at);",
    )
}

/// Membuat tabel `ai_commands` untuk custom `Rembug Slash Command` (migrasi v7).
pub fn create_commands_table(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS ai_commands (
            id TEXT PRIMARY KEY,
            slug TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            template TEXT NOT NULL,
            forked_from TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );",
    )
}

/// Record custom `/slash` command tersimpan di tabel `ai_commands`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCustomCommand {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub template: String,
    pub forked_from: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCustomCommandInput {
    pub id: Option<String>,
    pub slug: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub template: String,
    pub forked_from: Option<String>,
}

/// DTO aman profil LLM yang dikirim ke frontend (tanpa `api_key_enc` maupun plaintext).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProfilePublic {
    pub id: String,
    pub name: String,
    pub protocol: String,
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub api_key_hint: String,
    pub allow_insecure_http: bool,
    pub supports_tools: bool,
    pub supports_vision: bool,
    pub toolset_profile: String,
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    pub context_window: Option<u32>,
    pub is_default: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

/// Record internal profil LLM di sisi Rust (memuat ciphertext untuk dekripsi saat request HTTP).
#[derive(Debug, Clone)]
pub struct AiProfileRecord {
    pub public: AiProfilePublic,
    pub api_key_enc: String,
}

/// Payload input penyimpanan/pembaruan profil LLM dari UI Settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProfileUpsertInput {
    pub id: Option<String>,
    pub name: String,
    pub protocol: String,
    pub base_url: String,
    pub model: String,
    /// Jika `Some("")`, hapus API key; jika `None`, pertahankan key tersimpan; jika berisi teks, perbarui.
    pub api_key: Option<String>,
    #[serde(default)]
    pub allow_insecure_http: bool,
    #[serde(default = "default_true")]
    pub supports_tools: bool,
    #[serde(default)]
    pub supports_vision: bool,
    pub toolset_profile: Option<String>,
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    pub context_window: Option<u32>,
    #[serde(default)]
    pub is_default: bool,
}

fn default_true() -> bool {
    true
}

/// Record custom persona tersimpan di tabel `ai_personas`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCustomPersona {
    pub id: String,
    pub name: String,
    pub description: String,
    pub system_prompt: String,
    pub forked_from: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiCustomPersonaInput {
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub system_prompt: String,
    pub forked_from: Option<String>,
}

/// Record thread percakapan `Rembug` (global lintas workspace).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiThread {
    pub id: String,
    pub title: String,
    pub profile_id: Option<String>,
    pub persona_id: String,
    pub mutation_mode: String,
    pub symbol_hint: Option<String>,
    pub timeframe_hint: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

/// Hasil pencarian riwayat thread beserta cuplikan singkat pencocokan.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiThreadSearchHit {
    pub thread: AiThread,
    pub match_snippet: String,
    pub matched_in: String,
}

/// Record pesan dalam thread `Rembug`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMessage {
    pub id: String,
    pub thread_id: String,
    pub role: String,
    pub content: String,
    pub reasoning_content: Option<String>,
    pub attachments_json: Option<String>,
    pub tool_calls_json: Option<String>,
    pub tool_results_json: Option<String>,
    pub usage_json: Option<String>,
    pub created_at: i64,
}

pub fn normalize_protocol(raw: &str) -> String {
    match raw.trim().to_lowercase().as_str() {
        "anthropic" => "anthropic".to_string(),
        "gemini" => "gemini".to_string(),
        _ => "openai_compat".to_string(),
    }
}

pub fn normalize_toolset_profile(raw: Option<&str>) -> String {
    match raw.unwrap_or("core_read_only").trim().to_lowercase().as_str() {
        "no_tools" => "no_tools".to_string(),
        "full_read_only" => "full_read_only".to_string(),
        "full_with_mutations" => "full_with_mutations".to_string(),
        _ => "core_read_only".to_string(),
    }
}

pub fn normalize_mutation_mode(raw: &str) -> String {
    match raw.trim().to_lowercase().as_str() {
        "ask" => "ask".to_string(),
        "autonomous" => "autonomous".to_string(),
        _ => "read_only".to_string(),
    }
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn gen_id(prefix: &str) -> String {
    let mut rnd = [0u8; 6];
    let _ = getrandom::getrandom(&mut rnd);
    format!("{prefix}_{}_{}", now_ms(), hex::encode(rnd))
}

fn row_to_profile_record(row: &rusqlite::Row<'_>) -> Result<AiProfileRecord> {
    let api_key_enc: String = row.get(5)?;
    let api_key_hint: String = row.get(6)?;
    Ok(AiProfileRecord {
        public: AiProfilePublic {
            id: row.get(0)?,
            name: row.get(1)?,
            protocol: row.get(2)?,
            base_url: row.get(3)?,
            model: row.get(4)?,
            has_api_key: !api_key_enc.is_empty(),
            api_key_hint,
            allow_insecure_http: row.get::<_, i64>(7)? != 0,
            supports_tools: row.get::<_, i64>(8)? != 0,
            supports_vision: row.get::<_, i64>(9)? != 0,
            toolset_profile: row.get(10)?,
            temperature: row.get(11)?,
            max_tokens: row.get::<_, Option<i64>>(12)?.map(|v| v.max(1) as u32),
            is_default: row.get::<_, i64>(13)? != 0,
            created_at: row.get(14)?,
            updated_at: row.get(15)?,
            context_window: row.get::<_, Option<i64>>(16)?.map(|v| v.max(512) as u32),
        },
        api_key_enc,
    })
}

/// Mengambil seluruh profil LLM dalam bentuk aman (tanpa key terenkripsi/plaintext).
pub fn list_profiles(conn: &Connection) -> Result<Vec<AiProfilePublic>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, protocol, base_url, model, api_key_enc, api_key_hint,
                allow_insecure_http, supports_tools, supports_vision, toolset_profile,
                temperature, max_tokens, is_default, created_at, updated_at, context_window
         FROM ai_profiles
         ORDER BY is_default DESC, updated_at DESC",
    )?;
    let rows = stmt.query_map([], row_to_profile_record)?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?.public);
    }
    Ok(out)
}

/// Mengambil satu record internal profil LLM (beserta ciphertext key untuk sisi Rust).
pub fn get_profile_record(conn: &Connection, id: &str) -> Result<Option<AiProfileRecord>> {
    conn.query_row(
        "SELECT id, name, protocol, base_url, model, api_key_enc, api_key_hint,
                allow_insecure_http, supports_tools, supports_vision, toolset_profile,
                temperature, max_tokens, is_default, created_at, updated_at, context_window
         FROM ai_profiles
         WHERE id = ?1",
        params![id],
        row_to_profile_record,
    )
    .optional()
}

/// Mengambil API key plaintext untuk dipakai di memori Rust saat melakukan panggilan HTTP.
pub fn decrypt_profile_api_key(
    record: &AiProfileRecord,
    app_data_dir: &Path,
) -> std::result::Result<String, String> {
    if record.api_key_enc.is_empty() {
        return Ok(String::new());
    }
    open_secret_in_dir(app_data_dir, &record.api_key_enc)
}

/// Menyimpan atau memperbarui profil LLM secara atomik dan mengenkripsi API key via AEAD.
pub fn upsert_profile(
    conn: &Connection,
    app_data_dir: &Path,
    input: &AiProfileUpsertInput,
) -> std::result::Result<AiProfilePublic, String> {
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| gen_id("prof"));
    let name = input.name.trim();
    if name.is_empty() {
        return Err("Nama profil LLM wajib diisi.".to_string());
    }
    let base_url = input.base_url.trim().trim_end_matches('/');
    if base_url.is_empty() {
        return Err("Base URL endpoint wajib diisi.".to_string());
    }
    let model = input.model.trim();
    if model.is_empty() {
        return Err("Nama model wajib diisi.".to_string());
    }

    let existing = get_profile_record(conn, &id)
        .map_err(|e| format!("Gagal membaca profil lama: {e}"))?;

    let (api_key_enc, api_key_hint) = match &input.api_key {
        Some(raw) if raw.trim().is_empty() => (String::new(), String::new()),
        Some(raw) => {
            let trimmed = raw.trim();
            let enc = seal_secret_in_dir(app_data_dir, trimmed)?;
            let hint = mask_api_key(trimmed);
            (enc, hint)
        }
        None => match &existing {
            Some(prev) => (prev.api_key_enc.clone(), prev.public.api_key_hint.clone()),
            None => (String::new(), String::new()),
        },
    };

    let now = now_ms();
    let created_at = existing.as_ref().map(|p| p.public.created_at).unwrap_or(now);
    let protocol = normalize_protocol(&input.protocol);
    let toolset_profile = normalize_toolset_profile(input.toolset_profile.as_deref());

    let profile_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM ai_profiles", [], |r| r.get(0))
        .unwrap_or(0);
    let make_default = input.is_default || (existing.is_none() && profile_count == 0);

    super::with_transaction(conn, "BEGIN IMMEDIATE;", || {
        if make_default {
            conn.execute("UPDATE ai_profiles SET is_default = 0", [])?;
        }
        conn.execute(
            "INSERT INTO ai_profiles (
                id, name, protocol, base_url, model, api_key_enc, api_key_hint,
                allow_insecure_http, supports_tools, supports_vision, toolset_profile,
                temperature, max_tokens, is_default, created_at, updated_at, context_window
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                protocol = excluded.protocol,
                base_url = excluded.base_url,
                model = excluded.model,
                api_key_enc = excluded.api_key_enc,
                api_key_hint = excluded.api_key_hint,
                allow_insecure_http = excluded.allow_insecure_http,
                supports_tools = excluded.supports_tools,
                supports_vision = excluded.supports_vision,
                toolset_profile = excluded.toolset_profile,
                temperature = excluded.temperature,
                max_tokens = excluded.max_tokens,
                is_default = excluded.is_default,
                updated_at = excluded.updated_at,
                context_window = excluded.context_window",
            params![
                id,
                name,
                protocol,
                base_url,
                model,
                api_key_enc,
                api_key_hint,
                if input.allow_insecure_http { 1 } else { 0 },
                if input.supports_tools { 1 } else { 0 },
                if input.supports_vision { 1 } else { 0 },
                toolset_profile,
                input.temperature,
                input.max_tokens.map(|v| v as i64),
                if make_default { 1 } else { 0 },
                created_at,
                now,
                input.context_window.map(|v| v.max(512) as i64)
            ],
        )?;
        Ok(())
    })
    .map_err(|e| format!("Gagal menyimpan profil LLM: {e}"))?;

    get_profile_record(conn, &id)
        .map_err(|e| format!("Gagal memuat ulang profil LLM: {e}"))?
        .map(|r| r.public)
        .ok_or_else(|| "Profil LLM tidak ditemukan setelah disimpan.".to_string())
}

pub fn delete_profile(conn: &Connection, id: &str) -> Result<bool> {
    let changed = conn.execute("DELETE FROM ai_profiles WHERE id = ?1", params![id])?;
    if changed > 0 {
        let has_default: i64 = conn.query_row(
            "SELECT COUNT(*) FROM ai_profiles WHERE is_default = 1",
            [],
            |r| r.get(0),
        )?;
        if has_default == 0 {
            let _ = conn.execute(
                "UPDATE ai_profiles SET is_default = 1
                 WHERE id = (SELECT id FROM ai_profiles ORDER BY updated_at DESC LIMIT 1)",
                [],
            );
        }
    }
    Ok(changed > 0)
}

// ============================================================================
// Custom Personas (`ai_personas`)
// ============================================================================

pub fn list_custom_personas(conn: &Connection) -> Result<Vec<AiCustomPersona>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, description, system_prompt, forked_from, created_at, updated_at
         FROM ai_personas
         ORDER BY updated_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(AiCustomPersona {
            id: row.get(0)?,
            name: row.get(1)?,
            description: row.get(2)?,
            system_prompt: row.get(3)?,
            forked_from: row.get(4)?,
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
        })
    })?;
    rows.collect()
}

pub fn get_custom_persona(conn: &Connection, id: &str) -> Result<Option<AiCustomPersona>> {
    conn.query_row(
        "SELECT id, name, description, system_prompt, forked_from, created_at, updated_at
         FROM ai_personas WHERE id = ?1",
        params![id],
        |row| {
            Ok(AiCustomPersona {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                system_prompt: row.get(3)?,
                forked_from: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        },
    )
    .optional()
}

pub fn upsert_custom_persona(
    conn: &Connection,
    input: &AiCustomPersonaInput,
) -> std::result::Result<AiCustomPersona, String> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err("Nama persona wajib diisi.".to_string());
    }
    let system_prompt = input.system_prompt.trim();
    if system_prompt.is_empty() {
        return Err("Instruksi system prompt persona wajib diisi.".to_string());
    }
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| gen_id("persona"));

    // Larang menimpa ID persona bawaan
    if matches!(
        id.as_str(),
        "kresna" | "titen" | "bedah" | "cangkruk" | "bagong"
    ) {
        return Err("ID persona bawaan tidak boleh ditimpa. Gunakan fitur duplikasi (fork).".to_string());
    }

    let existing = get_custom_persona(conn, &id)
        .map_err(|e| format!("Gagal membaca persona lama: {e}"))?;
    let now = now_ms();
    let created_at = existing.map(|p| p.created_at).unwrap_or(now);

    conn.execute(
        "INSERT INTO ai_personas (id, name, description, system_prompt, forked_from, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            description = excluded.description,
            system_prompt = excluded.system_prompt,
            forked_from = excluded.forked_from,
            updated_at = excluded.updated_at",
        params![
            id,
            name,
            input.description.trim(),
            system_prompt,
            input.forked_from.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            created_at,
            now
        ],
    )
    .map_err(|e| format!("Gagal menyimpan persona kustom: {e}"))?;

    get_custom_persona(conn, &id)
        .map_err(|e| format!("Gagal memuat ulang persona: {e}"))?
        .ok_or_else(|| "Persona tidak ditemukan setelah disimpan.".to_string())
}

pub fn delete_custom_persona(conn: &Connection, id: &str) -> Result<bool> {
    let changed = conn.execute("DELETE FROM ai_personas WHERE id = ?1", params![id])?;
    if changed > 0 {
        // Kembalikan thread yang memakai persona terhapus ke default 'kresna'
        let _ = conn.execute(
            "UPDATE ai_threads SET persona_id = 'kresna' WHERE persona_id = ?1",
            params![id],
        );
    }
    Ok(changed > 0)
}

// ============================================================================
// Threads (`ai_threads`) — Global Lintas Workspace
// ============================================================================

fn row_to_thread(row: &rusqlite::Row<'_>) -> Result<AiThread> {
    Ok(AiThread {
        id: row.get(0)?,
        title: row.get(1)?,
        profile_id: row.get(2)?,
        persona_id: row.get(3)?,
        mutation_mode: row.get(4)?,
        symbol_hint: row.get(5)?,
        timeframe_hint: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

pub fn list_threads(conn: &Connection, symbol_filter: Option<&str>) -> Result<Vec<AiThread>> {
    if let Some(sym) = symbol_filter.map(str::trim).filter(|s| !s.is_empty()) {
        let mut stmt = conn.prepare(
            "SELECT id, title, profile_id, persona_id, mutation_mode, symbol_hint, timeframe_hint, created_at, updated_at
             FROM ai_threads
             WHERE UPPER(COALESCE(symbol_hint, '')) = UPPER(?1)
             ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map(params![sym], row_to_thread)?;
        return rows.collect();
    }

    let mut stmt = conn.prepare(
        "SELECT id, title, profile_id, persona_id, mutation_mode, symbol_hint, timeframe_hint, created_at, updated_at
         FROM ai_threads
         ORDER BY updated_at DESC",
    )?;
    let rows = stmt.query_map([], row_to_thread)?;
    rows.collect()
}

pub fn get_thread(conn: &Connection, id: &str) -> Result<Option<AiThread>> {
    conn.query_row(
        "SELECT id, title, profile_id, persona_id, mutation_mode, symbol_hint, timeframe_hint, created_at, updated_at
         FROM ai_threads WHERE id = ?1",
        params![id],
        row_to_thread,
    )
    .optional()
}

pub fn create_thread(
    conn: &Connection,
    title: &str,
    profile_id: Option<&str>,
    persona_id: Option<&str>,
    symbol_hint: Option<&str>,
    timeframe_hint: Option<&str>,
) -> Result<AiThread> {
    create_thread_with_mode(
        conn,
        title,
        profile_id,
        persona_id,
        Some("ask"),
        symbol_hint,
        timeframe_hint,
    )
}

pub fn create_thread_with_mode(
    conn: &Connection,
    title: &str,
    profile_id: Option<&str>,
    persona_id: Option<&str>,
    mutation_mode: Option<&str>,
    symbol_hint: Option<&str>,
    timeframe_hint: Option<&str>,
) -> Result<AiThread> {
    let id = gen_id("thr");
    let now = now_ms();
    let clean_title = {
        let t = title.trim();
        if t.is_empty() {
            "Rembug Anyar".to_string()
        } else {
            t.chars().take(120).collect()
        }
    };
    let clean_persona = persona_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("kresna");
    let clean_mode = normalize_mutation_mode(mutation_mode.unwrap_or("ask"));

    conn.execute(
        "INSERT INTO ai_threads (id, title, profile_id, persona_id, mutation_mode, symbol_hint, timeframe_hint, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            id,
            clean_title,
            profile_id.map(str::trim).filter(|s| !s.is_empty()),
            clean_persona,
            clean_mode,
            symbol_hint.map(str::trim).filter(|s| !s.is_empty()),
            timeframe_hint.map(str::trim).filter(|s| !s.is_empty()),
            now,
            now
        ],
    )?;
    Ok(AiThread {
        id,
        title: clean_title,
        profile_id: profile_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        persona_id: clean_persona.to_string(),
        mutation_mode: clean_mode,
        symbol_hint: symbol_hint.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        timeframe_hint: timeframe_hint.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        created_at: now,
        updated_at: now,
    })
}

pub fn update_thread(
    conn: &Connection,
    id: &str,
    title: Option<&str>,
    profile_id: Option<Option<&str>>,
    persona_id: Option<&str>,
    mutation_mode: Option<&str>,
    symbol_hint: Option<&str>,
    timeframe_hint: Option<&str>,
) -> Result<Option<AiThread>> {
    let Some(mut thread) = get_thread(conn, id)? else {
        return Ok(None);
    };
    if let Some(t) = title.map(str::trim).filter(|s| !s.is_empty()) {
        thread.title = t.chars().take(120).collect();
    }
    if let Some(pid) = profile_id {
        thread.profile_id = pid.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    }
    if let Some(pers) = persona_id.map(str::trim).filter(|s| !s.is_empty()) {
        thread.persona_id = pers.to_string();
    }
    if let Some(mm) = mutation_mode {
        thread.mutation_mode = normalize_mutation_mode(mm);
    }
    if let Some(sym) = symbol_hint.map(str::trim).filter(|s| !s.is_empty()) {
        thread.symbol_hint = Some(sym.to_string());
    }
    if let Some(tf) = timeframe_hint.map(str::trim).filter(|s| !s.is_empty()) {
        thread.timeframe_hint = Some(tf.to_string());
    }
    thread.updated_at = now_ms();

    conn.execute(
        "UPDATE ai_threads
         SET title = ?1, profile_id = ?2, persona_id = ?3, mutation_mode = ?4,
             symbol_hint = ?5, timeframe_hint = ?6, updated_at = ?7
         WHERE id = ?8",
        params![
            thread.title,
            thread.profile_id,
            thread.persona_id,
            thread.mutation_mode,
            thread.symbol_hint,
            thread.timeframe_hint,
            thread.updated_at,
            thread.id
        ],
    )?;
    Ok(Some(thread))
}

pub fn delete_thread(conn: &Connection, id: &str) -> Result<bool> {
    let changed = conn.execute("DELETE FROM ai_threads WHERE id = ?1", params![id])?;
    Ok(changed > 0)
}

/// Membuat snippet ringkas (~90 karakter) di sekitar kecocokan kata kunci.
fn build_match_snippet(content: &str, needle_lower: &str) -> String {
    let flat: String = content.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.is_empty() {
        return String::new();
    }
    let flat_lower = flat.to_lowercase();
    let Some(byte_pos) = flat_lower.find(needle_lower) else {
        let mut s: String = flat.chars().take(90).collect();
        if flat.chars().count() > 90 {
            s.push('…');
        }
        return s;
    };
    let char_pos = flat_lower[..byte_pos].chars().count();
    let total_chars = flat.chars().count();
    let start = char_pos.saturating_sub(30);
    let end = (start + 90).min(total_chars);
    let body: String = flat.chars().skip(start).take(end - start).collect();
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.push_str(&body);
    if end < total_chars {
        out.push('…');
    }
    out
}

/// Mencari thread lintas judul, `symbol_hint`, dan `ai_messages.content` memakai SQLite `LIKE`
/// (*case-insensitive*, tanpa FTS5 agar skema tetap ringkas).
pub fn search_threads(
    conn: &Connection,
    query: &str,
    symbol_filter: Option<&str>,
) -> Result<Vec<AiThreadSearchHit>> {
    let q = query.trim();
    if q.is_empty() {
        let threads = list_threads(conn, symbol_filter)?;
        return Ok(threads
            .into_iter()
            .map(|thread| AiThreadSearchHit {
                thread,
                match_snippet: String::new(),
                matched_in: "all".to_string(),
            })
            .collect());
    }

    let escaped = q
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    let pattern = format!("%{escaped}%");
    let needle_lower = q.to_lowercase();
    let sym = symbol_filter
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_uppercase);

    let mut stmt = conn.prepare(
        "SELECT t.id, t.title, t.profile_id, t.persona_id, t.mutation_mode,
                t.symbol_hint, t.timeframe_hint, t.created_at, t.updated_at,
                (SELECT m.content FROM ai_messages m
                 WHERE m.thread_id = t.id AND LOWER(m.content) LIKE LOWER(?1) ESCAPE '\\'
                 ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS msg_match
         FROM ai_threads t
         WHERE (
             LOWER(t.title) LIKE LOWER(?1) ESCAPE '\\'
             OR LOWER(COALESCE(t.symbol_hint, '')) LIKE LOWER(?1) ESCAPE '\\'
             OR EXISTS (
                 SELECT 1 FROM ai_messages m
                 WHERE m.thread_id = t.id AND LOWER(m.content) LIKE LOWER(?1) ESCAPE '\\'
             )
         )
         AND (?2 IS NULL OR UPPER(COALESCE(t.symbol_hint, '')) = ?2)
         ORDER BY t.updated_at DESC",
    )?;

    let rows = stmt.query_map(params![pattern, sym], |row| {
        let thread = row_to_thread(row)?;
        let msg_match: Option<String> = row.get(9)?;
        Ok((thread, msg_match))
    })?;

    let mut hits = Vec::new();
    for item in rows {
        let (thread, msg_match) = item?;
        let title_match = thread.title.to_lowercase().contains(&needle_lower);
        let sym_match = thread
            .symbol_hint
            .as_deref()
            .map(|s| s.to_lowercase().contains(&needle_lower))
            .unwrap_or(false);

        let (matched_in, match_snippet) = if let Some(msg_text) = msg_match {
            let label = if title_match { "title" } else { "message" };
            (label.to_string(), build_match_snippet(&msg_text, &needle_lower))
        } else if title_match {
            ("title".to_string(), build_match_snippet(&thread.title, &needle_lower))
        } else if sym_match {
            (
                "symbol".to_string(),
                thread.symbol_hint.clone().unwrap_or_default(),
            )
        } else {
            ("title".to_string(), String::new())
        };

        hits.push(AiThreadSearchHit {
            thread,
            match_snippet,
            matched_in,
        });
    }
    Ok(hits)
}

/// Menghapus pesan terakhir dalam thread hanya jika perannya `assistant` (untuk alur *Regenerate*).
pub fn delete_last_assistant_message(conn: &Connection, thread_id: &str) -> Result<Option<AiMessage>> {
    let last: Option<AiMessage> = conn
        .query_row(
            "SELECT id, thread_id, role, content, reasoning_content, attachments_json,
                    tool_calls_json, tool_results_json, usage_json, created_at
             FROM ai_messages
             WHERE thread_id = ?1
             ORDER BY created_at DESC, rowid DESC
             LIMIT 1",
            params![thread_id],
            |row| {
                Ok(AiMessage {
                    id: row.get(0)?,
                    thread_id: row.get(1)?,
                    role: row.get(2)?,
                    content: row.get(3)?,
                    reasoning_content: row.get(4)?,
                    attachments_json: row.get(5)?,
                    tool_calls_json: row.get(6)?,
                    tool_results_json: row.get(7)?,
                    usage_json: row.get(8)?,
                    created_at: row.get(9)?,
                })
            },
        )
        .optional()?;

    let Some(msg) = last else {
        return Ok(None);
    };
    if msg.role != "assistant" {
        return Ok(None);
    }
    conn.execute("DELETE FROM ai_messages WHERE id = ?1", params![msg.id])?;
    Ok(Some(msg))
}

/// Menghapus direktori thumbnail lokal milik thread tertentu (non-fatal jika belum ada).
pub fn remove_thread_thumbnail_dir(app_data_dir: &Path, thread_id: &str) {
    let clean_id: String = thread_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean_id.is_empty() {
        return;
    }
    let dir = app_data_dir.join("rembug_thumbs").join(clean_id);
    if dir.exists() {
        let _ = std::fs::remove_dir_all(dir);
    }
}

// ============================================================================
// Custom Slash Commands (`ai_commands`) — Migrasi v7
// ============================================================================

fn normalize_command_slug(raw: &str) -> std::result::Result<String, String> {
    let clean = raw.trim().trim_start_matches('/').to_lowercase();
    if clean.is_empty() {
        return Err("Slug command wajib diisi (contoh: smc-scalp).".to_string());
    }
    if !clean
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
    {
        return Err("Slug command hanya boleh berisi huruf kecil, angka, '-' atau '_'.".to_string());
    }
    Ok(clean)
}

pub fn list_custom_commands(conn: &Connection) -> Result<Vec<AiCustomCommand>> {
    let mut stmt = conn.prepare(
        "SELECT id, slug, name, description, template, forked_from, created_at, updated_at
         FROM ai_commands
         ORDER BY updated_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(AiCustomCommand {
            id: row.get(0)?,
            slug: row.get(1)?,
            name: row.get(2)?,
            description: row.get(3)?,
            template: row.get(4)?,
            forked_from: row.get(5)?,
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
        })
    })?;
    rows.collect()
}

pub fn get_custom_command(conn: &Connection, id: &str) -> Result<Option<AiCustomCommand>> {
    conn.query_row(
        "SELECT id, slug, name, description, template, forked_from, created_at, updated_at
         FROM ai_commands WHERE id = ?1",
        params![id],
        |row| {
            Ok(AiCustomCommand {
                id: row.get(0)?,
                slug: row.get(1)?,
                name: row.get(2)?,
                description: row.get(3)?,
                template: row.get(4)?,
                forked_from: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        },
    )
    .optional()
}

pub fn upsert_custom_command(
    conn: &Connection,
    input: &AiCustomCommandInput,
) -> std::result::Result<AiCustomCommand, String> {
    let slug = normalize_command_slug(&input.slug)?;
    if crate::mcp::prompts::is_builtin_slash_slug(&slug) {
        return Err(format!(
            "Slug '/{slug}' milik command bawaan dan tidak boleh ditimpa. Gunakan fitur duplikasi (fork) dengan slug baru."
        ));
    }
    let template = input.template.trim();
    if template.is_empty() {
        return Err("Template prompt command wajib diisi.".to_string());
    }
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| gen_id("cmd"));
    let display_name = {
        let n = input.name.trim();
        if n.is_empty() {
            format!("/{slug}")
        } else if n.starts_with('/') {
            n.to_string()
        } else {
            format!("/{n}")
        }
    };

    let existing = get_custom_command(conn, &id)
        .map_err(|e| format!("Gagal membaca command lama: {e}"))?;
    let now = now_ms();
    let created_at = existing.map(|c| c.created_at).unwrap_or(now);

    conn.execute(
        "INSERT INTO ai_commands (id, slug, name, description, template, forked_from, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
            slug = excluded.slug,
            name = excluded.name,
            description = excluded.description,
            template = excluded.template,
            forked_from = excluded.forked_from,
            updated_at = excluded.updated_at",
        params![
            id,
            slug,
            display_name,
            input.description.trim(),
            template,
            input.forked_from.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            created_at,
            now
        ],
    )
    .map_err(|e| format!("Gagal menyimpan slash command: {e}"))?;

    get_custom_command(conn, &id)
        .map_err(|e| format!("Gagal memuat ulang slash command: {e}"))?
        .ok_or_else(|| "Slash command tidak ditemukan setelah disimpan.".to_string())
}

pub fn delete_custom_command(conn: &Connection, id: &str) -> Result<bool> {
    let changed = conn.execute("DELETE FROM ai_commands WHERE id = ?1", params![id])?;
    Ok(changed > 0)
}

// ============================================================================
// Messages (`ai_messages`)
// ============================================================================

pub fn list_messages(conn: &Connection, thread_id: &str) -> Result<Vec<AiMessage>> {
    let mut stmt = conn.prepare(
        "SELECT id, thread_id, role, content, reasoning_content, attachments_json,
                tool_calls_json, tool_results_json, usage_json, created_at
         FROM ai_messages
         WHERE thread_id = ?1
         ORDER BY created_at ASC, rowid ASC",
    )?;
    let rows = stmt.query_map(params![thread_id], |row| {
        Ok(AiMessage {
            id: row.get(0)?,
            thread_id: row.get(1)?,
            role: row.get(2)?,
            content: row.get(3)?,
            reasoning_content: row.get(4)?,
            attachments_json: row.get(5)?,
            tool_calls_json: row.get(6)?,
            tool_results_json: row.get(7)?,
            usage_json: row.get(8)?,
            created_at: row.get(9)?,
        })
    })?;
    rows.collect()
}

pub fn insert_message(
    conn: &Connection,
    thread_id: &str,
    role: &str,
    content: &str,
    reasoning_content: Option<&str>,
    attachments_json: Option<&str>,
    tool_calls_json: Option<&str>,
    tool_results_json: Option<&str>,
    usage_json: Option<&str>,
) -> Result<AiMessage> {
    let id = gen_id("msg");
    let now = now_ms();
    conn.execute(
        "INSERT INTO ai_messages (
            id, thread_id, role, content, reasoning_content, attachments_json,
            tool_calls_json, tool_results_json, usage_json, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            thread_id,
            role,
            content,
            reasoning_content,
            attachments_json,
            tool_calls_json,
            tool_results_json,
            usage_json,
            now
        ],
    )?;
    let _ = conn.execute(
        "UPDATE ai_threads SET updated_at = ?1 WHERE id = ?2",
        params![now, thread_id],
    );
    Ok(AiMessage {
        id,
        thread_id: thread_id.to_string(),
        role: role.to_string(),
        content: content.to_string(),
        reasoning_content: reasoning_content.map(str::to_string),
        attachments_json: attachments_json.map(str::to_string),
        tool_calls_json: tool_calls_json.map(str::to_string),
        tool_results_json: tool_results_json.map(str::to_string),
        usage_json: usage_json.map(str::to_string),
        created_at: now,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_connection;
    use std::fs;

    #[test]
    fn test_ai_chat_migration_v6_and_crud_isolation() {
        let temp_dir = std::env::temp_dir().join(format!(
            "trawangan_ai_db_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let conn = Connection::open_in_memory().unwrap();
        init_connection(&conn).unwrap();
        // Idempoten saat dijalankan ulang
        init_connection(&conn).unwrap();

        let ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(ver, crate::db::migrations::CURRENT_SCHEMA_VERSION);

        // Upsert profil dengan API key terenkripsi AEAD
        let prof = upsert_profile(
            &conn,
            &temp_dir,
            &AiProfileUpsertInput {
                id: None,
                name: "OpenRouter Test".to_string(),
                protocol: "openai_compat".to_string(),
                base_url: "https://openrouter.ai/api/v1/".to_string(),
                model: "anthropic/claude-sonnet-4".to_string(),
                api_key: Some("sk-or-v1-super-secret-1234".to_string()),
                allow_insecure_http: false,
                supports_tools: true,
                supports_vision: true,
                toolset_profile: Some("full_read_only".to_string()),
                temperature: Some(0.2),
                max_tokens: Some(4096),
                context_window: Some(128000),
                is_default: true,
            },
        )
        .unwrap();
        assert_eq!(prof.context_window, Some(128000));
        assert_eq!(prof.base_url, "https://openrouter.ai/api/v1");
        assert!(prof.has_api_key);
        assert_eq!(prof.api_key_hint, "sk-••••1234");
        assert!(prof.is_default);

        // Pastikan yang tersimpan di kolom SQLite bukan plaintext
        let raw_enc: String = conn
            .query_row(
                "SELECT api_key_enc FROM ai_profiles WHERE id = ?1",
                params![prof.id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(raw_enc.starts_with("v3:"));
        assert!(!raw_enc.contains("super-secret"));

        let rec = get_profile_record(&conn, &prof.id).unwrap().unwrap();
        assert_eq!(
            decrypt_profile_api_key(&rec, &temp_dir).unwrap(),
            "sk-or-v1-super-secret-1234"
        );

        // Persona kustom & larang overwrite persona bawaan
        assert!(upsert_custom_persona(
            &conn,
            &AiCustomPersonaInput {
                id: Some("kresna".to_string()),
                name: "Override".to_string(),
                description: "".to_string(),
                system_prompt: "test".to_string(),
                forked_from: None,
            }
        )
        .is_err());

        let cp = upsert_custom_persona(
            &conn,
            &AiCustomPersonaInput {
                id: None,
                name: "SMC Fokus".to_string(),
                description: "Custom SMC lens".to_string(),
                system_prompt: "Fokus pada likuiditas dan FVG.".to_string(),
                forked_from: Some("kresna".to_string()),
            },
        )
        .unwrap();

        // Thread & messages + ON DELETE CASCADE + ON DELETE SET NULL
        let thread = create_thread(
            &conn,
            "Evaluasi BTC",
            Some(&prof.id),
            Some(&cp.id),
            Some("BTCUSDT"),
            Some("1h"),
        )
        .unwrap();
        insert_message(
            &conn,
            &thread.id,
            "user",
            "Analisis struktur BTC",
            None,
            None,
            None,
            None,
            None,
        )
        .unwrap();
        insert_message(
            &conn,
            &thread.id,
            "assistant",
            "Struktur masih bullish.",
            Some("Cek BOS terakhir."),
            None,
            None,
            None,
            Some(r#"{"promptTokens":100,"completionTokens":50}"#),
        )
        .unwrap();
        assert_eq!(list_messages(&conn, &thread.id).unwrap().len(), 2);

        // Hapus profil -> profile_id thread jadi NULL, thread tetap utuh
        delete_profile(&conn, &prof.id).unwrap();
        let after_prof_del = get_thread(&conn, &thread.id).unwrap().unwrap();
        assert_eq!(after_prof_del.profile_id, None);

        // Hapus custom persona -> persona_id thread kembali ke 'kresna'
        delete_custom_persona(&conn, &cp.id).unwrap();
        let after_pers_del = get_thread(&conn, &thread.id).unwrap().unwrap();
        assert_eq!(after_pers_del.persona_id, "kresna");

        // Hapus thread -> seluruh pesan ikut terhapus (CASCADE)
        delete_thread(&conn, &thread.id).unwrap();
        let msg_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM ai_messages WHERE thread_id = ?1",
                params![thread.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(msg_count, 0);

        // Migrasi v7: custom slash commands + anti-overwrite built-in slug
        assert!(upsert_custom_command(
            &conn,
            &AiCustomCommandInput {
                id: None,
                slug: "visual-audit".to_string(),
                name: "/visual-audit".to_string(),
                description: "Override attempt".to_string(),
                template: "bad".to_string(),
                forked_from: None,
            }
        )
        .is_err());

        let cmd = upsert_custom_command(
            &conn,
            &AiCustomCommandInput {
                id: None,
                slug: "smc-scalp".to_string(),
                name: "smc-scalp".to_string(),
                description: "Scalp SMC".to_string(),
                template: "Cek FVG 15m. {{input}}".to_string(),
                forked_from: Some("analyze".to_string()),
            },
        )
        .unwrap();
        assert_eq!(cmd.name, "/smc-scalp");
        assert_eq!(list_custom_commands(&conn).unwrap().len(), 1);
        assert!(delete_custom_command(&conn, &cmd.id).unwrap());
        assert!(list_custom_commands(&conn).unwrap().is_empty());

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_search_threads_and_delete_last_assistant() {
        let conn = Connection::open_in_memory().unwrap();
        init_connection(&conn).unwrap();

        let t1 = create_thread(&conn, "Setup Swing BTC", None, None, Some("BTCUSDT"), Some("4h")).unwrap();
        let t2 = create_thread(&conn, "Analisa Emas", None, None, Some("XAUUSD"), Some("1h")).unwrap();

        insert_message(&conn, &t1.id, "user", "Cek liquidity sweep di 94200", None, None, None, None, None).unwrap();
        insert_message(&conn, &t1.id, "assistant", "Ada sweep kuat lalu MSS bullish.", None, None, None, None, None).unwrap();
        insert_message(&conn, &t2.id, "user", "Bagaimana kondisi makro dolar minggu ini?", None, None, None, None, None).unwrap();

        // Cari lewat isi pesan (case-insensitive)
        let hits = search_threads(&conn, "liquidity sweep", None).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].thread.id, t1.id);
        assert_eq!(hits[0].matched_in, "message");
        assert!(hits[0].match_snippet.to_lowercase().contains("liquidity sweep"));

        // Cari lewat simbol
        let sym_hits = search_threads(&conn, "xauusd", None).unwrap();
        assert_eq!(sym_hits.len(), 1);
        assert_eq!(sym_hits[0].thread.id, t2.id);

        // Escape wildcard SQL LIKE (`%` tidak boleh mencocokkan semua baris)
        assert!(search_threads(&conn, "100%", None).unwrap().is_empty());

        // delete_last_assistant_message hanya menghapus jika pesan terakhir adalah assistant
        assert!(delete_last_assistant_message(&conn, &t2.id).unwrap().is_none());
        let removed = delete_last_assistant_message(&conn, &t1.id).unwrap();
        assert!(removed.is_some());
        assert_eq!(removed.unwrap().role, "assistant");
        assert_eq!(list_messages(&conn, &t1.id).unwrap().len(), 1);
    }

    #[test]
    fn test_migration_v7_to_v8_adds_context_window_column() {
        let conn = Connection::open_in_memory().unwrap();
        // Bangun skema v7 manual tanpa kolom context_window
        create_tables(&conn).unwrap();
        create_commands_table(&conn).unwrap();
        conn.execute_batch("PRAGMA user_version = 7;").unwrap();

        // Jalankan migrasi otomatis -> harus naik ke CURRENT_SCHEMA_VERSION dan menambah context_window
        crate::db::migrations::migrate(&conn).unwrap();
        let ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(ver, crate::db::migrations::CURRENT_SCHEMA_VERSION);

        let cols = {
            let mut stmt = conn.prepare("PRAGMA table_info(ai_profiles)").unwrap();
            stmt.query_map([], |r| r.get::<_, String>(1))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap()
        };
        assert!(cols.iter().any(|c| c == "context_window"));
    }
}
