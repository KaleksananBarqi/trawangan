//! Utilitas brankas kriptografi lokal berbasis AEAD (`ChaCha20-Poly1305`)
//! untuk menyimpan kredensial rahasia (mis. API key LLM `Rembug`) secara aman di disk.
//!
//! Master key acak 256-bit dibuat sekali menggunakan `getrandom` dan disimpan di
//! `<app_data_dir>/.vault-key` dengan izin berkas `0600` (khusus pemilik).
//! Dirancang terpisah agar dapat dipakai bersama `broker_bridge` ke depannya.

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chacha20poly1305::{
    aead::{Aead, KeyInit},
    ChaCha20Poly1305, Nonce,
};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Nama berkas master key lokal di dalam `app_data_dir`.
pub const VAULT_KEY_FILENAME: &str = ".vault-key";

/// Awalan versi format ciphertext AEAD.
const SEAL_V3_PREFIX: &str = "v3:";

/// Mengembalikan path lengkap berkas `.vault-key`.
pub fn vault_key_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(VAULT_KEY_FILENAME)
}

/// Menetapkan izin berkas `0600` pada platform Unix agar hanya pemilik yang dapat membaca.
fn restrict_file_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o600);
            let _ = fs::set_permissions(path, perms);
        }
    }
    #[cfg(not(unix))]
    let _ = path;
}

/// Memuat master key 256-bit dari `.vault-key` atau membuat kunci baru jika belum ada.
pub fn load_or_create_master_key(app_data_dir: &Path) -> Result<[u8; 32], String> {
    if !app_data_dir.exists() {
        fs::create_dir_all(app_data_dir)
            .map_err(|e| format!("Gagal membuat direktori vault lokal: {e}"))?;
    }

    let key_path = vault_key_path(app_data_dir);
    if key_path.exists() {
        let raw = fs::read_to_string(&key_path)
            .map_err(|e| format!("Gagal membaca master key lokal: {e}"))?;
        let trimmed = raw.trim();
        let bytes = hex::decode(trimmed)
            .map_err(|e| format!("Format master key lokal tidak valid: {e}"))?;
        if bytes.len() != 32 {
            return Err("Panjang master key lokal tidak sesuai (harus 32 byte).".to_string());
        }
        let mut key = [0u8; 32];
        key.copy_from_slice(&bytes);
        restrict_file_permissions(&key_path);
        return Ok(key);
    }

    let mut key = [0u8; 32];
    getrandom::getrandom(&mut key)
        .map_err(|e| format!("Gagal menghasilkan entropi master key: {e}"))?;

    let mut file = fs::File::create(&key_path)
        .map_err(|e| format!("Gagal membuat berkas master key lokal: {e}"))?;
    file.write_all(hex::encode(key).as_bytes())
        .map_err(|e| format!("Gagal menulis master key lokal: {e}"))?;
    file.flush()
        .map_err(|e| format!("Gagal melakukan flush master key lokal: {e}"))?;
    drop(file);
    restrict_file_permissions(&key_path);

    Ok(key)
}

/// Mengenkripsi string rahasia dengan `ChaCha20-Poly1305` dan nonce CSPRNG 12 byte per record.
/// Format keluaran: `v3:<nonce_hex>:<ciphertext_b64>`.
pub fn seal_aead(key: &[u8; 32], plain: &str) -> Result<String, String> {
    if plain.is_empty() {
        return Ok(String::new());
    }
    let cipher = ChaCha20Poly1305::new(key.into());
    let mut nonce_bytes = [0u8; 12];
    getrandom::getrandom(&mut nonce_bytes)
        .map_err(|e| format!("Gagal menghasilkan nonce acak: {e}"))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|e| format!("Gagal mengenkripsi rahasia lokal: {e}"))?;
    Ok(format!(
        "{SEAL_V3_PREFIX}{}:{}",
        hex::encode(nonce_bytes),
        BASE64.encode(ct)
    ))
}

/// Mendekripsi string hasil `seal_aead`. Mengembalikan error eksplisit bila ciphertext dimanipulasi.
pub fn open_aead(key: &[u8; 32], encoded: &str) -> Result<String, String> {
    if encoded.is_empty() {
        return Ok(String::new());
    }
    let rest = encoded
        .strip_prefix(SEAL_V3_PREFIX)
        .ok_or_else(|| "Format ciphertext rahasia tidak dikenali (wajib v3).".to_string())?;
    let (nonce_hex, b64) = rest
        .split_once(':')
        .ok_or_else(|| "Struktur ciphertext v3 tidak valid.".to_string())?;
    let nonce_bytes =
        hex::decode(nonce_hex).map_err(|e| format!("Nonce hex tidak valid: {e}"))?;
    if nonce_bytes.len() != 12 {
        return Err("Panjang nonce AEAD harus 12 byte.".to_string());
    }
    let ct = BASE64
        .decode(b64)
        .map_err(|e| format!("Payload ciphertext base64 tidak valid: {e}"))?;
    let cipher = ChaCha20Poly1305::new(key.into());
    let nonce = Nonce::from_slice(&nonce_bytes);
    let plain = cipher
        .decrypt(nonce, ct.as_ref())
        .map_err(|_| "Dekripsi gagal: kunci tidak cocok atau data telah dimanipulasi.".to_string())?;
    String::from_utf8(plain).map_err(|e| format!("Hasil dekripsi bukan UTF-8 valid: {e}"))
}

/// Helper praktis: mengenkripsi string rahasia langsung memakai keyfile di `app_data_dir`.
pub fn seal_secret_in_dir(app_data_dir: &Path, plain: &str) -> Result<String, String> {
    if plain.is_empty() {
        return Ok(String::new());
    }
    let key = load_or_create_master_key(app_data_dir)?;
    seal_aead(&key, plain)
}

/// Helper praktis: mendekripsi string rahasia langsung memakai keyfile di `app_data_dir`.
pub fn open_secret_in_dir(app_data_dir: &Path, encoded: &str) -> Result<String, String> {
    if encoded.is_empty() {
        return Ok(String::new());
    }
    let key = load_or_create_master_key(app_data_dir)?;
    open_aead(&key, encoded)
}

/// Menunjukkan apakah payload sudah memakai format AEAD `v3:` terbaru (atau kosong).
pub fn is_aead_sealed(encoded: &str) -> bool {
    encoded.is_empty() || encoded.starts_with(SEAL_V3_PREFIX)
}

/// Menurunkan kunci legacy `broker_bridge` (hanya untuk dekripsi migrasi mundur).
fn derive_legacy_xor_key() -> [u8; 32] {
    let host_hint = std::env::var("HOSTNAME")
        .or_else(|_| std::env::var("COMPUTERNAME"))
        .unwrap_or_else(|_| "trawangan_local_host".to_string());
    let user_hint = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "trader".to_string());
    let mut hasher = Sha256::new();
    hasher.update(b"trawangan_vault_v1::");
    hasher.update(host_hint.as_bytes());
    hasher.update(b"::");
    hasher.update(user_hint.as_bytes());
    let digest = hasher.finalize();
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest);
    key
}

fn xor_sha256_legacy_stream(key: &[u8; 32], nonce: Option<&[u8]>, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    for (idx, b) in data.iter().enumerate() {
        let mut block_hasher = Sha256::new();
        block_hasher.update(key);
        if let Some(n) = nonce {
            block_hasher.update(n);
        }
        block_hasher.update((idx as u64).to_le_bytes());
        let stream_byte = block_hasher.finalize()[0];
        out.push(b ^ stream_byte);
    }
    out
}

/// Dekoder privat format legacy `broker_bridge` (`v2:<nonce>:<b64>` maupun raw base64 `v1`).
fn open_legacy_xor_secret(encoded: &str) -> Result<String, String> {
    let key = derive_legacy_xor_key();
    if let Some(rest) = encoded.strip_prefix("v2:") {
        let (nonce_hex, b64) = rest
            .split_once(':')
            .ok_or_else(|| "Struktur ciphertext legacy v2 tidak valid.".to_string())?;
        let nonce = hex::decode(nonce_hex)
            .map_err(|e| format!("Nonce legacy v2 tidak valid: {e}"))?;
        let cipher = BASE64
            .decode(b64)
            .map_err(|e| format!("Payload legacy v2 tidak valid: {e}"))?;
        let out = xor_sha256_legacy_stream(&key, Some(&nonce), &cipher);
        return String::from_utf8(out)
            .map_err(|e| format!("Hasil dekripsi legacy v2 bukan UTF-8: {e}"));
    }

    // Kompatibilitas mundur format v1 (raw base64 tanpa nonce)
    let cipher = BASE64
        .decode(encoded)
        .map_err(|e| format!("Payload legacy v1 tidak valid: {e}"))?;
    let out = xor_sha256_legacy_stream(&key, None, &cipher);
    String::from_utf8(out).map_err(|e| format!("Hasil dekripsi legacy v1 bukan UTF-8: {e}"))
}

/// Membuka secret dengan format AEAD `v3:` sebagai prioritas utama, lalu fallback transparan
/// ke dekoder legacy XOR-SHA256 (`v2:`/raw `v1`) agar kredensial broker lama tetap terbaca.
pub fn open_secret_with_legacy_fallback(
    app_data_dir: &Path,
    encoded: &str,
) -> Result<String, String> {
    if encoded.is_empty() {
        return Ok(String::new());
    }
    if encoded.starts_with(SEAL_V3_PREFIX) {
        return open_secret_in_dir(app_data_dir, encoded);
    }
    open_legacy_xor_secret(encoded)
}

/// Menyamarkan API key agar aman dikirim ke WebView (mis. `sk-••••abcd`).
pub fn mask_api_key(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 8 {
        return "••••".to_string();
    }
    let prefix: String = chars.iter().take(3).collect();
    let suffix: String = chars.iter().skip(chars.len() - 4).collect();
    format!("{prefix}••••{suffix}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_aead_round_trip_and_unique_nonces() {
        let mut key = [0u8; 32];
        getrandom::getrandom(&mut key).unwrap();

        let plain = "sk-test-1234567890-abcdef";
        let ct1 = seal_aead(&key, plain).unwrap();
        let ct2 = seal_aead(&key, plain).unwrap();

        assert!(ct1.starts_with(SEAL_V3_PREFIX));
        assert_ne!(ct1, ct2, "Setiap enkripsi wajib memakai nonce acak baru");
        assert_eq!(open_aead(&key, &ct1).unwrap(), plain);
        assert_eq!(open_aead(&key, &ct2).unwrap(), plain);
    }

    #[test]
    fn test_aead_detects_tampering_and_wrong_key() {
        let mut key1 = [0u8; 32];
        let mut key2 = [0u8; 32];
        getrandom::getrandom(&mut key1).unwrap();
        getrandom::getrandom(&mut key2).unwrap();

        let sealed = seal_aead(&key1, "rahasia-sangat-penting").unwrap();
        assert!(open_aead(&key2, &sealed).is_err());

        // Manipulasi satu karakter pada ciphertext base64
        let mut tampered = sealed.clone();
        let last = tampered.pop().unwrap();
        tampered.push(if last == 'A' { 'B' } else { 'A' });
        assert!(open_aead(&key1, &tampered).is_err());
    }

    #[test]
    fn test_keyfile_creation_persistence_and_permissions() {
        let temp_dir = std::env::temp_dir().join(format!(
            "trawangan_vault_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        let k1 = load_or_create_master_key(&temp_dir).unwrap();
        let k2 = load_or_create_master_key(&temp_dir).unwrap();
        assert_eq!(k1, k2);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(vault_key_path(&temp_dir))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        let sealed = seal_secret_in_dir(&temp_dir, "sk-proj-9999").unwrap();
        assert_eq!(open_secret_in_dir(&temp_dir, &sealed).unwrap(), "sk-proj-9999");

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_mask_api_key() {
        assert_eq!(mask_api_key(""), "");
        assert_eq!(mask_api_key("short"), "••••");
        assert_eq!(mask_api_key("sk-1234567890abcd"), "sk-••••abcd");
    }

    #[test]
    fn test_legacy_v1_and_v2_fallback_plus_v3_aead_detection() {
        let temp_dir = std::env::temp_dir().join(format!(
            "trawangan_vault_legacy_test_{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(1)
        ));

        let plain = "legacy-broker-secret-42";
        let legacy_key = derive_legacy_xor_key();

        // Format legacy v1 (raw base64 tanpa nonce)
        let v1_bytes = xor_sha256_legacy_stream(&legacy_key, None, plain.as_bytes());
        let v1_encoded = BASE64.encode(v1_bytes);
        assert!(!is_aead_sealed(&v1_encoded));
        assert_eq!(
            open_secret_with_legacy_fallback(&temp_dir, &v1_encoded).unwrap(),
            plain
        );

        // Format legacy v2 (dengan nonce hex 16 byte)
        let nonce = [7u8; 16];
        let v2_bytes = xor_sha256_legacy_stream(&legacy_key, Some(&nonce), plain.as_bytes());
        let v2_encoded = format!("v2:{}:{}", hex::encode(nonce), BASE64.encode(v2_bytes));
        assert!(!is_aead_sealed(&v2_encoded));
        assert_eq!(
            open_secret_with_legacy_fallback(&temp_dir, &v2_encoded).unwrap(),
            plain
        );

        // Format AEAD v3 (terbaru)
        let v3_encoded = seal_secret_in_dir(&temp_dir, plain).unwrap();
        assert!(is_aead_sealed(&v3_encoded));
        assert_eq!(
            open_secret_with_legacy_fallback(&temp_dir, &v3_encoded).unwrap(),
            plain
        );

        // Pastikan ciphertext v3 yang dirusak tetap ditolak dan tidak jatuh ke legacy decoder
        let mut tampered = v3_encoded;
        let last = tampered.pop().unwrap();
        tampered.push(if last == 'A' { 'B' } else { 'A' });
        assert!(open_secret_with_legacy_fallback(&temp_dir, &tampered).is_err());

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
