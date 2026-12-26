// Modul Data Pasar (Market Data Service) untuk HTTP REST & Ingestion
use crate::db::Candle;
use reqwest::Client;
use serde_json::Value;

/// Urutan endpoint mirror publik resmi Binance Spot untuk fallback otomatis saat endpoint utama terblokir/timeout
pub const BINANCE_SPOT_MIRRORS: [&str; 5] = [
    "https://api.binance.com",
    "https://data-api.binance.vision",
    "https://api1.binance.com",
    "https://api2.binance.com",
    "https://api3.binance.com",
];

pub struct MarketService {
    client: Client,
}

impl MarketService {
    pub fn new() -> Self {
        Self {
            client: Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .user_agent("trawangan/0.15.0")
                .build()
                .unwrap_or_default(),
        }
    }

    /// Mengembalikan referensi shared reqwest::Client untuk reuse koneksi HTTP
    pub fn http_client(&self) -> &Client {
        &self.client
    }

    /// Mengambil data teks/JSON mentah dari URL eksternal via native reqwest (bebas CORS)
    pub async fn get(
        &self,
        url: &str,
        timeout_secs: Option<u64>,
    ) -> Result<String, String> {
        self.get_with_headers(url, None, timeout_secs).await
    }

    /// Mengirimkan HTTP GET dengan header kustom opsional via native reqwest (bebas CORS WebKitGTK)
    pub async fn get_with_headers(
        &self,
        url: &str,
        headers: Option<std::collections::HashMap<String, String>>,
        timeout_secs: Option<u64>,
    ) -> Result<String, String> {
        let mut req = self.client.get(url);
        if let Some(secs) = timeout_secs {
            req = req.timeout(std::time::Duration::from_secs(secs));
        }
        if let Some(hdrs) = headers {
            for (k, v) in hdrs {
                req = req.header(&k, &v);
            }
        }

        let res = req
            .send()
            .await
            .map_err(|e| format!("Gagal menghubungi endpoint: {}", e))?;

        let status = res.status();
        let text = res.text().await.unwrap_or_default();

        if !status.is_success() {
            let detail = if text.trim().is_empty() {
                status.canonical_reason().unwrap_or("").to_string()
            } else {
                text
            };
            return Err(format!(
                "Server mengembalikan status HTTP {}: {}",
                status.as_u16(),
                detail
            ));
        }

        Ok(text)
    }

    /// Helper internal untuk mengirim payload HTTP POST/PUT via native reqwest (bebas CORS)
    async fn send_with_body(
        &self,
        method: reqwest::Method,
        url: &str,
        body: &str,
        headers: Option<std::collections::HashMap<String, String>>,
        timeout_secs: Option<u64>,
    ) -> Result<String, String> {
        let mut req = self.client.request(method, url).body(body.to_string());
        if let Some(secs) = timeout_secs {
            req = req.timeout(std::time::Duration::from_secs(secs));
        }

        let mut has_content_type = false;
        if let Some(hdrs) = headers {
            for (k, v) in hdrs {
                if k.eq_ignore_ascii_case("content-type") {
                    has_content_type = true;
                }
                req = req.header(&k, &v);
            }
        }
        if !has_content_type {
            req = req.header("Content-Type", "application/json");
        }

        let res = req
            .send()
            .await
            .map_err(|e| format!("Gagal menghubungi endpoint: {}", e))?;

        let status = res.status();
        let text = res.text().await.unwrap_or_default();

        if !status.is_success() {
            let detail = if text.trim().is_empty() {
                status.canonical_reason().unwrap_or("").to_string()
            } else {
                text
            };
            return Err(format!(
                "Server mengembalikan status HTTP {}: {}",
                status.as_u16(),
                detail
            ));
        }

        Ok(text)
    }

    /// Mengirimkan payload HTTP POST (mis. Telegram Bot API / Discord Webhook) via native reqwest (bebas CORS)
    pub async fn post(
        &self,
        url: &str,
        body: &str,
        headers: Option<std::collections::HashMap<String, String>>,
        timeout_secs: Option<u64>,
    ) -> Result<String, String> {
        self.send_with_body(reqwest::Method::POST, url, body, headers, timeout_secs)
            .await
    }

    /// Mengirimkan payload HTTP PUT (mis. sinkronisasi alert ke Cloudflare Worker) via native reqwest (bebas CORS)
    pub async fn put(
        &self,
        url: &str,
        body: &str,
        headers: Option<std::collections::HashMap<String, String>>,
        timeout_secs: Option<u64>,
    ) -> Result<String, String> {
        self.send_with_body(reqwest::Method::PUT, url, body, headers, timeout_secs)
            .await
    }

    /// Ambil data candle historis dari Binance Public REST API dengan fallback mirror Spot resmi
    pub async fn fetch_binance_klines(
        &self,
        symbol: &str,
        interval: &str,
        limit: u32,
    ) -> Result<Vec<Candle>, String> {
        self.fetch_binance_klines_from_mirrors(symbol, interval, limit, &BINANCE_SPOT_MIRRORS)
            .await
    }

    /// Menarik klines Spot Binance dari daftar endpoint mirror secara berurutan hingga salah satu berhasil
    pub(crate) async fn fetch_binance_klines_from_mirrors(
        &self,
        symbol: &str,
        interval: &str,
        limit: u32,
        mirrors: &[&str],
    ) -> Result<Vec<Candle>, String> {
        if mirrors.is_empty() {
            return Err("Daftar endpoint mirror Binance Spot kosong".to_string());
        }

        let clean_symbol = symbol
            .split(':')
            .last()
            .unwrap_or(symbol)
            .replace('/', "")
            .replace('-', "")
            .to_uppercase();

        let lower_interval = interval.to_lowercase();
        let clean_interval: &str = match lower_interval.as_str() {
            "1" => "1m",
            "3" => "3m",
            "5" => "5m",
            "15" => "15m",
            "30" => "30m",
            "60" => "1h",
            "120" => "2h",
            "240" => "4h",
            "d" | "1d" => "1d",
            "w" | "1w" => "1w",
            "m" => "1M",
            "1m" => if interval == "1M" { "1M" } else { "1m" },
            _ => {
                if lower_interval.ends_with('d') || lower_interval.ends_with('w') {
                    // Binance memakai lowercase untuk d dan w
                    lower_interval.as_str()
                } else {
                    interval
                }
            }
        };

        let mut attempts: Vec<String> = Vec::with_capacity(mirrors.len());
        for raw_base in mirrors {
            let base = raw_base.trim_end_matches('/');
            let url = format!(
                "{}/api/v3/klines?symbol={}&interval={}&limit={}",
                base, clean_symbol, clean_interval, limit
            );

            match self.fetch_binance_klines_from_url(&url).await {
                Ok(candles) => return Ok(candles),
                Err(err) => attempts.push(format!("{} -> {}", base, err)),
            }
        }

        Err(format!(
            "Semua endpoint mirror Binance Spot gagal untuk {}: {}",
            clean_symbol,
            attempts.join("; ")
        ))
    }

    async fn fetch_binance_klines_from_url(&self, url: &str) -> Result<Vec<Candle>, String> {
        let res = self
            .client
            .get(url)
            .send()
            .await
            .map_err(|e| format!("Gagal menghubungi endpoint: {}", e))?;

        if !res.status().is_success() {
            return Err(format!("HTTP {}", res.status()));
        }

        let raw_klines: Value = res
            .json()
            .await
            .map_err(|e| format!("JSON respon tidak valid: {}", e))?;

        let kline_array = raw_klines
            .as_array()
            .ok_or_else(|| "Format respon Binance bukan array klines".to_string())?;

        let mut candles = Vec::with_capacity(kline_array.len());
        for item in kline_array {
            if let Some(arr) = item.as_array() {
                if arr.len() >= 6 {
                    let time = arr[0].as_i64().unwrap_or(0);
                    let open = arr[1].as_str().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
                    let high = arr[2].as_str().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
                    let low = arr[3].as_str().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
                    let close = arr[4].as_str().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
                    let volume = arr[5].as_str().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);

                    candles.push(Candle {
                        time,
                        open,
                        high,
                        low,
                        close,
                        volume,
                    });
                }
            }
        }

        Ok(candles)
    }

    /// Ambil candle dari endpoint kustom yang ditentukan pengguna
    pub async fn fetch_custom_klines(
        &self,
        base_url: &str,
        symbol: &str,
        interval: &str,
        limit: u32,
    ) -> Result<Vec<Candle>, String> {
        let url = if base_url.contains('?') {
            format!("{}&symbol={}&interval={}&limit={}", base_url, symbol, interval, limit)
        } else {
            format!("{}/klines?symbol={}&interval={}&limit={}", base_url.trim_end_matches('/'), symbol, interval, limit)
        };

        let res = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("Gagal menghubungi Custom REST endpoint: {}", e))?;

        let raw: Value = res
            .json()
            .await
            .map_err(|e| format!("Gagal membaca JSON dari Custom endpoint: {}", e))?;

        // Dukung baik format array of arrays [[time, o, h, l, c, v]] atau array of objects [{time, open, ...}]
        let mut candles = Vec::new();
        if let Some(arr) = raw.as_array() {
            for item in arr {
                if let Some(sub_arr) = item.as_array() {
                    if sub_arr.len() >= 6 {
                        candles.push(Candle {
                            time: sub_arr[0].as_i64().unwrap_or(0),
                            open: sub_arr[1].as_f64().or_else(|| sub_arr[1].as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0),
                            high: sub_arr[2].as_f64().or_else(|| sub_arr[2].as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0),
                            low: sub_arr[3].as_f64().or_else(|| sub_arr[3].as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0),
                            close: sub_arr[4].as_f64().or_else(|| sub_arr[4].as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0),
                            volume: sub_arr[5].as_f64().or_else(|| sub_arr[5].as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0),
                        });
                    }
                } else if let Some(obj) = item.as_object() {
                    let time = obj.get("time").or_else(|| obj.get("timestamp")).and_then(|v| v.as_i64()).unwrap_or(0);
                    let open = obj.get("open").and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0.0);
                    let high = obj.get("high").and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0.0);
                    let low = obj.get("low").and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0.0);
                    let close = obj.get("close").and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0.0);
                    let volume = obj.get("volume").and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0.0);

                    candles.push(Candle {
                        time,
                        open,
                        high,
                        low,
                        close,
                        volume,
                    });
                }
            }
        }

        Ok(candles)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_mock_http_server(
        responses: Vec<(&'static str, &'static str)>,
    ) -> (String, tokio::task::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let base_url = format!("http://{}", addr);

        let handle = tokio::spawn(async move {
            let mut recorded_paths = Vec::new();
            for (status_line, body) in responses {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buf = [0u8; 2048];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                let req_str = String::from_utf8_lossy(&buf[..n]);
                let first_line = req_str.lines().next().unwrap_or("");
                let path = first_line.split_whitespace().nth(1).unwrap_or("").to_string();
                recorded_paths.push(path);

                let http_resp = format!(
                    "HTTP/1.1 {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    status_line,
                    body.len(),
                    body
                );
                let _ = socket.write_all(http_resp.as_bytes()).await;
                let _ = socket.shutdown().await;
            }
            recorded_paths
        });

        (base_url, handle)
    }

    #[test]
    fn test_binance_spot_mirrors_order() {
        assert_eq!(
            BINANCE_SPOT_MIRRORS,
            [
                "https://api.binance.com",
                "https://data-api.binance.vision",
                "https://api1.binance.com",
                "https://api2.binance.com",
                "https://api3.binance.com",
            ]
        );
    }

    #[tokio::test]
    async fn test_fetch_binance_klines_mirror_fallback_succeeds() {
        let (fail_url, fail_handle) =
            spawn_mock_http_server(vec![("451 Unavailable For Legal Reasons", "{\"msg\":\"restricted\"}")]).await;
        let kline_json = r#"[[1700000000000,"91000.5","91500.0","90800.0","91250.25","42.5"]]"#;
        let (ok_url, ok_handle) = spawn_mock_http_server(vec![("200 OK", kline_json)]).await;

        let service = MarketService::new();
        let mirrors = [fail_url.as_str(), ok_url.as_str()];
        let candles = service
            .fetch_binance_klines_from_mirrors("BTC/USDT", "15", 2, &mirrors)
            .await
            .expect("Fallback ke mirror kedua harus berhasil");

        assert_eq!(candles.len(), 1);
        assert_eq!(candles[0].time, 1700000000000);
        assert!((candles[0].open - 91000.5).abs() < f64::EPSILON);
        assert!((candles[0].close - 91250.25).abs() < f64::EPSILON);
        assert!((candles[0].volume - 42.5).abs() < f64::EPSILON);

        let fail_paths = fail_handle.await.unwrap();
        let ok_paths = ok_handle.await.unwrap();
        assert_eq!(fail_paths, vec!["/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=2"]);
        assert_eq!(ok_paths, vec!["/api/v3/klines?symbol=BTCUSDT&interval=15m&limit=2"]);
    }

    #[tokio::test]
    async fn test_fetch_binance_klines_all_mirrors_fail_loud() {
        let (m1_url, m1_handle) =
            spawn_mock_http_server(vec![("502 Bad Gateway", "bad gateway")]).await;
        let (m2_url, m2_handle) =
            spawn_mock_http_server(vec![("200 OK", "{\"code\":-1121,\"msg\":\"Invalid\"}")]).await;

        // Ambil port tertutup untuk mensimulasikan kegagalan jaringan
        let closed_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let closed_url = format!("http://{}", closed_listener.local_addr().unwrap());
        drop(closed_listener);

        let service = MarketService::new();
        let mirrors = [m1_url.as_str(), m2_url.as_str(), closed_url.as_str()];
        let err = service
            .fetch_binance_klines_from_mirrors("BTCUSDT", "1h", 10, &mirrors)
            .await
            .expect_err("Harus gagal eksplisit saat semua mirror gagal");

        assert!(err.contains(&m1_url), "Error harus merangkum mirror 1: {}", err);
        assert!(err.contains(&m2_url), "Error harus merangkum mirror 2: {}", err);
        assert!(err.contains(&closed_url), "Error harus merangkum mirror 3: {}", err);

        m1_handle.await.unwrap();
        m2_handle.await.unwrap();
    }
}
