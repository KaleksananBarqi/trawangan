// Modul Tauri IPC Commands yang dipanggil oleh Frontend
use crate::db::{
    alerts::{list_price_alerts as db_list_price_alerts, replace_price_alerts as db_replace_price_alerts},
    cache_candles, clear_drawings, delete_pine_script, delete_provider,
    drawing_templates::{
        delete_drawing_template as db_delete_drawing_template,
        list_drawing_templates as db_list_drawing_templates,
        set_default_drawing_template as db_set_default_drawing_template,
        upsert_drawing_template as db_upsert_drawing_template, DrawingTemplateRecord,
    },
    drawings::clone_workspace_drawings as db_clone_workspace_drawings, get_cached_candles,
    get_drawings, get_pine_scripts, get_providers,
    preferences::{
        delete_app_preference as db_delete_app_preference,
        get_app_preference as db_get_app_preference,
        load_all_app_preferences as db_load_all_app_preferences,
        set_app_preference as db_set_app_preference,
        AppPreferenceEntry,
    },
    save_drawings, save_pine_script, save_provider, set_active_provider,
    trading_plans::{
        clear_trading_plans as db_clear_trading_plans, delete_trading_plan as db_delete_trading_plan,
        list_trading_plans as db_list_trading_plans, upsert_trading_plan as db_upsert_trading_plan,
    },
    watchlists::{
        load_watchlist_registry as db_load_watchlist_registry,
        save_watchlist_registry as db_save_watchlist_registry,
    },
    workspaces::{
        delete_workspace as db_delete_workspace, list_workspaces as db_list_workspaces,
        upsert_workspace as db_upsert_workspace,
    },
    Candle, DbState, PineScriptRecord, ProviderConfig,
};
use crate::dukascopy::{
    fetch_dukascopy_candles_with_cache, fetch_dukascopy_latest_tick as fetch_dukascopy_tick_inner,
    DukascopyTick,
};
use crate::market::MarketService;
use tauri::{Manager, State};

/// Mengecek apakah timeframe berdurasi sub-menit (< 1 menit, mis. 1s, 5s, 15s, 30s, 15S).
/// Candle sub-menit tidak ditulis ke cache SQLite permanen agar ukuran DB tidak membengkak.
fn is_sub_minute_timeframe(tf: &str) -> bool {
    let trimmed = tf.trim();
    if let Some(prefix) = trimmed.strip_suffix('s').or_else(|| trimmed.strip_suffix('S')) {
        if let Ok(secs) = prefix.parse::<u64>() {
            return secs > 0 && secs < 60;
        }
    }
    false
}

#[tauri::command]
pub async fn fetch_candles(
    app: tauri::AppHandle,
    db: State<'_, DbState>,
    market: State<'_, MarketService>,
    symbol: String,
    interval: String,
    limit: Option<u32>,
    provider_id: Option<String>,
) -> Result<Vec<Candle>, String> {
    let candle_limit = limit.unwrap_or(500);

    // Coba ambil provider jika ada
    let provider_opt = {
        let conn = db.conn.lock().map_err(|e| e.to_string())?;
        let providers = get_providers(&conn).unwrap_or_default();
        if let Some(id) = &provider_id {
            providers.into_iter().find(|p| &p.id == id)
        } else {
            providers.into_iter().find(|p| p.is_active)
        }
    };

    // Ambil candle dari network
    let fetched_candles = if let Some(p) = provider_opt {
        if p.id == "dukascopy" {
            return fetch_dukascopy_candles_with_cache(
                market.http_client(),
                Some(&db.conn),
                &symbol,
                &interval,
                candle_limit,
                None,
            )
            .await;
        } else if p.id.starts_with("binance") {
            market.fetch_binance_klines(&symbol, &interval, candle_limit).await
        } else {
            market.fetch_custom_klines(&p.rest_url, &symbol, &interval, candle_limit).await
        }
    } else {
        market.fetch_binance_klines(&symbol, &interval, candle_limit).await
    };

    let skip_cache = is_sub_minute_timeframe(&interval);

    match fetched_candles {
        Ok(candles) => {
            // Simpan ke SQLite cache di luar jalur kritis IPC agar respons langsung diterima frontend
            if !skip_cache && !candles.is_empty() {
                let app_handle = app.clone();
                let sym = symbol.clone();
                let tf = interval.clone();
                let candles_to_cache = candles.clone();
                tokio::task::spawn_blocking(move || {
                    if let Some(db_state) = app_handle.try_state::<DbState>() {
                        if let Ok(conn) = db_state.conn.lock() {
                            let _ = cache_candles(&conn, &sym, &tf, &candles_to_cache);
                        }
                    }
                });
            }
            Ok(candles)
        }
        Err(err) => {
            // Jika koneksi gagal, coba fallback ke cache SQLite lokal untuk timeframe >= 1m
            // di thread blocking agar tidak menahan worker async Tokio
            if !skip_cache {
                let app_handle = app.clone();
                let sym = symbol.clone();
                let tf = interval.clone();
                let cached_res = tokio::task::spawn_blocking(move || {
                    if let Some(db_state) = app_handle.try_state::<DbState>() {
                        if let Ok(conn) = db_state.conn.lock() {
                            if let Ok(cached) = get_cached_candles(&conn, &sym, &tf, candle_limit) {
                                return Some(cached);
                            }
                        }
                    }
                    None
                })
                .await;
                if let Ok(Some(cached)) = cached_res {
                    if !cached.is_empty() {
                        return Ok(cached);
                    }
                }
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub fn list_workspaces(db: State<'_, DbState>) -> Result<Vec<String>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_list_workspaces(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_workspace(
    db: State<'_, DbState>,
    workspace_json: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_upsert_workspace(&conn, &workspace_json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_workspace(
    db: State<'_, DbState>,
    id: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_delete_workspace(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clone_workspace_drawings(
    db: State<'_, DbState>,
    from_ws_id: String,
    to_ws_id: String,
) -> Result<usize, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_clone_workspace_drawings(&conn, &from_ws_id, &to_ws_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_price_alerts(db: State<'_, DbState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_list_price_alerts(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn replace_price_alerts(
    db: State<'_, DbState>,
    alerts_json: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_replace_price_alerts(&conn, &alerts_json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_trading_plans(db: State<'_, DbState>) -> Result<Vec<serde_json::Value>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_list_trading_plans(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_trading_plan(
    db: State<'_, DbState>,
    plan_record_json: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_upsert_trading_plan(&conn, &plan_record_json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_trading_plan(
    db: State<'_, DbState>,
    id: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_delete_trading_plan(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_trading_plans(db: State<'_, DbState>) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_clear_trading_plans(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_data_providers(
    db: State<'_, DbState>,
) -> Result<Vec<ProviderConfig>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    get_providers(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_or_update_provider(
    db: State<'_, DbState>,
    provider: ProviderConfig,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    save_provider(&conn, &provider).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_active_data_provider(
    db: State<'_, DbState>,
    id: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    set_active_provider(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_data_provider(
    db: State<'_, DbState>,
    id: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    delete_provider(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_saved_scripts(
    db: State<'_, DbState>,
) -> Result<Vec<PineScriptRecord>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    get_pine_scripts(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_script(
    db: State<'_, DbState>,
    script: PineScriptRecord,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    save_pine_script(&conn, &script).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_script(
    db: State<'_, DbState>,
    id: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    delete_pine_script(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_chart_drawings(
    db: State<'_, DbState>,
    symbol: String,
    timeframe: String,
    data_json: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    save_drawings(&conn, &symbol, &timeframe, &data_json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_chart_drawings(
    db: State<'_, DbState>,
    symbol: String,
    timeframe: String,
) -> Result<Option<String>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    get_drawings(&conn, &symbol, &timeframe).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_chart_drawings(
    db: State<'_, DbState>,
    symbol: String,
    timeframe: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    clear_drawings(&conn, &symbol, &timeframe).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_watchlist_registry(db: State<'_, DbState>) -> Result<Option<serde_json::Value>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_load_watchlist_registry(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_watchlist_registry(
    db: State<'_, DbState>,
    registry_json: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_save_watchlist_registry(&conn, &registry_json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_app_preference(
    db: State<'_, DbState>,
    key: String,
) -> Result<Option<String>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_get_app_preference(&conn, &key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_app_preference(
    db: State<'_, DbState>,
    key: String,
    value_json: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_set_app_preference(&conn, &key, &value_json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_app_preference(
    db: State<'_, DbState>,
    key: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_delete_app_preference(&conn, &key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_all_app_preferences(
    db: State<'_, DbState>,
) -> Result<Vec<AppPreferenceEntry>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_load_all_app_preferences(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_drawing_templates(
    db: State<'_, DbState>,
    tool_type: Option<String>,
) -> Result<Vec<DrawingTemplateRecord>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_list_drawing_templates(&conn, tool_type.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_drawing_template(
    db: State<'_, DbState>,
    template: DrawingTemplateRecord,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_upsert_drawing_template(&conn, &template).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_drawing_template(
    db: State<'_, DbState>,
    id: String,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_delete_drawing_template(&conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_default_drawing_template(
    db: State<'_, DbState>,
    tool_type: String,
    template_id: Option<String>,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    db_set_default_drawing_template(&conn, &tool_type, template_id.as_deref())
        .map_err(|e| e.to_string())
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct ProcessMemoryInfo {
    pub working_set_bytes: usize,
    pub private_bytes: usize,
}

#[tauri::command]
pub async fn get_process_memory() -> Result<ProcessMemoryInfo, String> {
    #[cfg(target_os = "windows")]
    {
        use std::mem::size_of;
        use std::os::raw::c_void;

        #[repr(C)]
        struct ProcessMemoryCounters {
            cb: u32,
            page_fault_count: u32,
            peak_working_set_size: usize,
            working_set_size: usize,
            quota_peak_paged_pool_usage: usize,
            quota_paged_pool_usage: usize,
            quota_peak_non_paged_pool_usage: usize,
            quota_non_paged_pool_usage: usize,
            pagefile_usage: usize,
            peak_pagefile_usage: usize,
        }

        #[link(name = "psapi")]
        extern "system" {
            fn GetCurrentProcess() -> *mut c_void;
            fn GetProcessMemoryInfo(
                process: *mut c_void,
                counters: *mut ProcessMemoryCounters,
                cb: u32,
            ) -> i32;
        }

        unsafe {
            let mut pmc: ProcessMemoryCounters = std::mem::zeroed();
            pmc.cb = size_of::<ProcessMemoryCounters>() as u32;
            let handle = GetCurrentProcess();
            if GetProcessMemoryInfo(handle, &mut pmc, pmc.cb) != 0 {
                Ok(ProcessMemoryInfo {
                    working_set_bytes: pmc.working_set_size,
                    private_bytes: pmc.pagefile_usage,
                })
            } else {
                Err("Gagal membaca memori proses via GetProcessMemoryInfo".to_string())
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        let root_pid = std::process::id();
        tokio::task::spawn_blocking(move || read_linux_process_tree_memory(root_pid))
            .await
            .map_err(|e| format!("Gagal membaca memori proses: {e}"))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(ProcessMemoryInfo {
            working_set_bytes: 0,
            private_bytes: 0,
        })
    }
}

#[cfg(target_os = "linux")]
fn parse_proc_kb_field(line: &str, prefix: &str) -> Option<usize> {
    line.strip_prefix(prefix)?
        .split_whitespace()
        .next()?
        .parse::<usize>()
        .ok()
        .map(|kb| kb.saturating_mul(1024))
}

#[cfg(target_os = "linux")]
fn parse_proc_status_memory_bytes(status_text: &str) -> (usize, usize) {
    let mut rss_bytes: usize = 0;
    let mut private_bytes: usize = 0;

    for line in status_text.lines() {
        if let Some(bytes) = parse_proc_kb_field(line, "VmRSS:") {
            rss_bytes = bytes;
        } else if let Some(bytes) = parse_proc_kb_field(line, "RssAnon:") {
            private_bytes = bytes;
        }
    }

    (rss_bytes, private_bytes)
}

#[cfg(target_os = "linux")]
fn read_linux_process_tree_memory(root_pid: u32) -> ProcessMemoryInfo {
    use std::collections::HashSet;
    use std::fs;

    let mut visited = HashSet::new();
    let mut stack = vec![root_pid];
    let mut total_rss: usize = 0;
    let mut total_private: usize = 0;

    while let Some(pid) = stack.pop() {
        if !visited.insert(pid) {
            continue;
        }

        if let Ok(status_text) = fs::read_to_string(format!("/proc/{}/status", pid)) {
            let (rss, priv_mem) = parse_proc_status_memory_bytes(&status_text);
            total_rss = total_rss.saturating_add(rss);
            total_private = total_private.saturating_add(priv_mem);
        }

        if let Ok(tasks) = fs::read_dir(format!("/proc/{}/task", pid)) {
            for entry in tasks.flatten() {
                let children_path = entry.path().join("children");
                if let Ok(children_text) = fs::read_to_string(children_path) {
                    for token in children_text.split_whitespace() {
                        if let Ok(child_pid) = token.parse::<u32>() {
                            if !visited.contains(&child_pid) {
                                stack.push(child_pid);
                            }
                        }
                    }
                }
            }
        }
    }

    ProcessMemoryInfo {
        working_set_bytes: total_rss,
        private_bytes: total_private,
    }
}

#[tauri::command]
pub async fn http_get(
    market: State<'_, MarketService>,
    url: String,
    headers: Option<std::collections::HashMap<String, String>>,
    timeout_secs: Option<u64>,
) -> Result<String, String> {
    market.get_with_headers(&url, headers, timeout_secs).await
}

#[tauri::command]
pub async fn http_post(
    market: State<'_, MarketService>,
    url: String,
    body: String,
    headers: Option<std::collections::HashMap<String, String>>,
    timeout_secs: Option<u64>,
) -> Result<String, String> {
    market.post(&url, &body, headers, timeout_secs).await
}

#[tauri::command]
pub async fn http_put(
    market: State<'_, MarketService>,
    url: String,
    body: String,
    headers: Option<std::collections::HashMap<String, String>>,
    timeout_secs: Option<u64>,
) -> Result<String, String> {
    market.put(&url, &body, headers, timeout_secs).await
}

#[tauri::command]
pub async fn fetch_dukascopy_candles(
    db: State<'_, DbState>,
    market: State<'_, MarketService>,
    symbol: String,
    timeframe: String,
    limit: Option<u32>,
    end_ts_ms: Option<i64>,
) -> Result<Vec<Candle>, String> {
    fetch_dukascopy_candles_with_cache(
        market.http_client(),
        Some(&db.conn),
        &symbol,
        &timeframe,
        limit.unwrap_or(500),
        end_ts_ms,
    )
    .await
}

#[tauri::command]
pub async fn fetch_dukascopy_latest_tick(
    market: State<'_, MarketService>,
    symbol: String,
) -> Result<Option<DukascopyTick>, String> {
    fetch_dukascopy_tick_inner(market.http_client(), &symbol).await
}

// =========================================================================
// Snapshot & Screenshot Storage Management Commands
// =========================================================================

#[tauri::command]
pub fn get_default_snapshot_directory() -> Result<String, String> {
    let dir = dirs::download_dir()
        .or_else(|| dirs::picture_dir())
        .or_else(|| dirs::home_dir().map(|h| h.join("Downloads")))
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_default());
    Ok(dir.to_string_lossy().to_string())
}

/// Sanitasi nama berkas snapshot untuk mencegah path traversal dan eksploitasi sistem berkas.
/// Mengambil hanya komponen file_name murni, mengganti titik dua (:) dan pembatas path dengan strip (-),
/// sehingga Windows drive prefix (misal C:) dan NTFS Alternate Data Streams (ADS) terblokir sepenuhnya.
pub fn sanitize_snapshot_filename(filename: &str) -> String {
    let normalized = filename.replace('\\', "/");
    let base = std::path::Path::new(&normalized)
        .file_name()
        .and_then(|f| f.to_str())
        .map(|s| s.trim())
        .filter(|&s| !s.is_empty() && s != "." && s != "..")
        .unwrap_or("trawangan-snapshot.png");

    // Ganti titik dua (:) dengan strip (-) untuk memblokir Windows drive letter (misal C:)
    // dan NTFS Alternate Data Streams (ADS).
    let sanitized = base.replace(':', "-");

    // Pastikan berkas tidak kosong atau hanya terdiri dari karakter separator/titik setelah sanitasi
    if sanitized.chars().all(|c| c == '.' || c == '-' || c == ' ') {
        "trawangan-snapshot.png".to_string()
    } else {
        sanitized
    }
}

/// Helper terpadu untuk resolusi direktori snapshot, ekspansi tilde (~),
/// fallback ke direktori bawaan, dan pembuatan direktori otomatis jika belum ada.
pub fn resolve_snapshot_dir(directory: Option<String>) -> Result<std::path::PathBuf, String> {
    use std::path::PathBuf;

    let target_dir: PathBuf = match directory {
        Some(d) if !d.trim().is_empty() && d.trim() != "default" => {
            let trimmed = d.trim();
            if trimmed.starts_with('~') {
                if let Some(home) = dirs::home_dir() {
                    home.join(
                        trimmed
                            .trim_start_matches('~')
                            .trim_start_matches('/')
                            .trim_start_matches('\\'),
                    )
                } else {
                    PathBuf::from(trimmed)
                }
            } else {
                PathBuf::from(trimmed)
            }
        }
        _ => dirs::download_dir()
            .or_else(|| dirs::picture_dir())
            .or_else(|| dirs::home_dir().map(|h| h.join("Downloads")))
            .unwrap_or_else(|| std::env::current_dir().unwrap_or_default()),
    };

    // Pastikan direktori tujuan tersedia
    if !target_dir.exists() {
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Gagal membuat direktori {}: {}", target_dir.display(), e))?;
    }

    Ok(target_dir)
}

#[tauri::command]
pub async fn pick_snapshot_directory() -> Result<Option<String>, String> {
    let folder = rfd::AsyncFileDialog::new()
        .set_title("Pilih Folder Penyimpanan Snapshot")
        .pick_folder()
        .await;

    Ok(folder.map(|handle| handle.path().to_string_lossy().to_string()))
}

#[tauri::command]
pub fn save_snapshot_file(
    directory: Option<String>,
    filename: String,
    bytes: Option<Vec<u8>>,
    base64_data: Option<String>,
) -> Result<String, String> {
    use base64::prelude::*;

    // 1. Tentukan direktori target menggunakan helper terpadu
    let target_dir = resolve_snapshot_dir(directory)?;

    // 2. Ambil data biner gambar: utamakan payload biner mentah (bytes),
    // atau gunakan fallback dekode base64 jika bytes tidak ada.
    let data_bytes = if let Some(raw_bytes) = bytes.filter(|b| !b.is_empty()) {
        raw_bytes
    } else if let Some(raw_base64) = base64_data.filter(|s| !s.trim().is_empty()) {
        let clean_base64 = if let Some(idx) = raw_base64.find(";base64,") {
            &raw_base64[idx + 8..]
        } else if let Some(idx) = raw_base64.find(',') {
            &raw_base64[idx + 1..]
        } else {
            &raw_base64
        };

        BASE64_STANDARD
            .decode(clean_base64.trim())
            .map_err(|e| format!("Gagal mendekode data base64 gambar: {}", e))?
    } else {
        return Err("Data snapshot tidak boleh kosong (harus menyertakan bytes atau base64_data)".to_string());
    };

    // 3. Sanitasi nama berkas untuk mencegah celah keamanan path traversal:
    // Hanya komponen nama berkas murni yang digabungkan dengan target_dir.
    let safe_filename = sanitize_snapshot_filename(&filename);
    let target_file = target_dir.join(safe_filename);

    // 4. Tulis berkas ke filesystem
    std::fs::write(&target_file, &data_bytes)
        .map_err(|e| format!("Gagal menulis berkas {}: {}", target_file.display(), e))?;

    Ok(target_file.to_string_lossy().to_string())
}

/// Membuka direktori di file manager bawaan sistem operasi.
pub(crate) fn open_directory_in_os(target_dir: &std::path::Path) -> Result<(), String> {
    let dir_str = target_dir.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir_str)
            .spawn()
            .map_err(|e| format!("Gagal membuka explorer: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir_str)
            .spawn()
            .map_err(|e| format!("Gagal membuka finder: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir_str)
            .spawn()
            .map_err(|e| format!("Gagal membuka file manager: {}", e))?;
    }

    Ok(())
}

#[tauri::command]
pub fn open_snapshot_folder(directory: Option<String>) -> Result<(), String> {
    let target_dir = resolve_snapshot_dir(directory)?;
    open_directory_in_os(&target_dir)
}

/// Membaca candle sintetis/historis dari SQLite tanpa memicu permintaan jaringan.
#[tauri::command]
pub fn load_cached_candles(
    db: State<'_, DbState>,
    symbol: String,
    timeframe: String,
    limit: Option<u32>,
) -> Result<Vec<Candle>, String> {
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    get_cached_candles(&conn, &symbol, &timeframe, limit.unwrap_or(500)).map_err(|e| e.to_string())
}

/// Menyimpan batch candle sintetis hasil agregasi frontend ke SQLite cache lokal.
/// Melewati penyimpanan permanen untuk timeframe sub-menit (< 1m).
#[tauri::command]
pub fn store_cached_candles(
    db: State<'_, DbState>,
    symbol: String,
    timeframe: String,
    candles: Vec<Candle>,
) -> Result<(), String> {
    if candles.is_empty() || is_sub_minute_timeframe(&timeframe) {
        return Ok(());
    }
    let conn = db.conn.lock().map_err(|e| e.to_string())?;
    cache_candles(&conn, &symbol, &timeframe, &candles).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_snapshot_filename_normal() {
        let name = sanitize_snapshot_filename("trawangan-BTCUSDT-15m.png");
        assert_eq!(name, "trawangan-BTCUSDT-15m.png");
    }

    #[test]
    fn test_sanitize_snapshot_filename_colon_and_drive_prefix() {
        assert_eq!(sanitize_snapshot_filename("test:name.png"), "test-name.png");
        assert_eq!(sanitize_snapshot_filename("C:test.png"), "C-test.png");
        assert_eq!(sanitize_snapshot_filename("snapshot.png:stream"), "snapshot.png-stream");
        assert_eq!(
            sanitize_snapshot_filename("C:\\Users\\admin\\snapshot:stream.png"),
            "snapshot-stream.png"
        );
        assert_eq!(sanitize_snapshot_filename(":::"), "trawangan-snapshot.png");
    }

    #[test]
    fn test_sanitize_snapshot_filename_path_traversal() {
        // Relatif path traversal Unix
        assert_eq!(
            sanitize_snapshot_filename("../../../../etc/shadow"),
            "shadow"
        );
        // Relatif path traversal Windows
        assert_eq!(
            sanitize_snapshot_filename("..\\..\\Windows\\System32\\calc.exe"),
            "calc.exe"
        );
        // Absolute path Unix
        assert_eq!(
            sanitize_snapshot_filename("/var/log/secret.png"),
            "secret.png"
        );
        // Kombinasi traversal dots dan slash
        assert_eq!(
            sanitize_snapshot_filename("../../../snapshot.png"),
            "snapshot.png"
        );
    }

    #[test]
    fn test_sanitize_snapshot_filename_empty_and_special() {
        // String kosong
        assert_eq!(sanitize_snapshot_filename(""), "trawangan-snapshot.png");
        // Hanya whitespace
        assert_eq!(sanitize_snapshot_filename("   "), "trawangan-snapshot.png");
        // Hanya titik traversal
        assert_eq!(sanitize_snapshot_filename(".."), "trawangan-snapshot.png");
        assert_eq!(sanitize_snapshot_filename("."), "trawangan-snapshot.png");
        assert_eq!(sanitize_snapshot_filename("../../"), "trawangan-snapshot.png");
    }

    #[test]
    fn test_resolve_snapshot_dir_tilde_and_default() {
        // Fallback default
        let default_dir = resolve_snapshot_dir(None).expect("Harus berhasil menyelesaikan default");
        assert!(default_dir.exists());

        // Resolusi tilde (~)
        if let Some(home) = dirs::home_dir() {
            let resolved_tilde = resolve_snapshot_dir(Some("~/Pictures".to_string()))
                .expect("Harus berhasil expand tilde");
            assert_eq!(resolved_tilde, home.join("Pictures"));
        }
    }

    #[test]
    fn test_save_snapshot_file_sanitization_defense() {
        // Buat folder temporary untuk pengujian simpan
        let temp_dir = std::env::temp_dir().join("trawangan_test_snapshots");
        let temp_dir_str = temp_dir.to_string_lossy().to_string();

        let mock_png_base64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

        // Coba injeksi path traversal "../evil.png"
        let saved_path_str = save_snapshot_file(
            Some(temp_dir_str.clone()),
            "../../evil.png".to_string(),
            None,
            Some(mock_png_base64.to_string()),
        )
        .expect("Penyimpanan harus sukses");

        let saved_path = std::path::PathBuf::from(&saved_path_str);
        // Pastikan berkas tersimpan di dalam temp_dir, BUKAN di parent direktori di luar
        assert_eq!(saved_path.parent().unwrap(), temp_dir.as_path());
        assert_eq!(saved_path.file_name().unwrap(), "evil.png");
        assert!(saved_path.exists());

        // Bersihkan berkas uji
        let _ = std::fs::remove_file(saved_path);
        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[test]
    fn test_save_snapshot_file_binary_bytes() {
        let temp_dir = std::env::temp_dir().join("trawangan_test_snapshots_binary");
        let temp_dir_str = temp_dir.to_string_lossy().to_string();

        let raw_bytes = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]; // PNG magic header

        let saved_path_str = save_snapshot_file(
            Some(temp_dir_str.clone()),
            "test:binary.png".to_string(),
            Some(raw_bytes.clone()),
            None,
        )
        .expect("Penyimpanan bytes biner harus sukses");

        let saved_path = std::path::PathBuf::from(&saved_path_str);
        assert_eq!(saved_path.parent().unwrap(), temp_dir.as_path());
        assert_eq!(saved_path.file_name().unwrap(), "test-binary.png");
        assert!(saved_path.exists());

        let written_bytes = std::fs::read(&saved_path).unwrap();
        assert_eq!(written_bytes, raw_bytes);

        let _ = std::fs::remove_file(saved_path);
        let _ = std::fs::remove_dir_all(temp_dir);
    }

    #[test]
    fn test_is_sub_minute_timeframe_detection() {
        assert!(is_sub_minute_timeframe("1s"));
        assert!(is_sub_minute_timeframe("5s"));
        assert!(is_sub_minute_timeframe("15s"));
        assert!(is_sub_minute_timeframe("30S"));
        assert!(!is_sub_minute_timeframe("1m"));
        assert!(!is_sub_minute_timeframe("15m"));
        assert!(!is_sub_minute_timeframe("1h"));
        assert!(!is_sub_minute_timeframe("1M"));
        assert!(!is_sub_minute_timeframe("0s"));
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn test_parse_proc_status_and_linux_process_memory() {
        let sample = "Name:\ttrawangan\nVmSize:\t512000 kB\nVmRSS:\t123456 kB\nRssAnon:\t98765 kB\n";
        let (rss, priv_mem) = parse_proc_status_memory_bytes(sample);
        assert_eq!(rss, 123456 * 1024);
        assert_eq!(priv_mem, 98765 * 1024);

        let info = get_process_memory()
            .await
            .expect("get_process_memory Linux harus sukses");
        assert!(info.working_set_bytes > 0, "VmRSS proses Linux harus lebih besar dari 0");
    }
}




