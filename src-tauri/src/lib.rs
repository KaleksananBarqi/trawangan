pub mod ai;
pub mod bridge;
pub mod broker_bridge;
pub mod crypto_vault;
pub mod db;
pub mod dukascopy;
pub mod logger;
pub mod market;
pub mod mcp;
pub mod commands;
pub mod updater;

use db::{init_db, DbState};
use market::MarketService;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            bridge::focus_main_window(app);
            for arg in argv.into_iter().skip(1) {
                if arg.contains("tradingview.com") {
                    bridge::emit_bridge_open(app, arg, None, None);
                    break;
                }
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            // Inisialisasi logger diagnostik & panic hook sedini mungkin
            let log_dir = logger::resolve_log_dir(app.handle());
            logger::install_panic_hook(log_dir.clone());
            app.manage(logger::LoggerState::new(log_dir));

            // Inisialisasi basis data SQLite
            let app_data_dir = db::resolve_app_data_dir(app.handle());
            let conn = init_db(app.handle())
                .expect("Gagal menginisialisasi basis data SQLite Trawangan");
            
            app.manage(DbState {
                conn: Mutex::new(conn),
                app_data_dir,
            });
            app.manage(MarketService::new());
            app.manage(bridge::BridgeState::new());
            let mt5_bridge_state = broker_bridge::Mt5BridgeState::new();
            mt5_bridge_state.set_app_handle(app.handle().clone());
            app.manage(mt5_bridge_state);
            bridge::spawn_loopback_bridge(app.handle().clone());
            mcp::init_and_maybe_start_mcp(app.handle());
            app.manage(ai::AiChatState::new());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fetch_candles,
            commands::load_cached_candles,
            commands::store_cached_candles,
            commands::list_workspaces,
            commands::upsert_workspace,
            commands::delete_workspace,
            commands::clone_workspace_drawings,
            commands::list_price_alerts,
            commands::replace_price_alerts,
            commands::list_trading_plans,
            commands::upsert_trading_plan,
            commands::delete_trading_plan,
            commands::clear_trading_plans,
            commands::get_data_providers,
            commands::add_or_update_provider,
            commands::set_active_data_provider,
            commands::delete_data_provider,
            commands::get_saved_scripts,
            commands::save_script,
            commands::delete_script,
            commands::save_chart_drawings,
            commands::load_chart_drawings,
            commands::clear_chart_drawings,
            commands::load_watchlist_registry,
            commands::save_watchlist_registry,
            commands::get_app_preference,
            commands::set_app_preference,
            commands::delete_app_preference,
            commands::load_all_app_preferences,
            commands::list_drawing_templates,
            commands::upsert_drawing_template,
            commands::delete_drawing_template,
            commands::set_default_drawing_template,
            commands::get_process_memory,
            commands::http_get,
            commands::http_post,
            commands::fetch_dukascopy_candles,
            commands::fetch_dukascopy_latest_tick,
            commands::get_default_snapshot_directory,
            commands::save_snapshot_file,
            commands::open_snapshot_folder,
            commands::pick_snapshot_directory,
            updater::detect_install_environment,
            updater::download_and_verify_linux_package,
            updater::install_linux_package_and_relaunch,
            updater::open_local_installer_fallback,
            bridge::get_bridge_status,
            broker_bridge::list_broker_configs,
            broker_bridge::save_broker_credentials,
            broker_bridge::delete_broker_credentials,
            broker_bridge::verify_broker_connection,
            broker_bridge::get_broker_account_state,
            broker_bridge::place_manual_broker_order,
            broker_bridge::cancel_manual_broker_order,
            broker_bridge::close_manual_broker_position,
            broker_bridge::modify_manual_broker_position,
            broker_bridge::modify_pending_broker_order,
            broker_bridge::set_mt5_position_protection,
            broker_bridge::clear_mt5_position_protection,
            broker_bridge::get_mt5_protections,
            broker_bridge::get_broker_partial_tpsl,
            broker_bridge::upsert_broker_partial_tpsl,
            broker_bridge::modify_broker_partial_tpsl_price,
            broker_bridge::cancel_broker_partial_tpsl,
            broker_bridge::get_broker_trade_history,
            broker_bridge::close_all_broker_positions,
            broker_bridge::get_mt5_symbols,
            broker_bridge::fetch_mt5_candles,
            broker_bridge::set_mt5_watch_symbols,
            logger::append_diagnostic_logs,
            logger::read_recent_diagnostic_logs,
            logger::get_diagnostic_log_directory,
            logger::open_diagnostic_log_folder,
            logger::clear_diagnostic_logs,
            mcp::commands::get_mcp_status,
            mcp::commands::set_mcp_config,
            mcp::commands::regenerate_mcp_token,
            mcp::commands::sync_mcp_live_state,
            mcp::commands::resolve_mcp_frontend_response,
            mcp::commands::emit_mcp_domain_event,
            mcp::commands::get_mcp_activity_log,
            mcp::commands::test_mcp_self_check,
            ai::commands::ai_get_presets,
            ai::commands::ai_classify_endpoint,
            ai::commands::ai_list_profiles,
            ai::commands::ai_save_profile,
            ai::commands::ai_delete_profile,
            ai::commands::ai_test_profile,
            ai::commands::ai_fetch_models,
            ai::commands::ai_list_personas,
            ai::commands::ai_save_persona,
            ai::commands::ai_delete_persona,
            ai::commands::ai_list_commands,
            ai::commands::ai_save_command,
            ai::commands::ai_delete_command,
            ai::commands::ai_capture_clean_snapshot,
            ai::commands::ai_save_thumbnail,
            ai::commands::ai_read_thumbnail,
            ai::commands::ai_resolve_mutation_batch,
            ai::commands::ai_list_threads,
            ai::commands::ai_search_threads,
            ai::commands::ai_create_thread,
            ai::commands::ai_update_thread,
            ai::commands::ai_delete_thread,
            ai::commands::ai_get_messages,
            ai::commands::ai_render_thread_markdown,
            ai::commands::ai_export_thread_markdown,
            ai::commands::ai_estimate_toolset_tokens,
            ai::commands::ai_send_message,
            ai::commands::ai_regenerate_last_response,
            ai::commands::ai_cancel_stream
        ])
        .build(tauri::generate_context!())
        .expect("Terjadi error saat membangun aplikasi desktop trawangan")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                mcp::cleanup_runtime_file(app_handle);
            }
        });
}
