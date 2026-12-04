const MAX_TITLE_CHARS: usize = 120;

/// Derives a note title from the first non-empty line of its Markdown body,
/// capped at 120 Unicode scalar values.
pub fn derive_title(body: &str) -> String {
    body.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.chars().take(MAX_TITLE_CHARS).collect())
        .unwrap_or_default()
}

/// Returns true when the note body contains a Markdown task checkbox (`- [ ]` or `- [x]`).
pub fn detect_has_tasks(body: &str) -> bool {
    body.contains("- [ ]") || body.contains("- [x]") || body.contains("- [X]")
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
    fn detects_markdown_task_checkboxes() {
        assert!(!detect_has_tasks("Plain note\n- Regular bullet"));
        assert!(detect_has_tasks("Todo:\n- [ ] Buy milk"));
        assert!(detect_has_tasks("Done:\n  - [x] Ship Phase 1"));
        assert!(detect_has_tasks("- [X] Uppercase checked"));
    }
}
