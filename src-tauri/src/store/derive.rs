const MAX_TITLE_CHARS: usize = 120;
const MAX_PREVIEW_CHARS: usize = 160;

/// Derives a note title from the first non-empty line of its Markdown body,
/// stripping leading Markdown block/list markers (`#`, `>`, `-`, `*`, `[ ]`, `[x]`)
/// and capping at 120 Unicode scalar values.
pub fn derive_title(body: &str) -> String {
    body.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(strip_leading_markdown_markers)
        .map(|line| line.chars().take(MAX_TITLE_CHARS).collect())
        .unwrap_or_default()
}

/// Derives a short preview (up to 160 chars) from the first non-empty line
/// after the title line.
pub fn derive_preview(body: &str) -> String {
    body.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .nth(1)
        .map(|line| line.chars().take(MAX_PREVIEW_CHARS).collect())
        .unwrap_or_default()
}

/// Returns true when the note body contains a Markdown task checkbox (`- [ ]` or `- [x]`).
pub fn detect_has_tasks(body: &str) -> bool {
    body.contains("- [ ]") || body.contains("- [x]") || body.contains("- [X]")
}

fn strip_leading_markdown_markers(input: &str) -> &str {
    let mut rest = input.trim();

    loop {
        let before = rest;

        // Strip ATX heading markers (`# `, `## `, etc.).
        let trimmed_hashes = rest.trim_start_matches('#');
        if trimmed_hashes.len() < rest.len() {
            if trimmed_hashes.is_empty() {
                rest = "";
            } else if trimmed_hashes.starts_with(char::is_whitespace) {
                rest = trimmed_hashes.trim_start();
            }
        }

        // Strip blockquote marker (`>`).
        if let Some(after_quote) = rest.strip_prefix('>') {
            rest = after_quote.trim_start();
        }

        // Strip unordered list marker (`- `, `* `, `+ `).
        if let Some(after_bullet) = rest
            .strip_prefix("- ")
            .or_else(|| rest.strip_prefix("* "))
            .or_else(|| rest.strip_prefix("+ "))
        {
            rest = after_bullet.trim_start();
        }

        // Strip task checkbox marker (`[ ]`, `[x]`, `[X]`).
        if let Some(after_box) = rest
            .strip_prefix("[ ]")
            .or_else(|| rest.strip_prefix("[x]"))
            .or_else(|| rest.strip_prefix("[X]"))
        {
            if after_box.is_empty() || after_box.starts_with(char::is_whitespace) {
                rest = after_box.trim_start();
            }
        }

        if rest == before {
            break;
        }
    }

    rest
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derives_title_from_first_non_empty_line_and_truncates() {
        assert_eq!(derive_title(""), "");
        assert_eq!(derive_title("   \n\t\n"), "");
        assert_eq!(
            derive_title("\n  \n  Grocery list  \n- Milk"),
            "Grocery list"
        );

        let long_line = "é".repeat(150);
        let derived = derive_title(&long_line);
        assert_eq!(derived.chars().count(), 120);
        assert_eq!(derived, "é".repeat(120));
    }

    #[test]
    fn strips_leading_markdown_markers_from_title() {
        assert_eq!(derive_title("# Shopping"), "Shopping");
        assert_eq!(derive_title("### Deep heading"), "Deep heading");
        assert_eq!(derive_title("> Quoted thought"), "Quoted thought");
        assert_eq!(derive_title("- Bullet title"), "Bullet title");
        assert_eq!(derive_title("* Star bullet"), "Star bullet");
        assert_eq!(derive_title("- [ ] Buy milk"), "Buy milk");
        assert_eq!(derive_title("- [x] Ship Phase 2"), "Ship Phase 2");
        assert_eq!(derive_title("- [X] Done item"), "Done item");
        assert_eq!(derive_title("[ ] Standalone task"), "Standalone task");
        assert_eq!(derive_title("> # Quoted heading"), "Quoted heading");
        assert_eq!(derive_title("#tag stays"), "#tag stays");
    }

    #[test]
    fn derives_preview_from_first_line_after_title() {
        assert_eq!(derive_preview(""), "");
        assert_eq!(derive_preview("# Title only"), "");
        assert_eq!(
            derive_preview("\n# Title\n\n  First preview line  \nSecond line"),
            "First preview line"
        );

        let long_preview = "a".repeat(200);
        let body = format!("# Heading\n{long_preview}");
        let preview = derive_preview(&body);
        assert_eq!(preview.chars().count(), 160);
    }

    #[test]
    fn detects_markdown_task_checkboxes() {
        assert!(!detect_has_tasks("Plain note\n- Regular bullet"));
        assert!(detect_has_tasks("Todo:\n- [ ] Buy milk"));
        assert!(detect_has_tasks("Done:\n  - [x] Ship Phase 1"));
        assert!(detect_has_tasks("- [X] Uppercase checked"));
    }
}
