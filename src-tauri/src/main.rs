// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// Menetapkan flag keamanan JavaScriptCore di Linux sebelum GTK/WebKitGTK diinisialisasi
/// untuk menghindari crash `SIGSEGV`/`SIGABRT` di JIT tier-up Worker (mis. PineTS async generator).
/// Nilai yang sudah disetel eksplisit oleh pengguna melalui environment tidak ditimpa.
#[cfg(target_os = "linux")]
fn apply_linux_webkit_workarounds() {
    for (key, value) in tauri_app_lib::LINUX_JSC_WORKAROUND_ENVS {
        if std::env::var_os(key).is_none() {
            std::env::set_var(key, value);
        }
    }
}

fn main() {
    #[cfg(target_os = "linux")]
    apply_linux_webkit_workarounds();

    tauri_app_lib::run()
}
