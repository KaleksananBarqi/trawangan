// Modul data feed historis & tick Dukascopy (.bi5 LZMA1 big-endian)
use crate::db::{cache_candles, get_cached_candles, Candle};
use chrono::{DateTime, Datelike, Duration, NaiveDate, TimeZone, Timelike, Utc};
use reqwest::Client;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Cursor;
use std::sync::Mutex;

const DUKASCOPY_BASE_URL: &str = "https://datafeed.dukascopy.com/datafeed";
const CANDLE_RECORD_BYTES: usize = 24;
const TICK_RECORD_BYTES: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DukascopyFeedKind {
    TicksHourly,
    CandlesMin1,
    CandlesHour1,
    CandlesDay1,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DukascopyTick {
    pub time_ms: i64,
    pub ask: f64,
    pub bid: f64,
    pub ask_volume: f64,
    pub bid_volume: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DukascopyBaseTier {
    Min1,
    Hour1,
    Day1,
}

/// Menormalkan input simbol menuju kode instrumen kanonikal Dukascopy (mis. `dukascopy:EUR/USD` -> `EURUSD`).
pub fn normalize_dukascopy_symbol(raw: &str) -> String {
    let stripped = raw
        .split(':')
        .last()
        .unwrap_or(raw)
        .trim()
        .replace(['/', '-', '_', ' '], "")
        .to_uppercase();

    match stripped.as_str() {
        "WTI" | "USOIL" | "CL" => "LIGHTCMDUSD".to_string(),
        "BRENT" | "UKOIL" | "BZ" => "BRENTCMDUSD".to_string(),
        "GOLD" | "XAU" => "XAUUSD".to_string(),
        "SILVER" | "XAG" => "XAGUSD".to_string(),
        _ => stripped,
    }
}

/// Menentukan faktor pembagi integer harga (point scale) Dukascopy per instrumen.
/// Pair JPY dan logam mulia (XAU/XAG) memakai skala 1000, sedangkan FX 5-digit memakai 100000.
pub fn dukascopy_point_scale(symbol: &str) -> f64 {
    let clean = normalize_dukascopy_symbol(symbol);
    if clean.contains("JPY")
        || clean.starts_with("XAU")
        || clean.starts_with("XAG")
        || clean.ends_with("CMDUSD")
    {
        1_000.0
    } else {
        100_000.0
    }
}

/// Membangun URL feed `.bi5` Dukascopy dengan bulan 0-indexed (`00` untuk Januari s/d `11` untuk Desember).
pub fn build_dukascopy_feed_url(
    symbol: &str,
    kind: DukascopyFeedKind,
    year: i32,
    month1: u32,
    day: u32,
    hour: u32,
) -> Result<String, String> {
    let clean = normalize_dukascopy_symbol(symbol);
    if clean.is_empty() {
        return Err("Simbol Dukascopy tidak boleh kosong".to_string());
    }
    if !(1..=12).contains(&month1) {
        return Err(format!("Bulan tidak valid: {}", month1));
    }
    if !(1..=31).contains(&day) {
        return Err(format!("Tanggal tidak valid: {}", day));
    }
    if hour > 23 {
        return Err(format!("Jam tidak valid: {}", hour));
    }

    let month0 = month1 - 1;
    let url = match kind {
        DukascopyFeedKind::TicksHourly => format!(
            "{}/{}/{:04}/{:02}/{:02}/{:02}h_ticks.bi5",
            DUKASCOPY_BASE_URL, clean, year, month0, day, hour
        ),
        DukascopyFeedKind::CandlesMin1 => format!(
            "{}/{}/{:04}/{:02}/{:02}/BID_candles_min_1.bi5",
            DUKASCOPY_BASE_URL, clean, year, month0, day
        ),
        DukascopyFeedKind::CandlesHour1 => format!(
            "{}/{}/{:04}/{:02}/BID_candles_hour_1.bi5",
            DUKASCOPY_BASE_URL, clean, year, month0
        ),
        DukascopyFeedKind::CandlesDay1 => format!(
            "{}/{}/{:04}/BID_candles_day_1.bi5",
            DUKASCOPY_BASE_URL, clean, year
        ),
    };
    Ok(url)
}

/// Mendekompresi buffer biner `.bi5` berformat LZMA1 (LZMA-Alone).
/// Mengembalikan vektor kosong apabila payload Dukascopy 0 byte (mis. akhir pekan/tanpa transaksi).
pub fn decompress_bi5(compressed: &[u8]) -> Result<Vec<u8>, String> {
    if compressed.is_empty() {
        return Ok(Vec::new());
    }
    let mut reader = Cursor::new(compressed);
    let mut output = Vec::new();
    lzma_rs::lzma_decompress(&mut reader, &mut output)
        .map_err(|e| format!("Gagal mendekompresi payload LZMA .bi5: {}", e))?;
    Ok(output)
}

/// Mengurai record biner candle 24-byte big-endian (`time_sec, open, close, low, high, volume`).
pub fn parse_bi5_candles(
    raw: &[u8],
    base_epoch_sec: i64,
    point_scale: f64,
) -> Result<Vec<Candle>, String> {
    if raw.is_empty() {
        return Ok(Vec::new());
    }
    if point_scale <= 0.0 || !point_scale.is_finite() {
        return Err("point_scale tidak valid".to_string());
    }

    let mut candles = Vec::with_capacity(raw.len() / CANDLE_RECORD_BYTES);
    for chunk in raw.chunks_exact(CANDLE_RECORD_BYTES) {
        let time_offset_sec = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]) as i64;
        let open_raw = u32::from_be_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        let close_raw = u32::from_be_bytes([chunk[8], chunk[9], chunk[10], chunk[11]]);
        let low_raw = u32::from_be_bytes([chunk[12], chunk[13], chunk[14], chunk[15]]);
        let high_raw = u32::from_be_bytes([chunk[16], chunk[17], chunk[18], chunk[19]]);
        let vol_raw = f32::from_be_bytes([chunk[20], chunk[21], chunk[22], chunk[23]]) as f64;

        if open_raw == 0 && close_raw == 0 && high_raw == 0 && low_raw == 0 {
            continue;
        }

        let open = (open_raw as f64) / point_scale;
        let close = (close_raw as f64) / point_scale;
        let low = (low_raw as f64) / point_scale;
        let high = (high_raw as f64) / point_scale;
        let volume = if vol_raw.is_finite() && vol_raw >= 0.0 {
            vol_raw
        } else {
            0.0
        };

        candles.push(Candle {
            time: (base_epoch_sec + time_offset_sec) * 1000,
            open,
            high,
            low,
            close,
            volume,
        });
    }

    Ok(candles)
}

/// Mengurai record biner tick 20-byte big-endian (`ms_offset, ask, bid, ask_vol, bid_vol`).
pub fn parse_bi5_ticks(
    raw: &[u8],
    base_hour_epoch_ms: i64,
    point_scale: f64,
) -> Result<Vec<DukascopyTick>, String> {
    if raw.is_empty() {
        return Ok(Vec::new());
    }
    if point_scale <= 0.0 || !point_scale.is_finite() {
        return Err("point_scale tidak valid".to_string());
    }

    let mut ticks = Vec::with_capacity(raw.len() / TICK_RECORD_BYTES);
    for chunk in raw.chunks_exact(TICK_RECORD_BYTES) {
        let ms_offset = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]) as i64;
        let ask_raw = u32::from_be_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        let bid_raw = u32::from_be_bytes([chunk[8], chunk[9], chunk[10], chunk[11]]);
        let ask_vol = f32::from_be_bytes([chunk[12], chunk[13], chunk[14], chunk[15]]) as f64;
        let bid_vol = f32::from_be_bytes([chunk[16], chunk[17], chunk[18], chunk[19]]) as f64;

        if bid_raw == 0 && ask_raw == 0 {
            continue;
        }

        ticks.push(DukascopyTick {
            time_ms: base_hour_epoch_ms + ms_offset,
            ask: (ask_raw as f64) / point_scale,
            bid: (bid_raw as f64) / point_scale,
            ask_volume: if ask_vol.is_finite() && ask_vol >= 0.0 {
                ask_vol
            } else {
                0.0
            },
            bid_volume: if bid_vol.is_finite() && bid_vol >= 0.0 {
                bid_vol
            } else {
                0.0
            },
        });
    }

    Ok(ticks)
}

/// Mengagregasi tick BID menjadi bar OHLCV berdasarkan ukuran bucket `interval_ms`.
pub fn aggregate_ticks_to_candles(ticks: &[DukascopyTick], interval_ms: i64) -> Vec<Candle> {
    if ticks.is_empty() || interval_ms <= 0 {
        return Vec::new();
    }

    let mut buckets: BTreeMap<i64, Candle> = BTreeMap::new();
    for tick in ticks {
        if tick.bid <= 0.0 || !tick.bid.is_finite() {
            continue;
        }
        let bucket_time = (tick.time_ms / interval_ms) * interval_ms;
        buckets
            .entry(bucket_time)
            .and_modify(|c| {
                if tick.bid > c.high {
                    c.high = tick.bid;
                }
                if tick.bid < c.low {
                    c.low = tick.bid;
                }
                c.close = tick.bid;
                c.volume += tick.bid_volume;
            })
            .or_insert(Candle {
                time: bucket_time,
                open: tick.bid,
                high: tick.bid,
                low: tick.bid,
                close: tick.bid,
                volume: tick.bid_volume,
            });
    }

    buckets.into_values().collect()
}

/// Memetakan string timeframe ke tier feed dasar Dukascopy dan durasi bucket target (ms).
pub fn resolve_dukascopy_timeframe(timeframe: &str) -> (DukascopyBaseTier, &'static str, i64) {
    let trimmed = timeframe.trim();
    if trimmed == "1M" {
        return (DukascopyBaseTier::Day1, "1d", 30 * 86_400_000);
    }
    let lower = trimmed.to_lowercase();
    match lower.as_str() {
        "1" | "1m" => (DukascopyBaseTier::Min1, "1m", 60_000),
        "3" | "3m" => (DukascopyBaseTier::Min1, "1m", 180_000),
        "5" | "5m" => (DukascopyBaseTier::Min1, "1m", 300_000),
        "15" | "15m" => (DukascopyBaseTier::Min1, "1m", 900_000),
        "30" | "30m" => (DukascopyBaseTier::Min1, "1m", 1_800_000),
        "60" | "1h" | "h" => (DukascopyBaseTier::Hour1, "1h", 3_600_000),
        "120" | "2h" => (DukascopyBaseTier::Hour1, "1h", 7_200_000),
        "240" | "4h" => (DukascopyBaseTier::Hour1, "1h", 14_400_000),
        "1d" | "d" => (DukascopyBaseTier::Day1, "1d", 86_400_000),
        "1w" | "w" => (DukascopyBaseTier::Day1, "1d", 7 * 86_400_000),
        _ => (DukascopyBaseTier::Hour1, "1h", 3_600_000),
    }
}

/// Melakukan resampling bar dasar menuju bucket interval target secara kronologis ascending.
pub fn resample_dukascopy_candles(candles: &[Candle], target_ms: i64, is_monthly: bool) -> Vec<Candle> {
    if candles.is_empty() {
        return Vec::new();
    }

    let mut buckets: BTreeMap<i64, Candle> = BTreeMap::new();
    for c in candles {
        let bucket_time = if is_monthly {
            if let Some(dt) = DateTime::from_timestamp_millis(c.time) {
                Utc.with_ymd_and_hms(dt.year(), dt.month(), 1, 0, 0, 0)
                    .single()
                    .map(|d| d.timestamp_millis())
                    .unwrap_or(c.time)
            } else {
                c.time
            }
        } else if target_ms > 0 {
            // Untuk mingguan (7 hari), sejajarkan bucket ke hari Senin 00:00 UTC
            if target_ms == 7 * 86_400_000 {
                if let Some(dt) = DateTime::from_timestamp_millis(c.time) {
                    let days_from_mon = dt.weekday().num_days_from_monday() as i64;
                    let day_start = Utc
                        .with_ymd_and_hms(dt.year(), dt.month(), dt.day(), 0, 0, 0)
                        .single()
                        .map(|d| d.timestamp_millis())
                        .unwrap_or(c.time);
                    day_start - days_from_mon * 86_400_000
                } else {
                    (c.time / target_ms) * target_ms
                }
            } else {
                (c.time / target_ms) * target_ms
            }
        } else {
            c.time
        };

        buckets
            .entry(bucket_time)
            .and_modify(|acc| {
                if c.high > acc.high {
                    acc.high = c.high;
                }
                if c.low < acc.low {
                    acc.low = c.low;
                }
                acc.close = c.close;
                acc.volume += c.volume;
            })
            .or_insert(Candle {
                time: bucket_time,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close,
                volume: c.volume,
            });
    }

    buckets.into_values().collect()
}

fn cache_symbol_key(clean_symbol: &str) -> String {
    format!("dukascopy:{}", clean_symbol)
}

async fn download_bi5_bytes(client: &Client, url: &str) -> Result<Vec<u8>, String> {
    let res = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Gagal menghubungi Dukascopy ({}): {}", url, e))?;

    if res.status() == reqwest::StatusCode::NOT_FOUND {
        // File jam/hari tanpa perdagangan atau libur mengembalikan 404 pada feed statis Dukascopy
        return Ok(Vec::new());
    }
    if !res.status().is_success() {
        return Err(format!("HTTP {} saat mengambil {}", res.status(), url));
    }

    let bytes = res
        .bytes()
        .await
        .map_err(|e| format!("Gagal membaca body .bi5 ({}): {}", url, e))?;
    Ok(bytes.to_vec())
}

fn utc_day_start_sec(date: NaiveDate) -> i64 {
    date.and_hms_opt(0, 0, 0)
        .map(|dt| Utc.from_utc_datetime(&dt).timestamp())
        .unwrap_or(0)
}

fn store_completed_candles_in_db(
    db_conn: Option<&Mutex<Connection>>,
    clean_symbol: &str,
    base_tf: &str,
    candles: &[Candle],
) {
    if candles.is_empty() {
        return;
    }
    if let Some(mutex) = db_conn {
        if let Ok(conn) = mutex.lock() {
            let key = cache_symbol_key(clean_symbol);
            let _ = cache_candles(&conn, &key, base_tf, candles);
        }
    }
}

fn load_cached_candles_from_db(
    db_conn: Option<&Mutex<Connection>>,
    clean_symbol: &str,
    base_tf: &str,
    limit: u32,
) -> Vec<Candle> {
    if let Some(mutex) = db_conn {
        if let Ok(conn) = mutex.lock() {
            let key = cache_symbol_key(clean_symbol);
            if let Ok(rows) = get_cached_candles(&conn, &key, base_tf, limit) {
                return rows;
            }
        }
    }
    Vec::new()
}

/// Mengambil candle historis Dukascopy dengan caching SQLite untuk bar historis yang sudah final
/// serta fallback ke cache apabila offline.
pub async fn fetch_dukascopy_candles_with_cache(
    client: &Client,
    db_conn: Option<&Mutex<Connection>>,
    symbol: &str,
    timeframe: &str,
    limit: u32,
    end_ts_ms: Option<i64>,
) -> Result<Vec<Candle>, String> {
    let clean_symbol = normalize_dukascopy_symbol(symbol);
    if clean_symbol.is_empty() {
        return Err("Simbol Dukascopy tidak valid".to_string());
    }

    let point_scale = dukascopy_point_scale(&clean_symbol);
    let (base_tier, base_tf, target_ms) = resolve_dukascopy_timeframe(timeframe);
    let is_monthly = timeframe.trim() == "1M";
    let safe_limit = limit.clamp(1, 2000) as usize;
    let base_unit_ms = match base_tier {
        DukascopyBaseTier::Min1 => 60_000i64,
        DukascopyBaseTier::Hour1 => 3_600_000i64,
        DukascopyBaseTier::Day1 => 86_400_000i64,
    };
    let factor = ((target_ms / base_unit_ms).max(1)) as usize;
    let required_base_bars = (safe_limit * factor).min(15_000);

    let now = Utc::now();
    let end_dt = end_ts_ms
        .and_then(DateTime::from_timestamp_millis)
        .unwrap_or(now);

    // Ambil snapshot cache lokal lebih dulu agar hari/bulan/tahun final tidak selalu di-download ulang
    let cached_base = load_cached_candles_from_db(
        db_conn,
        &clean_symbol,
        base_tf,
        (required_base_bars as u32).saturating_add(500),
    );

    let mut collected_by_time: BTreeMap<i64, Candle> = BTreeMap::new();
    for c in &cached_base {
        if c.time <= end_dt.timestamp_millis() {
            collected_by_time.insert(c.time, c.clone());
        }
    }

    let mut network_error: Option<String> = None;

    match base_tier {
        DukascopyBaseTier::Min1 => {
            // Iterasi mundur per hari UTC (maksimal 14 hari kalender untuk batas aman HTTP)
            let today_utc = now.date_naive();
            let mut cursor_date = end_dt.date_naive();
            let max_days = 14usize;
            for _ in 0..max_days {
                let day_start_ms = utc_day_start_sec(cursor_date) * 1000;
                let day_end_ms = day_start_ms + 86_400_000 - 1;
                let is_completed_day = cursor_date < today_utc;

                // Cek apakah hari final sudah ada lengkap di cache lokal
                let has_cached_for_day = is_completed_day
                    && collected_by_time
                        .range(day_start_ms..=day_end_ms)
                        .next()
                        .is_some();

                if !has_cached_for_day {
                    let url = build_dukascopy_feed_url(
                        &clean_symbol,
                        DukascopyFeedKind::CandlesMin1,
                        cursor_date.year(),
                        cursor_date.month(),
                        cursor_date.day(),
                        0,
                    )?;
                    match download_bi5_bytes(client, &url).await {
                        Ok(bytes) => {
                            if let Ok(raw) = decompress_bi5(&bytes) {
                                let base_sec = utc_day_start_sec(cursor_date);
                                if let Ok(day_bars) = parse_bi5_candles(&raw, base_sec, point_scale)
                                {
                                    if is_completed_day && !day_bars.is_empty() {
                                        store_completed_candles_in_db(
                                            db_conn,
                                            &clean_symbol,
                                            base_tf,
                                            &day_bars,
                                        );
                                    }
                                    for bar in day_bars {
                                        if bar.time <= end_dt.timestamp_millis() {
                                            collected_by_time.insert(bar.time, bar);
                                        }
                                    }
                                }
                            }
                        }
                        Err(err) => {
                            if network_error.is_none() {
                                network_error = Some(err);
                            }
                        }
                    }

                    // Untuk hari berjalan, lengkapi jam terkini dari feed tick per jam bila belum ada di min_1
                    if cursor_date == today_utc && end_dt.date_naive() == today_utc {
                        let current_hour = now.hour();
                        let start_hour = current_hour.saturating_sub(2);
                        for h in start_hour..=current_hour {
                            if let Ok(tick_url) = build_dukascopy_feed_url(
                                &clean_symbol,
                                DukascopyFeedKind::TicksHourly,
                                today_utc.year(),
                                today_utc.month(),
                                today_utc.day(),
                                h,
                            ) {
                                if let Ok(tick_bytes) = download_bi5_bytes(client, &tick_url).await {
                                    if let Ok(raw_ticks) = decompress_bi5(&tick_bytes) {
                                        let hour_base_ms =
                                            (utc_day_start_sec(today_utc) + (h as i64) * 3600) * 1000;
                                        if let Ok(ticks) =
                                            parse_bi5_ticks(&raw_ticks, hour_base_ms, point_scale)
                                        {
                                            for bar in aggregate_ticks_to_candles(&ticks, 60_000) {
                                                if bar.time <= end_dt.timestamp_millis() {
                                                    collected_by_time.insert(bar.time, bar);
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if collected_by_time.len() >= required_base_bars {
                    break;
                }
                cursor_date = match cursor_date.pred_opt() {
                    Some(d) => d,
                    None => break,
                };
            }
        }
        DukascopyBaseTier::Hour1 => {
            // Iterasi mundur per bulan UTC (maksimal 18 bulan)
            let mut y = end_dt.year();
            let mut m = end_dt.month();
            let current_ym = (now.year(), now.month());

            for _ in 0..18 {
                let first_day = NaiveDate::from_ymd_opt(y, m, 1)
                    .ok_or_else(|| "Tanggal bulan Dukascopy tidak valid".to_string())?;
                let month_start_sec = utc_day_start_sec(first_day);
                let month_start_ms = month_start_sec * 1000;
                let (next_y, next_m) = if m == 12 { (y + 1, 1) } else { (y, m + 1) };
                let next_first_day = NaiveDate::from_ymd_opt(next_y, next_m, 1)
                    .unwrap_or_else(|| first_day + Duration::days(31));
                let month_end_ms = utc_day_start_sec(next_first_day) * 1000 - 1;

                let is_completed_month = (y, m) < current_ym;
                let has_cached_for_month = is_completed_month
                    && collected_by_time
                        .range(month_start_ms..=month_end_ms)
                        .next()
                        .is_some();

                if !has_cached_for_month {
                    let url = build_dukascopy_feed_url(
                        &clean_symbol,
                        DukascopyFeedKind::CandlesHour1,
                        y,
                        m,
                        1,
                        0,
                    )?;
                    match download_bi5_bytes(client, &url).await {
                        Ok(bytes) => {
                            if let Ok(raw) = decompress_bi5(&bytes) {
                                if let Ok(month_bars) =
                                    parse_bi5_candles(&raw, month_start_sec, point_scale)
                                {
                                    if is_completed_month && !month_bars.is_empty() {
                                        store_completed_candles_in_db(
                                            db_conn,
                                            &clean_symbol,
                                            base_tf,
                                            &month_bars,
                                        );
                                    }
                                    for bar in month_bars {
                                        if bar.time <= end_dt.timestamp_millis() {
                                            collected_by_time.insert(bar.time, bar);
                                        }
                                    }
                                }
                            }
                        }
                        Err(err) => {
                            if network_error.is_none() {
                                network_error = Some(err);
                            }
                        }
                    }
                }

                if collected_by_time.len() >= required_base_bars {
                    break;
                }
                if m == 1 {
                    y -= 1;
                    m = 12;
                } else {
                    m -= 1;
                }
            }
        }
        DukascopyBaseTier::Day1 => {
            // Iterasi mundur per tahun UTC (maksimal 6 tahun)
            let mut y = end_dt.year();
            let current_y = now.year();

            for _ in 0..6 {
                let first_day = NaiveDate::from_ymd_opt(y, 1, 1)
                    .ok_or_else(|| "Tanggal tahun Dukascopy tidak valid".to_string())?;
                let year_start_sec = utc_day_start_sec(first_day);
                let year_start_ms = year_start_sec * 1000;
                let next_first_day = NaiveDate::from_ymd_opt(y + 1, 1, 1)
                    .unwrap_or_else(|| first_day + Duration::days(366));
                let year_end_ms = utc_day_start_sec(next_first_day) * 1000 - 1;

                let is_completed_year = y < current_y;
                let has_cached_for_year = is_completed_year
                    && collected_by_time
                        .range(year_start_ms..=year_end_ms)
                        .next()
                        .is_some();

                if !has_cached_for_year {
                    let url = build_dukascopy_feed_url(
                        &clean_symbol,
                        DukascopyFeedKind::CandlesDay1,
                        y,
                        1,
                        1,
                        0,
                    )?;
                    match download_bi5_bytes(client, &url).await {
                        Ok(bytes) => {
                            if let Ok(raw) = decompress_bi5(&bytes) {
                                if let Ok(year_bars) =
                                    parse_bi5_candles(&raw, year_start_sec, point_scale)
                                {
                                    if is_completed_year && !year_bars.is_empty() {
                                        store_completed_candles_in_db(
                                            db_conn,
                                            &clean_symbol,
                                            base_tf,
                                            &year_bars,
                                        );
                                    }
                                    for bar in year_bars {
                                        if bar.time <= end_dt.timestamp_millis() {
                                            collected_by_time.insert(bar.time, bar);
                                        }
                                    }
                                }
                            }
                        }
                        Err(err) => {
                            if network_error.is_none() {
                                network_error = Some(err);
                            }
                        }
                    }
                }

                if collected_by_time.len() >= required_base_bars {
                    break;
                }
                y -= 1;
            }
        }
    }

    if collected_by_time.is_empty() {
        if let Some(err) = network_error {
            return Err(err);
        }
        return Ok(Vec::new());
    }

    let base_bars: Vec<Candle> = collected_by_time.into_values().collect();
    let resampled = if target_ms == base_unit_ms && !is_monthly {
        base_bars
    } else {
        resample_dukascopy_candles(&base_bars, target_ms, is_monthly)
    };

    let len = resampled.len();
    if len > safe_limit {
        Ok(resampled[len - safe_limit..].to_vec())
    } else {
        Ok(resampled)
    }
}

/// Mengambil tick terakhir Dukascopy untuk pembaruan harga live ringan (mundur hingga 48 jam bila baru libur/sepi).
pub async fn fetch_dukascopy_latest_tick(
    client: &Client,
    symbol: &str,
) -> Result<Option<DukascopyTick>, String> {
    let clean_symbol = normalize_dukascopy_symbol(symbol);
    if clean_symbol.is_empty() {
        return Err("Simbol Dukascopy tidak valid".to_string());
    }

    let point_scale = dukascopy_point_scale(&clean_symbol);
    let now = Utc::now();
    let mut last_err: Option<String> = None;

    for offset_hours in 0..=48i64 {
        let dt = now - Duration::hours(offset_hours);
        let hour_date = dt.date_naive();
        let hour = dt.hour();
        let url = build_dukascopy_feed_url(
            &clean_symbol,
            DukascopyFeedKind::TicksHourly,
            hour_date.year(),
            hour_date.month(),
            hour_date.day(),
            hour,
        )?;

        match download_bi5_bytes(client, &url).await {
            Ok(bytes) => {
                if bytes.is_empty() {
                    continue;
                }
                if let Ok(raw) = decompress_bi5(&bytes) {
                    let hour_base_ms =
                        (utc_day_start_sec(hour_date) + (hour as i64) * 3600) * 1000;
                    if let Ok(ticks) = parse_bi5_ticks(&raw, hour_base_ms, point_scale) {
                        if let Some(last) = ticks.last() {
                            return Ok(Some(last.clone()));
                        }
                    }
                }
            }
            Err(err) => {
                if last_err.is_none() {
                    last_err = Some(err);
                }
            }
        }
    }

    if let Some(err) = last_err {
        Err(err)
    } else {
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{candles, init_connection};
    use std::io::Cursor;

    fn compress_lzma_synthetic(raw: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        lzma_rs::lzma_compress(&mut Cursor::new(raw), &mut out).unwrap();
        out
    }

    #[test]
    fn test_normalize_symbol_and_point_scale() {
        assert_eq!(normalize_dukascopy_symbol("dukascopy:EUR/USD"), "EURUSD");
        assert_eq!(normalize_dukascopy_symbol("xau-usd"), "XAUUSD");
        assert_eq!(normalize_dukascopy_symbol("USOIL"), "LIGHTCMDUSD");
        assert_eq!(normalize_dukascopy_symbol("BRENT"), "BRENTCMDUSD");

        assert_eq!(dukascopy_point_scale("EURUSD"), 100_000.0);
        assert_eq!(dukascopy_point_scale("GBPUSD"), 100_000.0);
        assert_eq!(dukascopy_point_scale("USDJPY"), 1_000.0);
        assert_eq!(dukascopy_point_scale("EURJPY"), 1_000.0);
        assert_eq!(dukascopy_point_scale("XAUUSD"), 1_000.0);
        assert_eq!(dukascopy_point_scale("XAGUSD"), 1_000.0);
    }

    #[test]
    fn test_build_dukascopy_feed_url_uses_zero_indexed_month() {
        assert_eq!(
            build_dukascopy_feed_url("EURUSD", DukascopyFeedKind::CandlesMin1, 2025, 1, 5, 0)
                .unwrap(),
            "https://datafeed.dukascopy.com/datafeed/EURUSD/2025/00/05/BID_candles_min_1.bi5"
        );
        assert_eq!(
            build_dukascopy_feed_url("XAUUSD", DukascopyFeedKind::TicksHourly, 2025, 12, 31, 23)
                .unwrap(),
            "https://datafeed.dukascopy.com/datafeed/XAUUSD/2025/11/31/23h_ticks.bi5"
        );
        assert_eq!(
            build_dukascopy_feed_url("USDJPY", DukascopyFeedKind::CandlesHour1, 2025, 3, 1, 0)
                .unwrap(),
            "https://datafeed.dukascopy.com/datafeed/USDJPY/2025/02/BID_candles_hour_1.bi5"
        );
        assert_eq!(
            build_dukascopy_feed_url("GBPUSD", DukascopyFeedKind::CandlesDay1, 2025, 1, 1, 0)
                .unwrap(),
            "https://datafeed.dukascopy.com/datafeed/GBPUSD/2025/BID_candles_day_1.bi5"
        );
    }

    #[test]
    fn test_decompress_and_parse_synthetic_bi5_candles() {
        let mut raw = Vec::new();
        // Record 1: +60s, open=1.10000, close=1.10050, low=1.09980, high=1.10075, vol=12.5
        raw.extend_from_slice(&60u32.to_be_bytes());
        raw.extend_from_slice(&110_000u32.to_be_bytes());
        raw.extend_from_slice(&110_050u32.to_be_bytes());
        raw.extend_from_slice(&109_980u32.to_be_bytes());
        raw.extend_from_slice(&110_075u32.to_be_bytes());
        raw.extend_from_slice(&12.5f32.to_be_bytes());

        // Record 2 (USDJPY-like): +120s dengan point scale 1000 di test kedua
        let compressed = compress_lzma_synthetic(&raw);
        let decompressed = decompress_bi5(&compressed).unwrap();
        assert_eq!(decompressed, raw);

        let base_sec = 1_704_153_600i64; // 2024-01-02 00:00:00 UTC
        let candles = parse_bi5_candles(&decompressed, base_sec, 100_000.0).unwrap();
        assert_eq!(candles.len(), 1);
        assert_eq!(candles[0].time, (base_sec + 60) * 1000);
        assert!((candles[0].open - 1.10000).abs() < 1e-6);
        assert!((candles[0].close - 1.10050).abs() < 1e-6);
        assert!((candles[0].low - 1.09980).abs() < 1e-6);
        assert!((candles[0].high - 1.10075).abs() < 1e-6);
        assert!((candles[0].volume - 12.5).abs() < 1e-5);
    }

    #[test]
    fn test_decompress_and_parse_synthetic_bi5_ticks_and_aggregate() {
        let mut raw = Vec::new();
        // Tick 1: +500ms, ask=2650.250, bid=2650.000, ask_vol=1.0, bid_vol=2.0
        raw.extend_from_slice(&500u32.to_be_bytes());
        raw.extend_from_slice(&2_650_250u32.to_be_bytes());
        raw.extend_from_slice(&2_650_000u32.to_be_bytes());
        raw.extend_from_slice(&1.0f32.to_be_bytes());
        raw.extend_from_slice(&2.0f32.to_be_bytes());

        // Tick 2: +15_000ms (masih menit sama), ask=2651.500, bid=2651.200, ask_vol=0.5, bid_vol=1.5
        raw.extend_from_slice(&15_000u32.to_be_bytes());
        raw.extend_from_slice(&2_651_500u32.to_be_bytes());
        raw.extend_from_slice(&2_651_200u32.to_be_bytes());
        raw.extend_from_slice(&0.5f32.to_be_bytes());
        raw.extend_from_slice(&1.5f32.to_be_bytes());

        let compressed = compress_lzma_synthetic(&raw);
        let decompressed = decompress_bi5(&compressed).unwrap();
        let base_hour_ms = 1_704_189_600_000i64; // 2024-01-02 10:00:00 UTC
        let ticks = parse_bi5_ticks(&decompressed, base_hour_ms, 1_000.0).unwrap();
        assert_eq!(ticks.len(), 2);
        assert!((ticks[0].bid - 2650.0).abs() < 1e-6);
        assert!((ticks[1].bid - 2651.2).abs() < 1e-6);

        let bars = aggregate_ticks_to_candles(&ticks, 60_000);
        assert_eq!(bars.len(), 1);
        assert_eq!(bars[0].time, base_hour_ms);
        assert!((bars[0].open - 2650.0).abs() < 1e-6);
        assert!((bars[0].high - 2651.2).abs() < 1e-6);
        assert!((bars[0].low - 2650.0).abs() < 1e-6);
        assert!((bars[0].close - 2651.2).abs() < 1e-6);
        assert!((bars[0].volume - 3.5).abs() < 1e-5);
    }

    #[test]
    fn test_decompress_empty_bi5_returns_empty() {
        let res = decompress_bi5(&[]).unwrap();
        assert!(res.is_empty());
    }

    #[test]
    fn test_resample_and_sqlite_cache_roundtrip() {
        let conn = Connection::open_in_memory().unwrap();
        init_connection(&conn).unwrap();
        let mutex = Mutex::new(conn);

        let base_ms = 1_704_153_600_000i64; // 2024-01-02 00:00:00 UTC
        let sample_1m = vec![
            Candle {
                time: base_ms,
                open: 2050.0,
                high: 2051.0,
                low: 2049.5,
                close: 2050.5,
                volume: 10.0,
            },
            Candle {
                time: base_ms + 60_000,
                open: 2050.5,
                high: 2052.0,
                low: 2050.0,
                close: 2051.8,
                volume: 15.0,
            },
            Candle {
                time: base_ms + 300_000,
                open: 2051.8,
                high: 2053.0,
                low: 2051.0,
                close: 2052.5,
                volume: 8.0,
            },
        ];

        store_completed_candles_in_db(Some(&mutex), "XAUUSD", "1m", &sample_1m);
        let loaded = load_cached_candles_from_db(Some(&mutex), "XAUUSD", "1m", 10);
        assert_eq!(loaded.len(), 3);
        assert_eq!(loaded[0].time, base_ms);
        assert!((loaded[1].close - 2051.8).abs() < 1e-6);

        // Verifikasi isolasi kunci cache agar tidak bentrok dengan simbol non-Dukascopy
        {
            let guard = mutex.lock().unwrap();
            let plain = candles::get_cached_candles(&guard, "XAUUSD", "1m", 10).unwrap();
            assert!(plain.is_empty());
        }

        let resampled_5m = resample_dukascopy_candles(&loaded, 300_000, false);
        assert_eq!(resampled_5m.len(), 2);
        assert_eq!(resampled_5m[0].time, base_ms);
        assert!((resampled_5m[0].open - 2050.0).abs() < 1e-6);
        assert!((resampled_5m[0].high - 2052.0).abs() < 1e-6);
        assert!((resampled_5m[0].low - 2049.5).abs() < 1e-6);
        assert!((resampled_5m[0].close - 2051.8).abs() < 1e-6);
        assert!((resampled_5m[0].volume - 25.0).abs() < 1e-6);
    }
}
