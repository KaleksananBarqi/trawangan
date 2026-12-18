//! Manajemen berkas konfigurasi (`mcp-config.json`) dan runtime (`mcp-runtime.json`)
//! untuk Local MCP Bridge dengan izin berkas privat (`0600` pada Unix).

use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

/// Port default loopback untuk Streamable HTTP Local MCP Bridge.
pub const DEFAULT_MCP_PORT: u16 = 47840;

/// Nama berkas konfigurasi persisten milik Rust Core (tidak diekspos ke ekspor workspace).
pub const MCP_CONFIG_FILENAME: &str = "mcp-config.json";

/// Nama berkas runtime sementara untuk penemuan port & token oleh `trawangan-mcp`.
pub const MCP_RUNTIME_FILENAME: &str = "mcp-runtime.json";

/// Konfigurasi persisten Local MCP Bridge.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConfig {
    pub enabled: bool,
    pub port: u16,
    pub token: String,
    /// Sakelar opt-in terpisah untuk mengizinkan tool mutasi workspace (Default OFF).
    #[serde(default)]
    pub allow_mutations: bool,
}

impl Default for McpConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            port: DEFAULT_MCP_PORT,
            token: String::new(),
            allow_mutations: false,
        }
    }
}

/// Informasi runtime yang ditulis hanya ketika server MCP sedang aktif.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpRuntimeInfo {
    pub port: u16,
    pub pid: u32,
    pub token: String,
}

/// Menghasilkan Bearer Token acak 256-bit (64 karakter heksadesimal).
pub fn generate_bearer_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes)
        .map_err(|e| format!("Gagal menghasilkan token acak kriptografis: {e}"))?;
    Ok(hex::encode(bytes))
}

/// Menulis struktur JSON ke disk dengan izin privat (`0600` di Unix).
pub fn write_private_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Gagal membuat direktori {}: {e}", parent.display()))?;
    }

    let payload = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Gagal melakukan serialisasi JSON MCP: {e}"))?;

    let mut opts = OpenOptions::new();
    opts.write(true).create(true).truncate(true);

    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }

    let mut file = opts
        .open(path)
        .map_err(|e| format!("Gagal membuka berkas {}: {e}", path.display()))?;

    file.write_all(payload.as_bytes())
        .and_then(|_| file.flush())
        .map_err(|e| format!("Gagal menulis berkas {}: {e}", path.display()))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o600);
        let _ = fs::set_permissions(path, perms);
    }

    Ok(())
}

/// Memuat konfigurasi MCP dari disk; membuat token awal jika belum ada.
pub fn load_or_init_config(app_data_dir: &Path) -> Result<McpConfig, String> {
    let path = app_data_dir.join(MCP_CONFIG_FILENAME);
    if path.exists() {
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("Gagal membaca {}: {e}", path.display()))?;
        let mut cfg: McpConfig = serde_json::from_str(&raw).unwrap_or_default();
        if cfg.port == 0 {
            cfg.port = DEFAULT_MCP_PORT;
        }
        if cfg.token.trim().len() < 32 {
            cfg.token = generate_bearer_token()?;
            save_config(app_data_dir, &cfg)?;
        }
        return Ok(cfg);
    }

    let cfg = McpConfig {
        enabled: false,
        port: DEFAULT_MCP_PORT,
        token: generate_bearer_token()?,
        allow_mutations: false,
    };
    save_config(app_data_dir, &cfg)?;
    Ok(cfg)
}

/// Menyimpan konfigurasi MCP ke `<app_data_dir>/mcp-config.json`.
pub fn save_config(app_data_dir: &Path, config: &McpConfig) -> Result<(), String> {
    let path = app_data_dir.join(MCP_CONFIG_FILENAME);
    write_private_json(&path, config)
}

/// Menulis `<app_data_dir>/mcp-runtime.json` saat server aktif.
pub fn write_runtime_file(app_data_dir: &Path, info: &McpRuntimeInfo) -> Result<(), String> {
    let path = app_data_dir.join(MCP_RUNTIME_FILENAME);
    write_private_json(&path, info)
}

/// Menghapus `<app_data_dir>/mcp-runtime.json` saat server berhenti atau aplikasi keluar.
pub fn remove_runtime_file(app_data_dir: &Path) {
    let path: PathBuf = app_data_dir.join(MCP_RUNTIME_FILENAME);
    if path.exists() {
        let _ = fs::remove_file(path);
    }
}
