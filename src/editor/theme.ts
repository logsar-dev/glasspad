import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

export const editorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "transparent",
      color: "var(--text-primary)",
      fontSize: "15px",
      fontFamily: "var(--font-sans)",
    },
    "&.cm-focused": {
      outline: "none",
    },
    ".cm-scroller": {
      overflow: "auto",
      lineHeight: "1.6",
      fontFamily: "var(--font-sans)",
    },
    ".cm-content": {
      caretColor: "var(--accent)",
      padding: "20px 28px 48px",
      maxWidth: "820px",
    },
    ".cm-line": {
      padding: "0",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "var(--accent)",
      borderLeftWidth: "2px",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection":
      {
        backgroundColor: "rgba(124, 180, 255, 0.24)",
      },
    ".cm-activeLine": {
      backgroundColor: "rgba(255, 255, 255, 0.03)",
      borderRadius: "4px",
    },
    ".cm-placeholder": {
      color: "var(--text-secondary)",
    },
    ".cm-task-checkbox": {
      appearance: "auto",
      accentColor: "var(--accent)",
      width: "14px",
      height: "14px",
      margin: "0 4px 0 0",
      verticalAlign: "middle",
      cursor: "pointer",
    },
    ".cm-task-done": {
      textDecoration: "line-through",
      color: "var(--text-secondary)",
    },
  },
  { dark: true },
);

export const markdownHighlightStyle = HighlightStyle.define([
  {
    tag: tags.heading1,
    fontSize: "1.55em",
    fontWeight: "700",
    lineHeight: "1.35",
    color: "var(--text-primary)",
  },
  {
    tag: tags.heading2,
    fontSize: "1.32em",
    fontWeight: "650",
    lineHeight: "1.4",
    color: "var(--text-primary)",
  },
  {
    tag: tags.heading3,
    fontSize: "1.15em",
    fontWeight: "600",
    lineHeight: "1.45",
    color: "var(--text-primary)",
  },
  {
    tag: [tags.heading4, tags.heading5, tags.heading6],
    fontSize: "1.05em",
    fontWeight: "600",
    color: "var(--text-primary)",
  },
  {
    tag: tags.strong,
    fontWeight: "700",
  },
  {
    tag: tags.emphasis,
    fontStyle: "italic",
  },
  {
    tag: tags.strikethrough,
    textDecoration: "line-through",
    color: "var(--text-secondary)",
  },
  {
    tag: tags.monospace,
    fontFamily:
      'ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace',
    fontSize: "0.9em",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderRadius: "4px",
    padding: "1px 4px",
  },
  {
    tag: [tags.link, tags.url],
    color: "var(--accent)",
    textDecoration: "underline",
  },
  {
    tag: tags.quote,
    color: "var(--text-secondary)",
    fontStyle: "italic",
  },
  {
    tag: [tags.processingInstruction, tags.meta],
    color: "rgba(196, 204, 220, 0.52)",
  },
]);
