//! Modul Pencatatan Diagnostik Lokal (`logger.rs`)
//!
//! Menyimpan log error runtime, warning, *breadcrumbs*, dan *panic* backend Rust ke
//! direktori log lokal (`app_data_dir()/logs`) dengan rotasi berkas otomatis dan retensi.

use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};

pub const MAX_LOG_FILE_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_LOG_FILES: usize = 7;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DiagnosticLogInput {
    pub timestamp: String,
    pub level: String,
    pub source: String,
    pub message: String,
    pub stack: Option<String>,
    pub context: Option<serde_json::Value>,
    pub breadcrumbs: Option<Vec<String>>,
}

pub struct LoggerState {
    pub log_dir: PathBuf,
    pub write_lock: Mutex<()>,
}

impl LoggerState {
    /// Membuat state logger baru dengan direktori tujuan dan mutex penulisan.
    pub fn new(log_dir: PathBuf) -> Self {
        Self {
            log_dir,
            write_lock: Mutex::new(()),
        }
    }
}

/// Memastikan direktori log sudah ada di disk.
fn ensure_log_dir(log_dir: &Path) -> Result<(), String> {
    if !log_dir.exists() {
        fs::create_dir_all(log_dir)
            .map_err(|e| format!("Gagal membuat direktori log {}: {}", log_dir.display(), e))?;
    }
    Ok(())
}

/// Mengumpulkan daftar berkas `trawangan-*.log` yang terurut menaik atau menurun berdasarkan nama.
fn list_log_files(log_dir: &Path, descending: bool) -> Vec<(String, PathBuf)> {
    let Ok(entries) = fs::read_dir(log_dir) else {
        return Vec::new();
    };
    let mut files: Vec<(String, PathBuf)> = entries
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let name = path.file_name()?.to_str()?.to_string();
            if path.is_file() && name.starts_with("trawangan-") && name.ends_with(".log") {
                Some((name, path))
            } else {
                None
            }
        })
        .collect();

    if descending {
        files.sort_by(|a, b| b.0.cmp(&a.0));
    } else {
        files.sort_by(|a, b| a.0.cmp(&b.0));
    }
    files
}

/// Menentukan lokasi direktori log lokal aplikasi di bawah `app_data_dir()`.
pub fn resolve_log_dir(app_handle: &tauri::AppHandle) -> PathBuf {
    let mut dir = match app_handle.path().app_data_dir() {
        Ok(d) => d,
        Err(_) => PathBuf::from("."),
    };
    dir.push("logs");
    let _ = ensure_log_dir(&dir);
    dir
}

/// Menyensor segmen token bot Telegram (`https://api.telegram.org/bot<TOKEN>/...`)
/// agar kredensial tidak pernah tersimpan plaintext di berkas log lokal.
pub fn sanitize_log_text(input: &str) -> String {
    const MARKER: &str = "api.telegram.org/bot";
    let mut out = String::with_capacity(input.len());
    let mut cursor = 0usize;

    while let Some(rel) = input[cursor..].find(MARKER) {
        let marker_end = cursor + rel + MARKER.len();
        out.push_str(&input[cursor..marker_end]);

        let token_len = input[marker_end..]
            .find(|c: char| !c.is_ascii_alphanumeric() && c != ':' && c != '_' && c != '-')
            .unwrap_or(input.len() - marker_end);

        if token_len > 0 && input[marker_end..marker_end + token_len].contains(':') {
            out.push_str("<REDACTED>");
            cursor = marker_end + token_len;
        } else {
            cursor = marker_end;
        }
    }

    out.push_str(&input[cursor..]);
    out
}

/// Memformat satu entri diagnostik menjadi blok teks yang rapi untuk berkas `.log`.
pub fn format_log_entry(entry: &DiagnosticLogInput) -> String {
    let level = entry.level.trim().to_uppercase();
    let source = if entry.source.trim().is_empty() {
        "app"
    } else {
        entry.source.trim()
    };
    let clean_msg = sanitize_log_text(&entry.message.replace('\r', ""));
    let mut out = format!("[{}] [{}] [{}] {}", entry.timestamp, level, source, clean_msg);

    if let Some(ctx) = &entry.context {
        if !ctx.is_null() {
            if let Ok(ctx_str) = serde_json::to_string(ctx) {
                if ctx_str != "{}" {
                    out.push_str(&format!("\n  context: {}", sanitize_log_text(&ctx_str)));
                }
            }
        }
    }

    if let Some(crumbs) = &entry.breadcrumbs {
        if !crumbs.is_empty() {
            out.push_str("\n  breadcrumbs:");
            for crumb in crumbs {
                out.push_str(&format!("\n    - {}", sanitize_log_text(&crumb.replace('\r', ""))));
            }
        }
    }

    if let Some(stack) = &entry.stack {
        let trimmed = stack.trim();
        if !trimmed.is_empty() {
            out.push_str("\n  stack:");
            for line in sanitize_log_text(&trimmed.replace('\r', "")).lines() {
                out.push_str(&format!("\n    {}", line));
            }
        }
    }

    out.push('\n');
    out
}

/// Memutar berkas log aktif apabila ukurannya sudah melampaui batas `max_bytes`.
fn rotate_if_needed(log_dir: &Path, active_file: &Path, date_str: &str, max_bytes: u64) {
    let Ok(meta) = fs::metadata(active_file) else {
        return;
    };
    if meta.len() < max_bytes {
        return;
    }

    let suffix = Local::now().format("%H%M%S-%3f").to_string();
    let mut rotated = log_dir.join(format!("trawangan-{}-{}.log", date_str, suffix));
    let mut counter = 1usize;
    while rotated.exists() && counter < 100 {
        rotated = log_dir.join(format!("trawangan-{}-{}-{}.log", date_str, suffix, counter));
        counter += 1;
    }
    let _ = fs::rename(active_file, rotated);
}

/// Menghapus berkas `.log` paling lama sehingga jumlahnya tidak melebihi `max_files`.
pub fn prune_old_logs(log_dir: &Path, max_files: usize) {
    if max_files == 0 {
        return;
    }
    let files = list_log_files(log_dir, false);
    if files.len() <= max_files {
        return;
    }
    let remove_count = files.len().saturating_sub(max_files);
    for (_, path) in files.into_iter().take(remove_count) {
        let _ = fs::remove_file(path);
    }
}

/// Menulis sekumpulan entri log ke direktori `log_dir` secara atomik dengan rotasi & retensi.
pub fn append_entries_to_dir(
    log_dir: &Path,
    entries: &[DiagnosticLogInput],
    date_str: &str,
    max_bytes: u64,
    max_files: usize,
) -> Result<usize, String> {
    if entries.is_empty() {
        return Ok(0);
    }
    ensure_log_dir(log_dir)?;

    let active_file = log_dir.join(format!("trawangan-{}.log", date_str));
    rotate_if_needed(log_dir, &active_file, date_str, max_bytes);

    let mut buffer = String::new();
    for entry in entries {
        buffer.push_str(&format_log_entry(entry));
    }

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&active_file)
        .map_err(|e| format!("Gagal membuka berkas log {}: {}", active_file.display(), e))?;

    file.write_all(buffer.as_bytes())
        .map_err(|e| format!("Gagal menulis berkas log: {}", e))?;

    prune_old_logs(log_dir, max_files);
    Ok(entries.len())
}

/// Membaca hingga `limit` baris log terakhir dari berkas `.log` terbaru di `log_dir`.
pub fn read_recent_logs_from_dir(log_dir: &Path, limit: usize) -> Result<Vec<String>, String> {
    if !log_dir.exists() || limit == 0 {
        return Ok(Vec::new());
    }

    let files = list_log_files(log_dir, true);
    let mut collected_rev: Vec<String> = Vec::new();
    for (_, path) in files {
        if collected_rev.len() >= limit {
            break;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        for line in content.lines().rev() {
            if line.trim().is_empty() {
                continue;
            }
            collected_rev.push(line.to_string());
            if collected_rev.len() >= limit {
                break;
            }
        }
    }

    collected_rev.reverse();
    Ok(collected_rev)
}

/// Menghapus seluruh berkas `.log` di `log_dir`.
pub fn clear_logs_in_dir(log_dir: &Path) -> Result<usize, String> {
    if !log_dir.exists() {
        return Ok(0);
    }
    let mut removed = 0usize;
    for (_, path) in list_log_files(log_dir, false) {
        if fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

/// Memasang panic hook agar panic thread Rust ikut tercatat ke berkas log lokal sebelum berhenti.
pub fn install_panic_hook(log_dir: PathBuf) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic_info| {
        let now = Local::now();
        let date_str = now.format("%Y-%m-%d").to_string();
        let timestamp = now.to_rfc3339();
        let location = panic_info
            .location()
            .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let payload = if let Some(s) = panic_info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = panic_info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "Unknown panic payload".to_string()
        };

        let entry = DiagnosticLogInput {
            timestamp,
            level: "error".to_string(),
            source: "rust-panic".to_string(),
            message: format!("Rust panic at {}: {}", location, payload),
            stack: Some(format!("{:?}", std::backtrace::Backtrace::force_capture())),
            context: None,
            breadcrumbs: None,
        };
        let _ = append_entries_to_dir(
            &log_dir,
            &[entry],
            &date_str,
            MAX_LOG_FILE_BYTES,
            MAX_LOG_FILES,
        );
        previous(panic_info);
    }));
}

#[tauri::command]
pub fn append_diagnostic_logs(
    state: State<'_, LoggerState>,
    entries: Vec<DiagnosticLogInput>,
) -> Result<usize, String> {
    let _guard = state
        .write_lock
        .lock()
        .map_err(|_| "Gagal mengunci mutex logger".to_string())?;
    let date_str = Local::now().format("%Y-%m-%d").to_string();
    append_entries_to_dir(
        &state.log_dir,
        &entries,
        &date_str,
        MAX_LOG_FILE_BYTES,
        MAX_LOG_FILES,
    )
}

#[tauri::command]
pub fn read_recent_diagnostic_logs(
    state: State<'_, LoggerState>,
    limit: Option<usize>,
) -> Result<Vec<String>, String> {
    let _guard = state
        .write_lock
        .lock()
        .map_err(|_| "Gagal mengunci mutex logger".to_string())?;
    read_recent_logs_from_dir(&state.log_dir, limit.unwrap_or(120).min(1000))
}

#[tauri::command]
pub fn get_diagnostic_log_directory(state: State<'_, LoggerState>) -> Result<String, String> {
    ensure_log_dir(&state.log_dir)?;
    Ok(state.log_dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn open_diagnostic_log_folder(state: State<'_, LoggerState>) -> Result<(), String> {
    ensure_log_dir(&state.log_dir)?;
    crate::commands::open_directory_in_os(&state.log_dir)
}

#[tauri::command]
pub fn clear_diagnostic_logs(state: State<'_, LoggerState>) -> Result<usize, String> {
    let _guard = state
        .write_lock
        .lock()
        .map_err(|_| "Gagal mengunci mutex logger".to_string())?;
    clear_logs_in_dir(&state.log_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_log_dir(name: &str) -> PathBuf {
        let mut dir = std::env::temp_dir();
        let uniq = format!(
            "trawangan-logger-test-{}-{}",
            name,
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        dir.push(uniq);
        let _ = fs::create_dir_all(&dir);
        dir
    }

    fn sample_entry(msg: &str, with_stack: bool) -> DiagnosticLogInput {
        DiagnosticLogInput {
            timestamp: "2026-12-04T16:00:00+07:00".to_string(),
            level: "error".to_string(),
            source: "runtime".to_string(),
            message: msg.to_string(),
            stack: if with_stack {
                Some("Error: test\n  at foo (Chart.svelte:10)".to_string())
            } else {
                None
            },
            context: Some(json!({ "symbol": "BTCUSDT", "broker": "mt5" })),
            breadcrumbs: Some(vec!["click:.prot-badge-btn".to_string()]),
        }
    }

    #[test]
    fn test_format_and_append_then_read_recent_logs() {
        let dir = temp_log_dir("append-read");
        let entries = vec![
            sample_entry("Kesalahan pertama", false),
            sample_entry("Kesalahan kedua", true),
        ];

        let written = append_entries_to_dir(&dir, &entries, "2026-12-04", 1024 * 1024, 7).unwrap();
        assert_eq!(written, 2);

        let lines = read_recent_logs_from_dir(&dir, 50).unwrap();
        let joined = lines.join("\n");
        assert!(joined.contains("[ERROR] [runtime] Kesalahan pertama"));
        assert!(joined.contains("[ERROR] [runtime] Kesalahan kedua"));
        assert!(joined.contains("breadcrumbs:"));
        assert!(joined.contains("click:.prot-badge-btn"));
        assert!(joined.contains("at foo (Chart.svelte:10)"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_rotation_and_retention_pruning() {
        let dir = temp_log_dir("rotate-prune");
        for d in ["2026-12-01", "2026-12-02", "2026-12-03"] {
            let e = vec![sample_entry("lama", false)];
            append_entries_to_dir(&dir, &e, d, 1024 * 1024, 10).unwrap();
        }

        let e1 = vec![sample_entry("pesan panjang pertama untuk memicu rotasi", true)];
        append_entries_to_dir(&dir, &e1, "2026-12-04", 50, 3).unwrap();

        let e2 = vec![sample_entry("pesan setelah rotasi", false)];
        append_entries_to_dir(&dir, &e2, "2026-12-04", 50, 3).unwrap();

        let remaining: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter_map(|e| e.file_name().to_str().map(|s| s.to_string()))
            .collect();

        assert!(
            remaining.len() <= 3,
            "Jumlah berkas log tidak boleh melebihi retensi max_files=3, aktual: {:?}",
            remaining
        );
        assert!(remaining.iter().any(|n| n == "trawangan-2026-12-04.log"));

        let cleared = clear_logs_in_dir(&dir).unwrap();
        assert!(cleared >= 1);
        assert_eq!(read_recent_logs_from_dir(&dir, 50).unwrap().len(), 0);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_sanitize_log_text_redacts_telegram_bot_token() {
        let raw = "error sending request for url (https://api.telegram.org/bot123456:ABCdef_ghi-999/sendMessage)";
        assert_eq!(
            sanitize_log_text(raw),
            "error sending request for url (https://api.telegram.org/bot<REDACTED>/sendMessage)"
        );

        let unchanged = "error sending request for url (https://fapi.binance.com/fapi/v1/klines)";
        assert_eq!(sanitize_log_text(unchanged), unchanged);

        let entry = sample_entry(raw, false);
        let formatted = format_log_entry(&entry);
        assert!(formatted.contains("https://api.telegram.org/bot<REDACTED>/sendMessage"));
        assert!(!formatted.contains("123456:ABCdef_ghi-999"));
    }
}
