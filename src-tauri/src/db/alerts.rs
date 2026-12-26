// Sub-modul penyimpanan PriceAlert dan Plan-Linked Auto-Alerts
use rusqlite::{params, Connection, Result};
use serde_json::{Map, Value};

/// Pastikan tabel price_alerts tersedia beserta seluruh kolom trendline alert dan provider_id
pub fn create_table(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS price_alerts (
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
            geometry_json TEXT,
            provider_id TEXT
        );",
    )
}

/// Pastikan kolom trendline alert dan `provider_id` tersedia secara idempoten
pub fn ensure_columns(conn: &Connection) -> Result<()> {
    let mut existing = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(price_alerts)")?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let col_name: String = row.get(1)?;
            existing.insert(col_name);
        }
    }

    if !existing.contains("alert_kind") {
        conn.execute(
            "ALTER TABLE price_alerts ADD COLUMN alert_kind TEXT DEFAULT 'price'",
            [],
        )?;
    }
    if !existing.contains("drawing_id") {
        conn.execute("ALTER TABLE price_alerts ADD COLUMN drawing_id TEXT", [])?;
    }
    if !existing.contains("geometry_json") {
        conn.execute("ALTER TABLE price_alerts ADD COLUMN geometry_json TEXT", [])?;
    }
    if !existing.contains("provider_id") {
        conn.execute("ALTER TABLE price_alerts ADD COLUMN provider_id TEXT", [])?;
    }
    Ok(())
}

/// Backfill `provider_id` secara idempoten untuk baris legacy: simbol `.P` -> `'bitunix'`
pub fn backfill_provider_ids(conn: &Connection) -> Result<()> {
    conn.execute(
        "UPDATE price_alerts
         SET provider_id = 'bitunix'
         WHERE provider_id IS NULL AND UPPER(TRIM(symbol)) LIKE '%.P'",
        [],
    )?;
    Ok(())
}

/// Ganti seluruh baris `price_alerts` dari slice JSON `Value` dalam satu pemanggilan berurutan
pub fn insert_alerts_from_values(conn: &Connection, items: &[Value]) -> Result<()> {
    conn.execute("DELETE FROM price_alerts", [])?;
    let mut stmt = conn.prepare_cached(
        "INSERT OR REPLACE INTO price_alerts (
            id, symbol, target_price, condition, frequency, label,
            active, triggered, created_at, triggered_at, triggered_price,
            plan_id, plan_role, sort_order, alert_kind, drawing_id, geometry_json, provider_id
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
    )?;

    for (idx, item) in items.iter().enumerate() {
        let Some(id) = item.get("id").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let symbol = item.get("symbol").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let target_price = item.get("targetPrice").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let condition = item.get("condition").and_then(|v| v.as_str()).unwrap_or("above").to_string();
        let frequency = item.get("frequency").and_then(|v| v.as_str()).unwrap_or("once").to_string();
        let label = item.get("label").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let active = if item.get("active").and_then(|v| v.as_bool()).unwrap_or(true) { 1 } else { 0 };
        let triggered = if item.get("triggered").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
        let created_at = item.get("createdAt").and_then(|v| v.as_i64()).unwrap_or(0);
        let triggered_at: Option<i64> = item.get("triggeredAt").and_then(|v| v.as_i64());
        let triggered_price: Option<f64> = item.get("triggeredPrice").and_then(|v| v.as_f64());
        let plan_id: Option<String> = item.get("planId").and_then(|v| v.as_str()).map(|s| s.to_string());
        let plan_role: Option<String> = item.get("planRole").and_then(|v| v.as_str()).map(|s| s.to_string());
        let alert_kind = item
            .get("alertKind")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| {
                if item.get("trendline").is_some_and(|v| !v.is_null()) {
                    "trendline".to_string()
                } else {
                    "price".to_string()
                }
            });
        let drawing_id: Option<String> = item.get("drawingId").and_then(|v| v.as_str()).map(|s| s.to_string());
        let geometry_json: Option<String> = item
            .get("trendline")
            .filter(|v| !v.is_null())
            .and_then(|v| serde_json::to_string(v).ok());
        let provider_id: Option<String> = item
            .get("providerId")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());

        stmt.execute(params![
            id,
            symbol,
            target_price,
            condition,
            frequency,
            label,
            active,
            triggered,
            created_at,
            triggered_at,
            triggered_price,
            plan_id,
            plan_role,
            idx as i64,
            alert_kind,
            drawing_id,
            geometry_json,
            provider_id
        ])?;
    }
    Ok(())
}

/// Ganti seluruh baris `price_alerts` secara transaksional (fail-loud pada JSON tidak valid)
pub fn replace_price_alerts(conn: &Connection, alerts_json: &str) -> Result<()> {
    let items: Vec<Value> = serde_json::from_str(alerts_json).map_err(|e| {
        rusqlite::Error::InvalidParameterName(format!("JSON price alerts tidak valid: {e}"))
    })?;
    super::with_transaction(conn, "BEGIN IMMEDIATE;", || {
        insert_alerts_from_values(conn, &items)
    })
}

/// Baca seluruh baris `price_alerts` berurutan sesuai `sort_order ASC`
pub fn list_price_alerts(conn: &Connection) -> Result<Vec<Value>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, symbol, target_price, condition, frequency, label,
                active, triggered, created_at, triggered_at, triggered_price,
                plan_id, plan_role, alert_kind, drawing_id, geometry_json, provider_id
         FROM price_alerts
         ORDER BY sort_order ASC",
    )?;
    let mut rows = stmt.query([])?;
    let mut list: Vec<Value> = Vec::new();
    while let Some(row) = rows.next()? {
        let mut obj = Map::new();
        obj.insert("id".to_string(), Value::String(row.get(0)?));
        obj.insert("symbol".to_string(), Value::String(row.get(1)?));
        obj.insert("targetPrice".to_string(), serde_json::json!(row.get::<_, f64>(2)?));
        obj.insert("condition".to_string(), Value::String(row.get(3)?));
        obj.insert("frequency".to_string(), Value::String(row.get(4)?));
        obj.insert("label".to_string(), Value::String(row.get(5)?));
        obj.insert("active".to_string(), Value::Bool(row.get::<_, i32>(6)? == 1));
        obj.insert("triggered".to_string(), Value::Bool(row.get::<_, i32>(7)? == 1));
        obj.insert("createdAt".to_string(), serde_json::json!(row.get::<_, i64>(8)?));
        if let Some(ta) = row.get::<_, Option<i64>>(9)? {
            obj.insert("triggeredAt".to_string(), serde_json::json!(ta));
        }
        if let Some(tp) = row.get::<_, Option<f64>>(10)? {
            obj.insert("triggeredPrice".to_string(), serde_json::json!(tp));
        }
        if let Some(pid) = row.get::<_, Option<String>>(11)? {
            obj.insert("planId".to_string(), Value::String(pid));
        }
        if let Some(pr) = row.get::<_, Option<String>>(12)? {
            obj.insert("planRole".to_string(), Value::String(pr));
        }
        if let Some(kind) = row.get::<_, Option<String>>(13)? {
            if kind == "trendline" {
                obj.insert("alertKind".to_string(), Value::String(kind));
            }
        }
        if let Some(did) = row.get::<_, Option<String>>(14)? {
            obj.insert("drawingId".to_string(), Value::String(did));
        }
        if let Some(geo_raw) = row.get::<_, Option<String>>(15)? {
            if let Ok(geo_val) = serde_json::from_str::<Value>(&geo_raw) {
                obj.insert("trendline".to_string(), geo_val);
            }
        }
        if let Some(provider_id) = row.get::<_, Option<String>>(16)? {
            let clean = provider_id.trim().to_lowercase();
            if !clean.is_empty() {
                obj.insert("providerId".to_string(), Value::String(clean));
            }
        }
        list.push(Value::Object(obj));
    }
    Ok(list)
}
