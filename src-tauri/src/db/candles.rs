// Sub-modul cache candle time-series lokal
use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Candle {
    pub time: i64, // Epoch dalam milidetik
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

/// Pastikan tabel dan indeks cache candle tersedia
pub fn create_table(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS candles (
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
        CREATE INDEX IF NOT EXISTS idx_candles_lookup
            ON candles (symbol, timeframe, timestamp DESC);",
    )
}

/// Simpan batch candle ke dalam database SQLite
pub fn cache_candles(conn: &Connection, symbol: &str, timeframe: &str, candles: &[Candle]) -> Result<()> {
    if candles.is_empty() {
        return Ok(());
    }

    super::with_transaction(conn, "BEGIN TRANSACTION;", || {
        let mut stmt = conn.prepare_cached(
            "INSERT OR REPLACE INTO candles (symbol, timeframe, timestamp, open, high, low, close, volume)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )?;

        for c in candles {
            stmt.execute(params![
                symbol,
                timeframe,
                c.time,
                c.open,
                c.high,
                c.low,
                c.close,
                c.volume
            ])?;
        }
        Ok(())
    })
}

/// Ambil candle dari cache lokal secara kronologis ascending
pub fn get_cached_candles(
    conn: &Connection,
    symbol: &str,
    timeframe: &str,
    limit: u32,
) -> Result<Vec<Candle>> {
    let mut stmt = conn.prepare_cached(
        "SELECT timestamp, open, high, low, close, volume
         FROM candles
         WHERE symbol = ?1 AND timeframe = ?2
         ORDER BY timestamp DESC
         LIMIT ?3",
    )?;

    let mut rows = stmt.query(params![symbol, timeframe, limit])?;
    let mut result = Vec::new();

    while let Some(row) = rows.next()? {
        result.push(Candle {
            time: row.get(0)?,
            open: row.get(1)?,
            high: row.get(2)?,
            low: row.get(3)?,
            close: row.get(4)?,
            volume: row.get(5)?,
        });
    }

    result.reverse();
    Ok(result)
}

/// Memangkas candle lama per pasangan `(symbol, timeframe)` agar ukuran `trawangan.db` tetap ramping.
/// Mengembalikan jumlah total baris yang dihapus.
pub fn prune_old_candles(conn: &Connection, max_per_series: usize) -> Result<usize> {
    if max_per_series == 0 {
        return Ok(0);
    }

    let overflow_series: Vec<(String, String)> = {
        let mut stmt = conn.prepare(
            "SELECT symbol, timeframe
             FROM candles
             GROUP BY symbol, timeframe
             HAVING COUNT(*) > ?1",
        )?;
        let rows = stmt.query_map(params![max_per_series as i64], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?;
        rows.collect::<Result<Vec<_>>>()?
    };

    if overflow_series.is_empty() {
        return Ok(0);
    }

    let mut total_deleted = 0usize;
    let offset = max_per_series.saturating_sub(1) as i64;

    super::with_transaction(conn, "BEGIN IMMEDIATE;", || {
        let mut cutoff_stmt = conn.prepare_cached(
            "SELECT timestamp
             FROM candles
             WHERE symbol = ?1 AND timeframe = ?2
             ORDER BY timestamp DESC
             LIMIT 1 OFFSET ?3",
        )?;
        let mut delete_stmt = conn.prepare_cached(
            "DELETE FROM candles
             WHERE symbol = ?1 AND timeframe = ?2 AND timestamp < ?3",
        )?;

        for (symbol, timeframe) in &overflow_series {
            let cutoff: Option<i64> = cutoff_stmt
                .query_row(params![symbol, timeframe, offset], |r| r.get(0))
                .ok();
            if let Some(cutoff_ts) = cutoff {
                total_deleted += delete_stmt.execute(params![symbol, timeframe, cutoff_ts])?;
            }
        }
        Ok(total_deleted)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_prune_old_candles_keeps_latest_max_per_series() {
        let conn = Connection::open_in_memory().unwrap();
        create_table(&conn).unwrap();

        let candles: Vec<Candle> = (0..3500)
            .map(|i| Candle {
                time: (i as i64) * 60_000,
                open: 100.0,
                high: 101.0,
                low: 99.0,
                close: 100.5,
                volume: 10.0,
            })
            .collect();

        cache_candles(&conn, "BTCUSDT", "1m", &candles).unwrap();

        // Seri kedua di bawah batas tidak boleh terpengaruh
        let small: Vec<Candle> = (0..10)
            .map(|i| Candle {
                time: (i as i64) * 3_600_000,
                open: 200.0,
                high: 202.0,
                low: 199.0,
                close: 201.0,
                volume: 20.0,
            })
            .collect();
        cache_candles(&conn, "ETHUSDT", "1h", &small).unwrap();

        let deleted = prune_old_candles(&conn, 3000).unwrap();
        assert_eq!(deleted, 500);

        let btc_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM candles WHERE symbol = 'BTCUSDT' AND timeframe = '1m'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let btc_min_ts: i64 = conn
            .query_row(
                "SELECT MIN(timestamp) FROM candles WHERE symbol = 'BTCUSDT' AND timeframe = '1m'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let eth_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM candles WHERE symbol = 'ETHUSDT' AND timeframe = '1h'",
                [],
                |r| r.get(0),
            )
            .unwrap();

        assert_eq!(btc_count, 3000);
        assert_eq!(btc_min_ts, 500 * 60_000);
        assert_eq!(eth_count, 10);
    }
}
