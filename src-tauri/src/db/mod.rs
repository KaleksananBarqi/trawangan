// Modul Database SQLite Lokal untuk Caching Candle & Persistensi trawangan
pub mod ai_chat;
pub mod alerts;
pub mod candles;
pub mod drawing_templates;
pub mod drawings;
pub mod migrations;
pub mod preferences;
pub mod providers;
pub mod scripts;
pub mod trading_plans;
pub mod watchlists;
pub mod workspaces;

use rusqlite::{Connection, Result};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

pub use candles::{cache_candles, get_cached_candles, Candle};
pub use drawings::{clear_drawings, get_drawings, save_drawings};
pub use providers::{delete_provider, get_providers, save_provider, set_active_provider, ProviderConfig};
pub use scripts::{delete_pine_script, get_pine_scripts, save_pine_script, PineScriptRecord};

pub struct DbState {
    pub conn: Mutex<Connection>,
    pub app_data_dir: PathBuf,
}

/// Batas page cache SQLite koneksi utama (4 MiB) agar RAM idle tetap ringan.
pub const PRIMARY_CACHE_SIZE_KIB: i64 = -4000;
/// Batas page cache SQLite koneksi read-only sementara seperti MCP (1 MiB).
pub const READONLY_CACHE_SIZE_KIB: i64 = -1000;
/// Batas tunggu kunci SQLite sebelum mengembalikan SQLITE_BUSY (milidetik).
pub const SQLITE_BUSY_TIMEOUT_MS: i64 = 5000;

/// Menjalankan operasi closure di dalam satu transaksi SQLite dengan rollback otomatis saat gagal
pub(crate) fn with_transaction<T, F>(conn: &Connection, begin_sql: &str, f: F) -> Result<T>
where
    F: FnOnce() -> Result<T>,
{
    conn.execute_batch(begin_sql)?;
    match f() {
        Ok(val) => {
            conn.execute_batch("COMMIT;")?;
            Ok(val)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(err)
        }
    }
}

/// Mengonfigurasi PRAGMA koneksi, menjalankan migrasi berversi, dan menyisipkan preset bawaan
pub fn init_connection(conn: &Connection) -> Result<()> {
    conn.execute_batch(&format!(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = {PRIMARY_CACHE_SIZE_KIB};
         PRAGMA busy_timeout = {SQLITE_BUSY_TIMEOUT_MS};"
    ))?;
    migrations::migrate(conn)?;
    providers::seed_defaults(conn)?;
    Ok(())
}

/// Mengonfigurasi PRAGMA untuk koneksi read-only agar cache dan waktu tunggu terkendali.
pub fn configure_readonly_connection(conn: &Connection) -> Result<()> {
    conn.execute_batch(&format!(
        "PRAGMA cache_size = {READONLY_CACHE_SIZE_KIB};
         PRAGMA busy_timeout = {SQLITE_BUSY_TIMEOUT_MS};
         PRAGMA temp_store = MEMORY;"
    ))
}

/// Meminta alokator SQLite mengembalikan halaman memori bebas ke sistem operasi.
pub fn reclaim_sqlite_memory(conn: &Connection) -> Result<()> {
    conn.execute_batch("PRAGMA shrink_memory;")
}

/// Menentukan direktori `app_data_dir` utama untuk SQLite dan brankas kriptografi lokal.
pub fn resolve_app_data_dir(app_handle: &tauri::AppHandle) -> PathBuf {
    match app_handle.path().app_data_dir() {
        Ok(dir) => dir,
        Err(_) => PathBuf::from("."),
    }
}

/// Inisialisasi basis data SQLite desktop pada app_data_dir
pub fn init_db(app_handle: &tauri::AppHandle) -> Result<Connection, Box<dyn std::error::Error>> {
    let mut db_path = resolve_app_data_dir(app_handle);

    if !db_path.exists() {
        let _ = fs::create_dir_all(&db_path);
    }

    db_path.push("trawangan.db");

    let conn = Connection::open(&db_path)?;
    init_connection(&conn)?;

    Ok(conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;

    fn setup_v1_test_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        init_connection(&conn).unwrap();
        conn
    }

    fn setup_v0_legacy_db(conn: &Connection) {
        conn.execute_batch(
            "CREATE TABLE candles (
                symbol TEXT NOT NULL,
                timeframe TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                open REAL NOT NULL,
                high REAL NOT NULL,
                low REAL NOT NULL,
                close REAL NOT NULL,
                volume REAL NOT NULL,
                PRIMARY KEY (symbol, timeframe, timestamp)
            );
            CREATE TABLE workspaces (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                layout_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE providers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                rest_url TEXT NOT NULL,
                ws_url TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE scripts (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                code TEXT NOT NULL,
                is_overlay INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE drawings (
                symbol TEXT NOT NULL,
                timeframe TEXT NOT NULL,
                data_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (symbol, timeframe)
            );
            CREATE TABLE watchlist (
                symbol TEXT PRIMARY KEY,
                sort_order INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            );",
        )
        .unwrap();
    }

    #[test]
    fn test_pragmas_wal_and_foreign_keys_enabled_on_file_db() {
        let temp_path = std::env::temp_dir().join(format!(
            "trawangan_pragma_test_{}.db",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let conn = Connection::open(&temp_path).unwrap();
        init_connection(&conn).unwrap();

        let fk: i64 = conn.query_row("PRAGMA foreign_keys", [], |r| r.get(0)).unwrap();
        let journal: String = conn.query_row("PRAGMA journal_mode", [], |r| r.get(0)).unwrap();
        let sync: i64 = conn.query_row("PRAGMA synchronous", [], |r| r.get(0)).unwrap();
        let temp_store: i64 = conn.query_row("PRAGMA temp_store", [], |r| r.get(0)).unwrap();
        let cache_size: i64 = conn.query_row("PRAGMA cache_size", [], |r| r.get(0)).unwrap();
        let busy_timeout: i64 = conn.query_row("PRAGMA busy_timeout", [], |r| r.get(0)).unwrap();
        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();

        assert_eq!(fk, 1);
        assert_eq!(journal.to_lowercase(), "wal");
        assert_eq!(sync, 1); // NORMAL
        assert_eq!(temp_store, 2); // MEMORY
        assert_eq!(cache_size, -4000); // 4 MiB
        assert_eq!(busy_timeout, 5000);
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);

        drop(conn);
        let _ = fs::remove_file(&temp_path);
        let _ = fs::remove_file(format!("{}-wal", temp_path.display()));
        let _ = fs::remove_file(format!("{}-shm", temp_path.display()));
    }

    #[test]
    fn test_readonly_connection_pragmas_and_shrink_memory() {
        let temp_path = std::env::temp_dir().join(format!(
            "trawangan_readonly_pragma_test_{}.db",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let conn = Connection::open(&temp_path).unwrap();
        init_connection(&conn).unwrap();

        let ro_flags = rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY
            | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let ro_conn = Connection::open_with_flags(&temp_path, ro_flags).unwrap();
        configure_readonly_connection(&ro_conn).unwrap();

        let ro_cache_size: i64 = ro_conn.query_row("PRAGMA cache_size", [], |r| r.get(0)).unwrap();
        let ro_busy_timeout: i64 = ro_conn.query_row("PRAGMA busy_timeout", [], |r| r.get(0)).unwrap();
        let ro_temp_store: i64 = ro_conn.query_row("PRAGMA temp_store", [], |r| r.get(0)).unwrap();

        assert_eq!(ro_cache_size, -1000); // 1 MiB
        assert_eq!(ro_busy_timeout, 5000);
        assert_eq!(ro_temp_store, 2); // MEMORY

        // Pastikan shrink_memory berjalan aman tanpa error
        reclaim_sqlite_memory(&conn).unwrap();

        drop(ro_conn);
        drop(conn);
        let _ = fs::remove_file(&temp_path);
        let _ = fs::remove_file(format!("{}-wal", temp_path.display()));
        let _ = fs::remove_file(format!("{}-shm", temp_path.display()));
    }

    #[test]
    fn test_migration_v0_to_v1_migrates_all_slots_drawings_and_drops_legacy_watchlist() {
        let conn = Connection::open_in_memory().unwrap();
        setup_v0_legacy_db(&conn);

        // 1. Isi 6 slot hijack di workspaces v0
        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                "user_workspaces_list",
                "User Saved Workspaces",
                r#"[{"id":"ws-1","name":"Scalp","schemaVersion":2,"symbol":"BTCUSDT","timeframe":"15m","layout":"2","providerId":"binance","timestamp":1000}]"#,
                1000
            ],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                "user_price_alerts",
                "User Price Alerts",
                r#"[{"id":"al-1","symbol":"binance:BTCUSDT","targetPrice":95000,"condition":"above","frequency":"once","label":"TP","active":true,"triggered":false,"createdAt":1001,"planId":"plan-1","planRole":"entry"}]"#,
                1001
            ],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                "user_trade_plan_vault",
                "User Trade Plan Vault",
                r#"[{"id":"tp-1","symbol":"BTCUSDT","providerId":"binance","timeframe":"1h","createdAt":100,"updatedAt":200,"rawText":"LONG BTC","plan":{"bias":"long"}}]"#,
                1002
            ],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                "user_multi_watchlists",
                "User Multi Watchlists",
                r##"{"activeWatchlistId":"wl-2","watchlists":[{"id":"default","name":"Daftar Utama","items":["binance:BTCUSDT"],"isPreset":false},{"id":"wl-2","name":"Scalp","items":["#section:Perps","bitunix:ETHUSDT.P"],"isPreset":false}]}"##,
                1003
            ],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                "trawangan_chart_default_config",
                "User Chart Default Config",
                r#"{"theme":"signature"}"#,
                1004
            ],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![
                "trawangan_app_settings",
                "User App Settings",
                r#"{"autoSaveWorkspace":true}"#,
                1005
            ],
        )
        .unwrap();

        // 2. Isi drawings v0 dengan 0, 1, dan 2+ titik dua
        conn.execute(
            "INSERT INTO drawings (symbol, timeframe, data_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params!["BTCUSDT", "15m", r#"{"drawings":[1]}"#, 100],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO drawings (symbol, timeframe, data_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params!["indodax:BTCIDR", "GLOBAL", r#"{"drawings":[2]}"#, 200],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO drawings (symbol, timeframe, data_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params!["ws-1:bitunix:SOL:USDT", "GLOBAL", r#"{"drawings":[3]}"#, 300],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO drawings (symbol, timeframe, data_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params!["default_workspace:binance:ETHUSDT", "GLOBAL", r#"{"drawings":[4]}"#, 400],
        )
        .unwrap();

        // 3. Isi tabel watchlist legacy
        conn.execute(
            "INSERT INTO watchlist (symbol, sort_order, created_at) VALUES ('BTCUSDT', 0, 100)",
            [],
        )
        .unwrap();

        // Jalankan migrasi
        init_connection(&conn).unwrap();

        // Verifikasi user_version sesuai CURRENT_SCHEMA_VERSION
        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);

        // Verifikasi slot hijack hilang dari tabel workspaces & hanya workspace nyata yang tersisa
        let ws_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM workspaces", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ws_count, 1);
        let (ws_id, ws_name, ws_sym): (String, String, String) = conn
            .query_row(
                "SELECT id, name, symbol FROM workspaces WHERE id = 'ws-1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(ws_id, "ws-1");
        assert_eq!(ws_name, "Scalp");
        assert_eq!(ws_sym, "BTCUSDT");

        // Verifikasi drawings terpecah ke kolom terstruktur
        let d0: String = conn
            .query_row(
                "SELECT data_json FROM drawings WHERE workspace_id = '' AND provider_id = 'binance' AND symbol = 'BTCUSDT' AND timeframe = '15m'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(d0, r#"{"drawings":[1]}"#);

        let d1: String = conn
            .query_row(
                "SELECT data_json FROM drawings WHERE workspace_id = '' AND provider_id = 'indodax' AND symbol = 'BTCIDR' AND timeframe = 'GLOBAL'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(d1, r#"{"drawings":[2]}"#);

        let d2: String = conn
            .query_row(
                "SELECT data_json FROM drawings WHERE workspace_id = 'ws-1' AND provider_id = 'bitunix' AND symbol = 'SOL:USDT' AND timeframe = 'GLOBAL'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(d2, r#"{"drawings":[3]}"#);

        let d3: String = conn
            .query_row(
                "SELECT data_json FROM drawings WHERE workspace_id = 'default_workspace' AND provider_id = 'binance' AND symbol = 'ETHUSDT' AND timeframe = 'GLOBAL'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(d3, r#"{"drawings":[4]}"#);

        // Verifikasi price_alerts, trading_plans, watchlists, app_preferences
        let alert_plan: String = conn
            .query_row("SELECT plan_id FROM price_alerts WHERE id = 'al-1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(alert_plan, "plan-1");

        let tp_sym: String = conn
            .query_row("SELECT symbol FROM trading_plans WHERE id = 'tp-1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tp_sym, "BTCUSDT");

        let active_wl: String = conn
            .query_row("SELECT id FROM watchlists WHERE is_active = 1", [], |r| r.get(0))
            .unwrap();
        assert_eq!(active_wl, "wl-2");

        // Verifikasi tabel watchlist lama sudah dihapus
        let legacy_wl_exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'watchlist'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(legacy_wl_exists, 0);

        // Verifikasi app_preferences terisi
        assert_eq!(
            preferences::get_app_preference(&conn, "chart_default_config").unwrap(),
            Some(r#"{"theme":"signature"}"#.to_string())
        );
        assert_eq!(
            preferences::get_app_preference(&conn, "app_settings").unwrap(),
            Some(r#"{"autoSaveWorkspace":true}"#.to_string())
        );

        // Verifikasi idempotensi: ubah data pasca migrasi, lalu panggil init_connection lagi -> data tidak ter-reset
        preferences::delete_app_preference(&conn, "chart_default_config").unwrap();
        init_connection(&conn).unwrap();
        assert_eq!(
            preferences::get_app_preference(&conn, "chart_default_config").unwrap(),
            None
        );
    }

    #[test]
    fn test_migration_fallback_from_legacy_watchlist_table_when_multi_watchlist_absent() {
        let conn = Connection::open_in_memory().unwrap();
        setup_v0_legacy_db(&conn);

        conn.execute(
            "INSERT INTO watchlist (symbol, sort_order, created_at) VALUES ('SOLUSDT', 0, 50)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO watchlist (symbol, sort_order, created_at) VALUES ('ETHUSDT', 1, 51)",
            [],
        )
        .unwrap();

        init_connection(&conn).unwrap();

        let registry = watchlists::load_watchlist_registry(&conn).unwrap().unwrap();
        assert_eq!(registry["activeWatchlistId"], "default");
        assert_eq!(
            registry["watchlists"][0]["items"],
            serde_json::json!(["SOLUSDT", "ETHUSDT"])
        );
    }

    #[test]
    fn test_migration_tolerates_corrupted_json_and_empty_chart_sentinel() {
        let conn = Connection::open_in_memory().unwrap();
        setup_v0_legacy_db(&conn);

        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params!["user_workspaces_list", "Broken", "{not-valid-json", 100],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params!["trawangan_chart_default_config", "Empty", "", 100],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO workspaces (id, name, layout_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params!["trawangan_app_settings", "BrokenSettings", "{corrupt-json", 100],
        )
        .unwrap();

        init_connection(&conn).unwrap();

        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);
        assert_eq!(
            preferences::get_app_preference(&conn, "chart_default_config").unwrap(),
            None
        );
        assert_eq!(
            preferences::get_app_preference(&conn, "app_settings").unwrap(),
            None
        );
    }

    #[test]
    fn test_watchlists_on_delete_cascade() {
        let conn = setup_v1_test_db();
        let registry = serde_json::json!({
            "activeWatchlistId": "wl-1",
            "watchlists": [
                { "id": "wl-1", "name": "List 1", "items": ["binance:BTCUSDT", "#section:Alt"], "isPreset": false }
            ]
        });
        watchlists::save_registry_from_value(&conn, &registry).unwrap();

        let items_before: i64 = conn
            .query_row("SELECT COUNT(*) FROM watchlist_items WHERE watchlist_id = 'wl-1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(items_before, 2);

        conn.execute("DELETE FROM watchlists WHERE id = 'wl-1'", []).unwrap();

        let items_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM watchlist_items WHERE watchlist_id = 'wl-1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(items_after, 0);
    }

    #[test]
    fn test_candle_caching_and_retrieval() {
        let conn = setup_v1_test_db();
        let sample_candles = vec![
            Candle { time: 1000, open: 100.0, high: 110.0, low: 95.0, close: 105.0, volume: 50.0 },
            Candle { time: 2000, open: 105.0, high: 115.0, low: 100.0, close: 112.0, volume: 60.0 },
            Candle { time: 3000, open: 112.0, high: 120.0, low: 110.0, close: 118.0, volume: 75.0 },
        ];

        cache_candles(&conn, "BTCUSDT", "1m", &sample_candles).unwrap();
        let cached = get_cached_candles(&conn, "BTCUSDT", "1m", 10).unwrap();

        assert_eq!(cached.len(), 3);
        assert_eq!(cached[0].time, 1000);
        assert_eq!(cached[2].close, 118.0);
    }

    #[test]
    fn test_workspace_and_provider_persistence() {
        let conn = setup_v1_test_db();
        let ws_json = r#"{"id":"default","name":"Main 4-Grid","schemaVersion":2,"symbol":"BTCUSDT","timeframe":"15m","layout":"4","timestamp":1000}"#;
        workspaces::upsert_workspace(&conn, ws_json).unwrap();
        let list = workspaces::list_workspaces(&conn).unwrap();
        assert!(list.iter().any(|w| w.contains("\"layout\":\"4\"")));

        let provider = ProviderConfig {
            id: "custom-node".to_string(),
            name: "Local Node".to_string(),
            rest_url: "http://localhost:8080".to_string(),
            ws_url: "ws://localhost:8080/ws".to_string(),
            is_active: true,
        };
        save_provider(&conn, &provider).unwrap();
        let providers = get_providers(&conn).unwrap();
        assert!(providers.iter().any(|p| p.id == "custom-node" && p.is_active));
    }

    #[test]
    fn test_pine_script_crud() {
        let conn = setup_v1_test_db();
        let script = PineScriptRecord {
            id: "user-script-1".to_string(),
            title: "Super EMA Ribbon".to_string(),
            code: "//@version=5\nindicator(\"Super EMA\", overlay=true)\nplot(ta.ema(close, 20))".to_string(),
            is_overlay: true,
            created_at: 1000,
            updated_at: 2000,
        };

        save_pine_script(&conn, &script).unwrap();
        let scripts = get_pine_scripts(&conn).unwrap();
        assert_eq!(scripts.len(), 1);
        assert_eq!(scripts[0].title, "Super EMA Ribbon");

        delete_pine_script(&conn, "user-script-1").unwrap();
        let scripts_after = get_pine_scripts(&conn).unwrap();
        assert_eq!(scripts_after.len(), 0);
    }

    #[test]
    fn test_drawings_persistence() {
        let conn = setup_v1_test_db();
        let doc_json = "{\"version\":1,\"drawings\":[{\"id\":\"dw-1\",\"type\":\"trend_line\"}]}";

        save_drawings(&conn, "BTCUSDT", "15m", doc_json).unwrap();
        let loaded = get_drawings(&conn, "BTCUSDT", "15m").unwrap();
        assert_eq!(loaded, Some(doc_json.to_string()));

        let loaded_diff_tf = get_drawings(&conn, "BTCUSDT", "1h").unwrap();
        assert_eq!(loaded_diff_tf, None);

        clear_drawings(&conn, "BTCUSDT", "15m").unwrap();
        let loaded_after = get_drawings(&conn, "BTCUSDT", "15m").unwrap();
        assert_eq!(loaded_after, None);
    }

    #[test]
    fn test_workspace_crud_and_anti_orphan_delete_drawings() {
        let conn = setup_v1_test_db();
        let ws1 = r#"{"id":"ws-1","name":"Scalp","schemaVersion":2,"symbol":"BTCUSDT","timeframe":"15m","layout":"1","providerId":"binance","timestamp":1000}"#;
        let ws_other = r#"{"id":"ws-other","name":"Swing","schemaVersion":2,"symbol":"ETHUSDT","timeframe":"4h","layout":"1","providerId":"binance","timestamp":2000}"#;

        workspaces::upsert_workspace(&conn, ws1).unwrap();
        workspaces::upsert_workspace(&conn, ws_other).unwrap();
        assert_eq!(workspaces::list_workspaces(&conn).unwrap().len(), 2);

        save_drawings(&conn, "ws-1:binance:BTCUSDT", "GLOBAL", r#"{"d":1}"#).unwrap();
        save_drawings(&conn, "WS-1:indodax:BTCIDR", "GLOBAL", r#"{"d":2}"#).unwrap();
        save_drawings(&conn, "default_workspace:binance:BTCUSDT", "GLOBAL", r#"{"d":3}"#).unwrap();
        save_drawings(&conn, "BTCUSDT", "15m", r#"{"d":4}"#).unwrap();
        save_drawings(&conn, "ws-other:binance:ETHUSDT", "GLOBAL", r#"{"d":5}"#).unwrap();

        workspaces::delete_workspace(&conn, "ws-1").unwrap();

        let remaining_ws = workspaces::list_workspaces(&conn).unwrap();
        assert_eq!(remaining_ws.len(), 1);
        assert!(remaining_ws[0].contains("\"ws-other\""));

        assert_eq!(get_drawings(&conn, "ws-1:binance:BTCUSDT", "GLOBAL").unwrap(), None);
        assert_eq!(get_drawings(&conn, "WS-1:indodax:BTCIDR", "GLOBAL").unwrap(), None);

        assert_eq!(get_drawings(&conn, "default_workspace:binance:BTCUSDT", "GLOBAL").unwrap(), Some(r#"{"d":3}"#.to_string()));
        assert_eq!(get_drawings(&conn, "BTCUSDT", "15m").unwrap(), Some(r#"{"d":4}"#.to_string()));
        assert_eq!(get_drawings(&conn, "ws-other:binance:ETHUSDT", "GLOBAL").unwrap(), Some(r#"{"d":5}"#.to_string()));
    }

    #[test]
    fn test_clone_workspace_drawings_atomic_sql() {
        let conn = setup_v1_test_db();
        save_drawings(&conn, "default_workspace:binance:BTCUSDT", "GLOBAL", r#"{"shapes":[1]}"#).unwrap();
        save_drawings(&conn, "Default_Workspace:indodax:BTCIDR", "GLOBAL", r#"{"shapes":[2]}"#).unwrap();
        save_drawings(&conn, "ws-other:binance:ETHUSDT", "GLOBAL", r#"{"shapes":[3]}"#).unwrap();

        let copied = drawings::clone_workspace_drawings(&conn, "Default_Workspace", "WS_New").unwrap();
        assert_eq!(copied, 2);

        assert_eq!(
            get_drawings(&conn, "ws_new:binance:BTCUSDT", "GLOBAL").unwrap(),
            Some(r#"{"shapes":[1]}"#.to_string())
        );
        assert_eq!(
            get_drawings(&conn, "ws_new:indodax:BTCIDR", "GLOBAL").unwrap(),
            Some(r#"{"shapes":[2]}"#.to_string())
        );
        assert_eq!(get_drawings(&conn, "ws_new:binance:ETHUSDT", "GLOBAL").unwrap(), None);
    }

    #[test]
    fn test_price_alerts_crud_preserves_order_and_plan_fields() {
        let conn = setup_v1_test_db();
        let initial = serde_json::json!([
            {
                "id": "alert-2",
                "symbol": "ETHUSDT",
                "targetPrice": 3200.5,
                "condition": "crossing_up",
                "frequency": "once",
                "label": "TP1",
                "active": true,
                "triggered": false,
                "createdAt": 1000,
                "planId": "plan-99",
                "planRole": "tp1"
            },
            {
                "id": "alert-1",
                "symbol": "BTCUSDT",
                "targetPrice": 90000.0,
                "condition": "crossing_down",
                "frequency": "every_time",
                "label": "SL",
                "active": false,
                "triggered": true,
                "createdAt": 900,
                "triggeredAt": 1500,
                "triggeredPrice": 89950.0,
                "planId": "plan-99",
                "planRole": "sl"
            }
        ]);

        alerts::replace_price_alerts(&conn, &initial.to_string()).unwrap();
        let loaded = alerts::list_price_alerts(&conn).unwrap();
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[0]["id"], "alert-2");
        assert_eq!(loaded[0]["planId"], "plan-99");
        assert_eq!(loaded[0]["planRole"], "tp1");
        assert_eq!(loaded[1]["id"], "alert-1");
        assert_eq!(loaded[1]["triggeredAt"], 1500);
        assert_eq!(loaded[1]["triggeredPrice"], 89950.0);

        // Penggantian batch kedua menghapus alert lama sepenuhnya
        let replacement = serde_json::json!([
            {
                "id": "alert-3",
                "symbol": "SOLUSDT",
                "targetPrice": 180.0,
                "condition": "crossing",
                "frequency": "once",
                "label": "Entry",
                "active": true,
                "triggered": false,
                "createdAt": 2000
            }
        ]);
        alerts::replace_price_alerts(&conn, &replacement.to_string()).unwrap();
        let after_replace = alerts::list_price_alerts(&conn).unwrap();
        assert_eq!(after_replace.len(), 1);
        assert_eq!(after_replace[0]["id"], "alert-3");

        // JSON rusak harus gagal dengan error eksplisit (tidak ditelan)
        assert!(alerts::replace_price_alerts(&conn, "{bad-json").is_err());
    }

    #[test]
    fn test_trading_plans_upsert_200_cap_delete_and_clear() {
        let conn = setup_v1_test_db();

        for i in 0..205 {
            let rec = serde_json::json!({
                "id": format!("plan-{i}"),
                "symbol": "BTCUSDT",
                "providerId": "binance",
                "timeframe": "15m",
                "createdAt": 1000 + i,
                "updatedAt": 2000 + i,
                "rawText": format!("Plan {i}"),
                "plan": { "bias": "LONG", "entry": 100.0 + (i as f64), "stopLoss": 90.0, "targets": [] }
            });
            trading_plans::upsert_trading_plan(&conn, &rec.to_string()).unwrap();
        }

        let all = trading_plans::list_trading_plans(&conn).unwrap();
        assert_eq!(all.len(), trading_plans::MAX_TRADING_PLANS);
        // Terbaru (plan-204) di depan, 5 tertua (plan-0..plan-4) terpangkas
        assert_eq!(all[0]["id"], "plan-204");
        assert_eq!(all[199]["id"], "plan-5");

        // Upsert record yang sudah ada memperbarui updatedAt tanpa menambah baris
        let updated = serde_json::json!({
            "id": "plan-5",
            "symbol": "BTCUSDT",
            "providerId": "binance",
            "timeframe": "1h",
            "createdAt": 1005,
            "updatedAt": 99999,
            "rawText": "Plan 5 updated",
            "plan": { "bias": "SHORT", "entry": 200.0, "stopLoss": 210.0, "targets": [] }
        });
        trading_plans::upsert_trading_plan(&conn, &updated.to_string()).unwrap();
        let after_update = trading_plans::list_trading_plans(&conn).unwrap();
        assert_eq!(after_update.len(), 200);
        assert_eq!(after_update[0]["id"], "plan-5");
        assert_eq!(after_update[0]["timeframe"], "1h");

        // Delete satu record
        trading_plans::delete_trading_plan(&conn, "plan-5").unwrap();
        let after_delete = trading_plans::list_trading_plans(&conn).unwrap();
        assert_eq!(after_delete.len(), 199);
        assert!(!after_delete.iter().any(|p| p["id"] == "plan-5"));

        // Clear seluruh vault
        trading_plans::clear_trading_plans(&conn).unwrap();
        assert!(trading_plans::list_trading_plans(&conn).unwrap().is_empty());
    }

    #[test]
    fn test_watchlist_registry_crud_and_cascade() {
        let conn = setup_v1_test_db();
        assert_eq!(watchlists::load_watchlist_registry(&conn).unwrap(), None);

        let registry = serde_json::json!({
            "activeWatchlistId": "wl-2",
            "watchlists": [
                {
                    "id": "default",
                    "name": "Daftar Utama",
                    "items": ["#section:sec_1:TOP:0", "binance:BTCUSDT"],
                    "isPreset": false,
                    "createdAt": 1000,
                    "updatedAt": 1000
                },
                {
                    "id": "wl-2",
                    "name": "Altcoins",
                    "items": ["#section:sec_2:L1:0", "binance:SOLUSDT", "indodax:BTCIDR"],
                    "isPreset": false,
                    "createdAt": 2000,
                    "updatedAt": 2000
                }
            ]
        });

        watchlists::save_watchlist_registry(&conn, &registry.to_string()).unwrap();

        let loaded = watchlists::load_watchlist_registry(&conn).unwrap().unwrap();
        assert_eq!(loaded["activeWatchlistId"], "wl-2");
        assert_eq!(loaded["watchlists"].as_array().unwrap().len(), 2);
        assert_eq!(loaded["watchlists"][1]["items"][0], "#section:sec_2:L1:0");

        // JSON invalid harus gagal secara eksplisit
        assert!(watchlists::save_watchlist_registry(&conn, "{bad-json").is_err());

        // Cascade deletion: hapus wl-2 harus ikut menghapus baris watchlist_items milik wl-2
        conn.execute("DELETE FROM watchlists WHERE id = 'wl-2'", []).unwrap();
        let orphan_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM watchlist_items WHERE watchlist_id = 'wl-2'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(orphan_count, 0);
    }

    #[test]
    fn test_app_preferences_crud_rejects_empty_sentinel_and_deletes_row() {
        let conn = setup_v1_test_db();

        // Sentinel string kosong "" maupun JSON rusak wajib ditolak
        assert!(preferences::set_app_preference(&conn, "chart_default_config", "").is_err());
        assert!(preferences::set_app_preference(&conn, "app_settings", "{broken").is_err());

        preferences::set_app_preference(
            &conn,
            "app_settings",
            r#"{"theme":"dark","autoSaveWorkspace":true}"#,
        )
        .unwrap();
        preferences::set_app_preference(
            &conn,
            "chart_default_config",
            r#"{"series":{"style":"candles"}}"#,
        )
        .unwrap();

        assert_eq!(
            preferences::get_app_preference(&conn, "app_settings").unwrap(),
            Some(r#"{"theme":"dark","autoSaveWorkspace":true}"#.to_string())
        );

        // Hapus nyata via SQL DELETE
        preferences::delete_app_preference(&conn, "chart_default_config").unwrap();
        assert_eq!(
            preferences::get_app_preference(&conn, "chart_default_config").unwrap(),
            None
        );

        let row_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM app_preferences WHERE key = 'chart_default_config'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(row_count, 0);
    }

    #[test]
    fn test_load_all_app_preferences_empty_and_populated() {
        let conn = setup_v1_test_db();

        // Tabel kosong harus mengembalikan Vec kosong secara bersih
        let empty = preferences::load_all_app_preferences(&conn).unwrap();
        assert!(empty.is_empty());

        // Sisipkan entri dengan urutan kunci acak + timestamp eksplisit
        preferences::set_app_preference_with_timestamp(
            &conn,
            "ui_left_rail_collapsed",
            "true",
            1002,
        )
        .unwrap();
        preferences::set_app_preference_with_timestamp(
            &conn,
            "app_settings",
            r#"{"theme":"dark"}"#,
            1001,
        )
        .unwrap();
        preferences::set_app_preference_with_timestamp(
            &conn,
            "chart_default_config",
            r#"{"series":{"style":"candles"}}"#,
            1003,
        )
        .unwrap();

        let loaded = preferences::load_all_app_preferences(&conn).unwrap();
        assert_eq!(
            loaded,
            vec![
                preferences::AppPreferenceEntry {
                    key: "app_settings".to_string(),
                    value_json: r#"{"theme":"dark"}"#.to_string(),
                    updated_at: 1001,
                },
                preferences::AppPreferenceEntry {
                    key: "chart_default_config".to_string(),
                    value_json: r#"{"series":{"style":"candles"}}"#.to_string(),
                    updated_at: 1003,
                },
                preferences::AppPreferenceEntry {
                    key: "ui_left_rail_collapsed".to_string(),
                    value_json: "true".to_string(),
                    updated_at: 1002,
                },
            ]
        );

        // Hapus satu entri dan pastikan batch load merefleksikan perubahan
        preferences::delete_app_preference(&conn, "chart_default_config").unwrap();
        let after_delete = preferences::load_all_app_preferences(&conn).unwrap();
        assert_eq!(after_delete.len(), 2);
        assert_eq!(after_delete[0].key, "app_settings");
        assert_eq!(after_delete[1].key, "ui_left_rail_collapsed");
    }

    #[test]
    fn test_seed_defaults_includes_indodax_bybit_yahoo_and_does_not_resurrect_deleted_provider() {
        let conn = setup_v1_test_db();
        let initial = get_providers(&conn).unwrap();
        assert_eq!(initial.len(), 9);
        assert!(initial.iter().any(|p| p.id == "binance" && p.is_active));
        assert!(initial.iter().any(|p| p.id == "indodax" && !p.is_active));
        assert!(initial.iter().any(|p| p.id == "bitunix" && !p.is_active));
        assert!(initial.iter().any(|p| {
            p.id == "bybit"
                && p.name == "Bybit Official (Spot & Perp)"
                && p.rest_url == "https://api.bybit.com"
                && p.ws_url == "wss://stream.bybit.com/v5/public/linear"
                && !p.is_active
        }));
        assert!(initial.iter().any(|p| p.id == "hyperliquid" && !p.is_active));
        assert!(initial.iter().any(|p| p.id == "coinbase" && !p.is_active));
        assert!(initial.iter().any(|p| p.id == "yahoo" && !p.is_active));
        assert!(initial.iter().any(|p| p.id == "dukascopy" && !p.is_active));
        assert!(initial.iter().any(|p| p.id == "mt5" && !p.is_active));

        // Hapus coinbase lalu panggil init_connection & seed_defaults lagi
        delete_provider(&conn, "coinbase").unwrap();
        init_connection(&conn).unwrap();
        providers::seed_defaults(&conn).unwrap();

        let after_reinit = get_providers(&conn).unwrap();
        assert_eq!(after_reinit.len(), 8);
        assert!(!after_reinit.iter().any(|p| p.id == "coinbase"));
    }

    #[test]
    fn test_migration_v2_to_v3_ensures_dukascopy_on_existing_db() {
        let conn = Connection::open_in_memory().unwrap();
        candles::create_table(&conn).unwrap();
        providers::create_table(&conn).unwrap();
        drawing_templates::create_table(&conn).unwrap();
        conn.execute(
            "INSERT INTO providers (id, name, rest_url, ws_url, is_active) VALUES ('binance', 'Binance Official Public', 'https://api.binance.com', 'wss://stream.binance.com:9443', 1)",
            [],
        )
        .unwrap();
        conn.execute_batch("PRAGMA user_version = 2;").unwrap();

        init_connection(&conn).unwrap();
        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);

        let list = get_providers(&conn).unwrap();
        assert!(list.iter().any(|p| p.id == "dukascopy" && !p.is_active));
        assert!(list.iter().any(|p| p.id == "binance" && p.is_active));

        // Jika pengguna menghapus dukascopy di v3, tidak boleh bangkit lagi saat init_connection ulang
        delete_provider(&conn, "dukascopy").unwrap();
        init_connection(&conn).unwrap();
        let after_del = get_providers(&conn).unwrap();
        assert!(!after_del.iter().any(|p| p.id == "dukascopy"));
    }

    #[test]
    fn test_migration_v4_to_v5_ensures_mt5_on_existing_db() {
        let conn = Connection::open_in_memory().unwrap();
        candles::create_table(&conn).unwrap();
        providers::create_table(&conn).unwrap();
        scripts::create_table(&conn).unwrap();
        alerts::create_table(&conn).unwrap();
        trading_plans::create_table(&conn).unwrap();
        watchlists::create_tables(&conn).unwrap();
        preferences::create_table(&conn).unwrap();
        drawings::create_table(&conn).unwrap();
        workspaces::create_table(&conn).unwrap();
        drawing_templates::create_table(&conn).unwrap();
        alerts::ensure_columns(&conn).unwrap();
        conn.execute(
            "INSERT INTO providers (id, name, rest_url, ws_url, is_active) VALUES ('binance', 'Binance', 'https://api.binance.com', '', 1)",
            [],
        )
        .unwrap();
        conn.execute_batch("PRAGMA user_version = 4;").unwrap();

        init_connection(&conn).unwrap();
        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);

        let list = get_providers(&conn).unwrap();
        assert!(list.iter().any(|p| p.id == "mt5" && !p.is_active));
        assert!(list.iter().any(|p| p.id == "binance" && p.is_active));

        // Jika pengguna menghapus mt5 di v5, tidak boleh muncul lagi saat init_connection ulang
        delete_provider(&conn, "mt5").unwrap();
        init_connection(&conn).unwrap();
        let after_del = get_providers(&conn).unwrap();
        assert!(!after_del.iter().any(|p| p.id == "mt5"));
    }

    #[test]
    fn test_migration_v1_to_v2_creates_drawing_templates_idempotently() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulasikan database v1 yang sudah memiliki tabel v1 tanpa drawing_templates
        candles::create_table(&conn).unwrap();
        providers::create_table(&conn).unwrap();
        scripts::create_table(&conn).unwrap();
        alerts::create_table(&conn).unwrap();
        trading_plans::create_table(&conn).unwrap();
        watchlists::create_tables(&conn).unwrap();
        preferences::create_table(&conn).unwrap();
        drawings::create_table(&conn).unwrap();
        workspaces::create_table(&conn).unwrap();
        conn.execute_batch("PRAGMA user_version = 1;").unwrap();

        init_connection(&conn).unwrap();

        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);

        let table_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'drawing_templates'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(table_count, 1);

        // Sisipkan satu template lalu panggil init_connection lagi untuk uji idempotensi
        let tpl = drawing_templates::DrawingTemplateRecord {
            id: "tpl-keep".to_string(),
            tool_type: "hline".to_string(),
            name: "Support".to_string(),
            style_json: r##"{"lineColor":"#38BDF8","lineWidth":2,"lineStyle":"solid"}"##.to_string(),
            text_json: Some(r#"{"value":"Support","size":"small"}"#.to_string()),
            props_json: None,
            include_text: true,
            is_default: true,
            created_at: 1000,
            updated_at: 1000,
        };
        drawing_templates::upsert_drawing_template(&conn, &tpl).unwrap();

        init_connection(&conn).unwrap();
        let after = drawing_templates::list_drawing_templates(&conn, Some("hline")).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, "tpl-keep");
    }

    #[test]
    fn test_drawing_templates_crud_and_single_default_per_tool() {
        let conn = setup_v1_test_db();

        let t1 = drawing_templates::DrawingTemplateRecord {
            id: "tpl-box-1".to_string(),
            tool_type: "box".to_string(),
            name: "OB 1H".to_string(),
            style_json: r##"{"lineColor":"#FF69B4","lineWidth":1,"lineStyle":"solid","fillColor":"#FF69B4","fillOpacity":0.15}"##.to_string(),
            text_json: Some(r#"{"value":"OB 1H","size":"small","hAlign":"center","vAlign":"center"}"#.to_string()),
            props_json: Some(r#"{"extendRight":true}"#.to_string()),
            include_text: true,
            is_default: true,
            created_at: 1000,
            updated_at: 1000,
        };
        let t2 = drawing_templates::DrawingTemplateRecord {
            id: "tpl-box-2".to_string(),
            tool_type: "box".to_string(),
            name: "FVG Clean".to_string(),
            style_json: r##"{"lineColor":"#00FF88","lineWidth":1,"lineStyle":"dashed"}"##.to_string(),
            text_json: None,
            props_json: None,
            include_text: false,
            is_default: true,
            created_at: 1100,
            updated_at: 1100,
        };
        let t3_fib = drawing_templates::DrawingTemplateRecord {
            id: "tpl-fib-1".to_string(),
            tool_type: "fibretracement".to_string(),
            name: "OTE Fib".to_string(),
            style_json: r##"{"lineColor":"#FBBF24","lineWidth":1,"lineStyle":"solid"}"##.to_string(),
            text_json: None,
            props_json: Some(r#"{"levels":[0,0.618,0.705,0.786,1]}"#.to_string()),
            include_text: false,
            is_default: true,
            created_at: 1200,
            updated_at: 1200,
        };

        drawing_templates::upsert_drawing_template(&conn, &t1).unwrap();
        drawing_templates::upsert_drawing_template(&conn, &t2).unwrap();
        drawing_templates::upsert_drawing_template(&conn, &t3_fib).unwrap();

        // t2 (is_default = true) harus menggantikan default t1 untuk tool_type "box", tanpa mengganggu "fibretracement"
        let boxes = drawing_templates::list_drawing_templates(&conn, Some("box")).unwrap();
        assert_eq!(boxes.len(), 2);
        let box_defaults: Vec<&str> = boxes.iter().filter(|t| t.is_default).map(|t| t.id.as_str()).collect();
        assert_eq!(box_defaults, vec!["tpl-box-2"]);

        let fibs = drawing_templates::list_drawing_templates(&conn, Some("fibretracement")).unwrap();
        assert_eq!(fibs.len(), 1);
        assert!(fibs[0].is_default);

        // set_default_drawing_template memindahkan default kembali ke tpl-box-1
        drawing_templates::set_default_drawing_template(&conn, "box", Some("tpl-box-1")).unwrap();
        let boxes_after = drawing_templates::list_drawing_templates(&conn, Some("box")).unwrap();
        let box_defaults_after: Vec<&str> = boxes_after.iter().filter(|t| t.is_default).map(|t| t.id.as_str()).collect();
        assert_eq!(box_defaults_after, vec!["tpl-box-1"]);

        // Clear default untuk box
        drawing_templates::set_default_drawing_template(&conn, "box", None).unwrap();
        let boxes_none = drawing_templates::list_drawing_templates(&conn, Some("box")).unwrap();
        assert!(boxes_none.iter().all(|t| !t.is_default));

        // Hapus tpl-box-1
        drawing_templates::delete_drawing_template(&conn, "tpl-box-1").unwrap();
        let all_templates = drawing_templates::list_drawing_templates(&conn, None).unwrap();
        assert_eq!(all_templates.len(), 2);
        assert!(!all_templates.iter().any(|t| t.id == "tpl-box-1"));
    }

    #[test]
    fn test_migration_v2_to_v3_adds_trendline_alert_columns_idempotently() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulasikan tabel price_alerts versi v2 sebelum kolom trendline ditambahkan
        conn.execute_batch(
            "CREATE TABLE price_alerts (
                id TEXT PRIMARY KEY,
                symbol TEXT NOT NULL,
                target_price REAL NOT NULL,
                condition TEXT NOT NULL,
                frequency TEXT NOT NULL,
                label TEXT NOT NULL,
                active INTEGER NOT NULL,
                triggered INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                triggered_at INTEGER,
                triggered_price REAL,
                plan_id TEXT,
                plan_role TEXT,
                sort_order INTEGER NOT NULL
            );",
        )
        .unwrap();
        candles::create_table(&conn).unwrap();
        providers::create_table(&conn).unwrap();
        scripts::create_table(&conn).unwrap();
        trading_plans::create_table(&conn).unwrap();
        watchlists::create_tables(&conn).unwrap();
        preferences::create_table(&conn).unwrap();
        drawings::create_table(&conn).unwrap();
        workspaces::create_table(&conn).unwrap();
        drawing_templates::create_table(&conn).unwrap();
        conn.execute(
            "INSERT INTO price_alerts (id, symbol, target_price, condition, frequency, label, active, triggered, created_at, sort_order)
             VALUES ('alt-old', 'BTCUSDT', 65000.0, 'crossing_up', 'once', 'Legacy Alert', 1, 0, 1000, 0)",
            [],
        )
        .unwrap();
        conn.execute_batch("PRAGMA user_version = 2;").unwrap();

        init_connection(&conn).unwrap();

        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);

        // Jalankan ulang untuk memastikan migrasi idempoten
        init_connection(&conn).unwrap();

        let list = alerts::list_price_alerts(&conn).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].get("id").and_then(|v| v.as_str()), Some("alt-old"));
    }

    #[test]
    fn test_price_alerts_trendline_round_trip() {
        let conn = setup_v1_test_db();
        let payload = serde_json::json!([
            {
                "id": "alt-price-1",
                "symbol": "BTCUSDT",
                "targetPrice": 70000.0,
                "condition": "above",
                "frequency": "once",
                "label": "Horizontal",
                "active": true,
                "triggered": false,
                "createdAt": 1000
            },
            {
                "id": "alt-tl-1",
                "symbol": "ETHUSDT",
                "targetPrice": 3550.0,
                "condition": "crossing_up",
                "frequency": "every_time",
                "label": "Trendline ETH",
                "active": true,
                "triggered": false,
                "createdAt": 2000,
                "alertKind": "trendline",
                "drawingId": "draw-tl-1",
                "trendline": {
                    "p1": { "time": 1700000000000_i64, "price": 3400.0 },
                    "p2": { "time": 1700003600000_i64, "price": 3600.0 },
                    "extendLeft": false,
                    "extendRight": true,
                    "drawingType": "ray"
                }
            }
        ]);

        alerts::replace_price_alerts(&conn, &payload.to_string()).unwrap();
        let loaded = alerts::list_price_alerts(&conn).unwrap();
        assert_eq!(loaded.len(), 2);

        let p_alert = &loaded[0];
        assert_eq!(p_alert.get("id").and_then(|v| v.as_str()), Some("alt-price-1"));
        assert!(p_alert.get("drawingId").is_none());

        let tl_alert = &loaded[1];
        assert_eq!(tl_alert.get("id").and_then(|v| v.as_str()), Some("alt-tl-1"));
        assert_eq!(tl_alert.get("alertKind").and_then(|v| v.as_str()), Some("trendline"));
        assert_eq!(tl_alert.get("drawingId").and_then(|v| v.as_str()), Some("draw-tl-1"));
        let tl_geo = tl_alert.get("trendline").expect("trendline geometry harus tersimpan");
        assert_eq!(tl_geo["p1"]["price"].as_f64(), Some(3400.0));
        assert_eq!(tl_geo["p2"]["price"].as_f64(), Some(3600.0));
        assert_eq!(tl_geo["extendRight"].as_bool(), Some(true));
        assert_eq!(tl_geo["drawingType"].as_str(), Some("ray"));
    }

    #[test]
    fn test_migration_v8_to_v9_adds_provider_id_and_backfills_perp_symbols() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulasikan database v8 yang memiliki price_alerts tanpa kolom provider_id
        conn.execute_batch(
            "CREATE TABLE price_alerts (
                id TEXT PRIMARY KEY,
                symbol TEXT NOT NULL,
                target_price REAL NOT NULL,
                condition TEXT NOT NULL,
                frequency TEXT NOT NULL,
                label TEXT NOT NULL,
                active INTEGER NOT NULL,
                triggered INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                triggered_at INTEGER,
                triggered_price REAL,
                plan_id TEXT,
                plan_role TEXT,
                sort_order INTEGER NOT NULL,
                alert_kind TEXT DEFAULT 'price',
                drawing_id TEXT,
                geometry_json TEXT
            );",
        )
        .unwrap();
        candles::create_table(&conn).unwrap();
        providers::create_table(&conn).unwrap();
        scripts::create_table(&conn).unwrap();
        trading_plans::create_table(&conn).unwrap();
        watchlists::create_tables(&conn).unwrap();
        preferences::create_table(&conn).unwrap();
        drawings::create_table(&conn).unwrap();
        workspaces::create_table(&conn).unwrap();
        drawing_templates::create_table(&conn).unwrap();
        ai_chat::create_tables(&conn).unwrap();
        ai_chat::create_commands_table(&conn).unwrap();

        conn.execute(
            "INSERT INTO price_alerts (id, symbol, target_price, condition, frequency, label, active, triggered, created_at, sort_order)
             VALUES ('alt-perp', 'BTCUSDT.P', 90000.0, 'crossing_up', 'once', 'Perp Legacy', 1, 0, 1000, 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO price_alerts (id, symbol, target_price, condition, frequency, label, active, triggered, created_at, sort_order)
             VALUES ('alt-spot', 'ETHUSDT', 3200.0, 'crossing_down', 'once', 'Spot Legacy', 1, 0, 1001, 1)",
            [],
        )
        .unwrap();
        conn.execute_batch("PRAGMA user_version = 8;").unwrap();

        init_connection(&conn).unwrap();
        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_ver, migrations::CURRENT_SCHEMA_VERSION);

        // Jalankan ulang untuk memastikan migrasi idempoten
        init_connection(&conn).unwrap();

        let list = alerts::list_price_alerts(&conn).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].get("id").and_then(|v| v.as_str()), Some("alt-perp"));
        assert_eq!(list[0].get("providerId").and_then(|v| v.as_str()), Some("bitunix"));
        assert_eq!(list[1].get("id").and_then(|v| v.as_str()), Some("alt-spot"));
        assert!(list[1].get("providerId").is_none());
    }

    #[test]
    fn test_price_alerts_provider_id_round_trip() {
        let conn = setup_v1_test_db();
        let payload = serde_json::json!([
            {
                "id": "alt-bn-1",
                "symbol": "BTCUSDT",
                "providerId": "Binance",
                "targetPrice": 95000.0,
                "condition": "crossing_up",
                "frequency": "once",
                "label": "Binance BTC",
                "active": true,
                "triggered": false,
                "createdAt": 1000
            },
            {
                "id": "alt-legacy-1",
                "symbol": "SOLUSDT",
                "targetPrice": 180.0,
                "condition": "crossing",
                "frequency": "once",
                "label": "Tanpa provider",
                "active": true,
                "triggered": false,
                "createdAt": 2000
            }
        ]);

        alerts::replace_price_alerts(&conn, &payload.to_string()).unwrap();
        let loaded = alerts::list_price_alerts(&conn).unwrap();
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[0].get("providerId").and_then(|v| v.as_str()), Some("binance"));
        assert!(loaded[1].get("providerId").is_none());
    }
}
