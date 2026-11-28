// Sub-modul persistensi global Drawing Templates per tipe alat gambar
use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DrawingTemplateRecord {
    pub id: String,
    pub tool_type: String,
    pub name: String,
    pub style_json: String,
    pub text_json: Option<String>,
    pub props_json: Option<String>,
    pub include_text: bool,
    pub is_default: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

/// Pastikan tabel drawing_templates dan indeks tool_type tersedia
pub fn create_table(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS drawing_templates (
            id TEXT PRIMARY KEY,
            tool_type TEXT NOT NULL,
            name TEXT NOT NULL,
            style_json TEXT NOT NULL,
            text_json TEXT,
            props_json TEXT,
            include_text INTEGER NOT NULL DEFAULT 0,
            is_default INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_drawing_templates_tool_type ON drawing_templates(tool_type);",
    )
}

fn validate_optional_json(raw: &Option<String>, field_name: &str) -> Result<()> {
    if let Some(json_str) = raw {
        serde_json::from_str::<serde_json::Value>(json_str).map_err(|e| {
            rusqlite::Error::InvalidParameterName(format!("JSON {field_name} tidak valid: {e}"))
        })?;
    }
    Ok(())
}

/// Muat seluruh drawing templates atau filter berdasarkan tool_type
pub fn list_drawing_templates(
    conn: &Connection,
    tool_type: Option<&str>,
) -> Result<Vec<DrawingTemplateRecord>> {
    let clean_tool = tool_type.map(str::trim).filter(|s| !s.is_empty());

    let map_row = |row: &rusqlite::Row<'_>| -> Result<DrawingTemplateRecord> {
        let include_text_int: i64 = row.get(6)?;
        let is_default_int: i64 = row.get(7)?;
        Ok(DrawingTemplateRecord {
            id: row.get(0)?,
            tool_type: row.get(1)?,
            name: row.get(2)?,
            style_json: row.get(3)?,
            text_json: row.get(4)?,
            props_json: row.get(5)?,
            include_text: include_text_int != 0,
            is_default: is_default_int != 0,
            created_at: row.get(8)?,
            updated_at: row.get(9)?,
        })
    };

    let mut records = Vec::new();
    if let Some(tt) = clean_tool {
        let mut stmt = conn.prepare_cached(
            "SELECT id, tool_type, name, style_json, text_json, props_json,
                    include_text, is_default, created_at, updated_at
             FROM drawing_templates
             WHERE tool_type = ?1
             ORDER BY is_default DESC, updated_at DESC, name ASC",
        )?;
        let mut rows = stmt.query(params![tt])?;
        while let Some(row) = rows.next()? {
            records.push(map_row(row)?);
        }
    } else {
        let mut stmt = conn.prepare_cached(
            "SELECT id, tool_type, name, style_json, text_json, props_json,
                    include_text, is_default, created_at, updated_at
             FROM drawing_templates
             ORDER BY tool_type ASC, is_default DESC, updated_at DESC, name ASC",
        )?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            records.push(map_row(row)?);
        }
    }

    Ok(records)
}

/// Simpan atau perbarui satu drawing template dan jaga aturan maksimal 1 default per tool_type
pub fn upsert_drawing_template(
    conn: &Connection,
    template: &DrawingTemplateRecord,
) -> Result<()> {
    let clean_id = template.id.trim();
    let clean_tool = template.tool_type.trim();
    let clean_name = template.name.trim();

    if clean_id.is_empty() || clean_tool.is_empty() || clean_name.is_empty() {
        return Err(rusqlite::Error::InvalidParameterName(
            "id, tool_type, dan name drawing template tidak boleh kosong".to_string(),
        ));
    }

    serde_json::from_str::<serde_json::Value>(&template.style_json).map_err(|e| {
        rusqlite::Error::InvalidParameterName(format!("JSON style_json tidak valid: {e}"))
    })?;
    validate_optional_json(&template.text_json, "text_json")?;
    validate_optional_json(&template.props_json, "props_json")?;

    let now = chrono::Utc::now().timestamp_millis();
    let created_at = if template.created_at > 0 { template.created_at } else { now };
    let updated_at = if template.updated_at > 0 { template.updated_at } else { now };

    super::with_transaction(conn, "BEGIN IMMEDIATE;", || {
        if template.is_default {
            conn.execute(
                "UPDATE drawing_templates SET is_default = 0 WHERE tool_type = ?1 AND id != ?2",
                params![clean_tool, clean_id],
            )?;
        }

        conn.execute(
            "INSERT OR REPLACE INTO drawing_templates (
                id, tool_type, name, style_json, text_json, props_json,
                include_text, is_default, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                clean_id,
                clean_tool,
                clean_name,
                template.style_json,
                template.text_json,
                template.props_json,
                if template.include_text { 1i64 } else { 0i64 },
                if template.is_default { 1i64 } else { 0i64 },
                created_at,
                updated_at,
            ],
        )?;
        Ok(())
    })
}

/// Hapus satu drawing template berdasarkan ID
pub fn delete_drawing_template(conn: &Connection, id: &str) -> Result<()> {
    let clean_id = id.trim();
    if clean_id.is_empty() {
        return Ok(());
    }
    conn.execute("DELETE FROM drawing_templates WHERE id = ?1", params![clean_id])?;
    Ok(())
}

/// Tetapkan (atau hapus jika None) template default untuk suatu tool_type secara atomik
pub fn set_default_drawing_template(
    conn: &Connection,
    tool_type: &str,
    template_id: Option<&str>,
) -> Result<()> {
    let clean_tool = tool_type.trim();
    if clean_tool.is_empty() {
        return Err(rusqlite::Error::InvalidParameterName(
            "tool_type tidak boleh kosong".to_string(),
        ));
    }

    let clean_target = template_id.map(str::trim).filter(|s| !s.is_empty());
    let now = chrono::Utc::now().timestamp_millis();

    super::with_transaction(conn, "BEGIN IMMEDIATE;", || {
        conn.execute(
            "UPDATE drawing_templates SET is_default = 0 WHERE tool_type = ?1",
            params![clean_tool],
        )?;

        if let Some(target_id) = clean_target {
            let affected = conn.execute(
                "UPDATE drawing_templates SET is_default = 1, updated_at = ?1 WHERE id = ?2 AND tool_type = ?3",
                params![now, target_id, clean_tool],
            )?;
            if affected == 0 {
                return Err(rusqlite::Error::QueryReturnedNoRows);
            }
        }
        Ok(())
    })
}
