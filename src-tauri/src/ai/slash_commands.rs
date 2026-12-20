//! Gabungan 8 built-in `Rembug Slash Command` (dari `mcp::prompts`) dan
//! custom slash command tersimpan di SQLite `ai_commands`.

use crate::db::ai_chat::AiCustomCommand;
use crate::mcp::prompts::all_builtin_prompts;
use serde::{Deserialize, Serialize};

/// DTO slash command yang dikirim ke autocomplete `/` dan tab `Settings → Rembug`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RembugSlashCommandView {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub template: String,
    pub is_builtin: bool,
    pub forked_from: Option<String>,
    pub auto_attach_snapshot: bool,
    pub prefers_mutations: bool,
}

/// Mengembalikan 8 slash command bawaan terlokalisasi (`jv`/`id`/`en`).
pub fn builtin_slash_commands(lang: &str) -> Vec<RembugSlashCommandView> {
    let l = match lang.trim().to_lowercase().as_str() {
        "id" => "id",
        "en" => "en",
        _ => "jv",
    };

    all_builtin_prompts()
        .iter()
        .map(|def| RembugSlashCommandView {
            id: format!("builtin_{}", def.slash_slug),
            slug: def.slash_slug.to_string(),
            name: format!("/{}", def.slash_slug),
            description: match l {
                "id" => def.description_id.to_string(),
                "en" => def.description_en.to_string(),
                _ => def.description_jv.to_string(),
            },
            template: def.template.to_string(),
            is_builtin: true,
            forked_from: None,
            auto_attach_snapshot: def.auto_attach_snapshot,
            prefers_mutations: def.prefers_mutations,
        })
        .collect()
}

/// Menggabungkan command bawaan dan custom command dari SQLite.
pub fn list_all_slash_commands(lang: &str, custom: Vec<AiCustomCommand>) -> Vec<RembugSlashCommandView> {
    let mut out = builtin_slash_commands(lang);
    for c in custom {
        out.push(RembugSlashCommandView {
            id: c.id,
            slug: c.slug.clone(),
            name: c.name,
            description: c.description,
            template: c.template,
            is_builtin: false,
            forked_from: c.forked_from,
            auto_attach_snapshot: false,
            prefers_mutations: false,
        });
    }
    out
}

/// Hasil deteksi & ekspansi `/slash <argumen>` pada pesan pengguna.
#[derive(Debug, Clone)]
pub struct ExpandedSlashInput {
    pub matched_command: Option<RembugSlashCommandView>,
    pub expanded_text: String,
    pub auto_attach_snapshot: bool,
    pub prefers_mutations: bool,
}

/// Mengurai awalan `/slug argumen...` dan mengekspansi placeholder `{{input}}`.
pub fn expand_slash_command(
    raw_input: &str,
    lang: &str,
    custom: &[AiCustomCommand],
) -> ExpandedSlashInput {
    let trimmed = raw_input.trim();
    if !trimmed.starts_with('/') {
        return ExpandedSlashInput {
            matched_command: None,
            expanded_text: trimmed.to_string(),
            auto_attach_snapshot: false,
            prefers_mutations: false,
        };
    }

    let (cmd_token, rest) = match trimmed.split_once(char::is_whitespace) {
        Some((tok, r)) => (tok, r.trim()),
        None => (trimmed, ""),
    };
    let slug = cmd_token.trim_start_matches('/').to_lowercase();
    if slug.is_empty() {
        return ExpandedSlashInput {
            matched_command: None,
            expanded_text: trimmed.to_string(),
            auto_attach_snapshot: false,
            prefers_mutations: false,
        };
    }

    let all = list_all_slash_commands(lang, custom.to_vec());
    let Some(cmd) = all.into_iter().find(|c| c.slug.to_lowercase() == slug) else {
        return ExpandedSlashInput {
            matched_command: None,
            expanded_text: trimmed.to_string(),
            auto_attach_snapshot: false,
            prefers_mutations: false,
        };
    };

    let expanded_text = if cmd.template.contains("{{input}}") {
        let replacement = if rest.is_empty() { "-" } else { rest };
        cmd.template.replace("{{input}}", replacement)
    } else if rest.is_empty() {
        cmd.template.clone()
    } else {
        format!("{}\n\n{}", cmd.template, rest)
    };

    ExpandedSlashInput {
        auto_attach_snapshot: cmd.auto_attach_snapshot,
        prefers_mutations: cmd.prefers_mutations,
        expanded_text,
        matched_command: Some(cmd),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_expand_builtin_slash_command_with_input() {
        let res = expand_slash_command("/visual-audit fokus FVG 4H", "id", &[]);
        assert!(res.matched_command.is_some());
        assert!(res.auto_attach_snapshot);
        assert!(!res.prefers_mutations);
        assert!(res.expanded_text.contains("fokus FVG 4H"));
        assert!(!res.expanded_text.contains("{{input}}"));
    }

    #[test]
    fn test_expand_custom_slash_command_without_placeholder() {
        let custom = vec![AiCustomCommand {
            id: "cmd_1".to_string(),
            slug: "smc-scalp".to_string(),
            name: "/smc-scalp".to_string(),
            description: "Scalp SMC".to_string(),
            template: "Cek likuiditas 15m.".to_string(),
            forked_from: None,
            created_at: 1,
            updated_at: 1,
        }];
        let res = expand_slash_command("/smc-scalp cek BTCUSDT", "jv", &custom);
        assert!(res.matched_command.is_some());
        assert_eq!(res.expanded_text, "Cek likuiditas 15m.\n\ncek BTCUSDT");
    }

    #[test]
    fn test_unknown_slash_stays_plain_text() {
        let res = expand_slash_command("/tidak-ada halo", "id", &[]);
        assert!(res.matched_command.is_none());
        assert_eq!(res.expanded_text, "/tidak-ada halo");
    }
}
