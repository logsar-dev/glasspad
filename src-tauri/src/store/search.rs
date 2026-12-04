/// Converts user search text into a safe SQLite FTS5 prefix-matching query.
/// Returns `None` if no searchable terms remain.
pub fn build_fts_prefix_query(raw: &str) -> Option<String> {
    let mut terms = Vec::new();

    for token in raw.split(|c: char| !c.is_alphanumeric() && c != '_') {
        if token.is_empty() {
            continue;
        }
        // Double-quote each token so FTS5 keywords like AND/OR/NOT/NEAR are matched literally.
        let escaped = token.replace('"', "\"\"");
        terms.push(format!("\"{escaped}\"*"));
    }

    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_safe_prefix_queries() {
        assert_eq!(build_fts_prefix_query(""), None);
        assert_eq!(build_fts_prefix_query("   --- !!! "), None);
        assert_eq!(
            build_fts_prefix_query("meet"),
            Some("\"meet\"*".to_string())
        );
        assert_eq!(
            build_fts_prefix_query("glass-note OR plan"),
            Some("\"glass\"* \"note\"* \"OR\"* \"plan\"*".to_string())
        );
    }
}
