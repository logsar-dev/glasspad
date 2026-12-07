import { useEffect, useRef, type MutableRefObject } from "react";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { GFM } from "@lezer/markdown";
import { AutosaveController, type AutosaveStatus } from "./autosave";
import { taskCheckboxExtension } from "./checkboxes";
import {
  createRemoteSyncTransaction,
  externalSyncAnnotation,
} from "./remoteSync";
import { editorTheme, markdownHighlightStyle } from "./theme";
import styles from "./MarkdownEditor.module.css";

export interface MarkdownEditorProps {
  noteId: string;
  body: string;
  autoFocus?: boolean;
  onDirtyChange: (noteId: string, dirty: boolean) => void;
  onSaveStatusChange: (status: AutosaveStatus) => void;
  onSave: (noteId: string, body: string) => Promise<void>;
  flushRef: MutableRefObject<(() => Promise<void>) | null>;
}

export function MarkdownEditor({
  noteId,
  body,
  autoFocus = false,
  onDirtyChange,
  onSaveStatusChange,
  onSave,
  flushRef,
}: MarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const autosaveRef = useRef<AutosaveController | null>(null);
  const onDirtyChangeRef = useRef(onDirtyChange);
  const onSaveStatusChangeRef = useRef(onSaveStatusChange);
  const onSaveRef = useRef(onSave);
  const initialBodyRef = useRef(body);

  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);

  useEffect(() => {
    onSaveStatusChangeRef.current = onSaveStatusChange;
  }, [onSaveStatusChange]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  // Mount CodeMirror once per noteId (component is keyed by noteId in parent
  // so undo history stays cleanly isolated per note).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const autosave = new AutosaveController(
      async (id, nextBody) => {
        await onSaveRef.current(id, nextBody);
      },
      {
        onStatusChange: (id, status) => {
          onSaveStatusChangeRef.current(status);
          onDirtyChangeRef.current(id, status !== "saved");
        },
      },
    );
    autosaveRef.current = autosave;

    const state = EditorState.create({
      doc: initialBodyRef.current,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        markdown({ base: markdownLanguage, extensions: [GFM] }),
        syntaxHighlighting(markdownHighlightStyle),
        EditorView.lineWrapping,
        editorTheme,
        taskCheckboxExtension,
        placeholder("Start writing..."),
        EditorView.domEventHandlers({
          blur: () => {
            void autosave.flush();
          },
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) {
            return;
          }
          const isExternal = update.transactions.some((tr) =>
            tr.annotation(externalSyncAnnotation),
          );
          if (isExternal) {
            return;
          }
          onDirtyChangeRef.current(noteId, true);
          autosave.schedule(noteId, update.state.doc.toString());
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: container,
    });
    viewRef.current = view;
    flushRef.current = () => autosave.flush();
    if (autoFocus) {
      view.focus();
    }

    return () => {
      flushRef.current = null;
      void autosave.flush();
      autosaveRef.current = null;
      view.destroy();
      viewRef.current = null;
    };
  }, [noteId, autoFocus, flushRef]);

  // Apply remote updates from Rust only when this editor has no unsaved edits.
  useEffect(() => {
    const view = viewRef.current;
    const autosave = autosaveRef.current;
    if (!view || !autosave) {
      return;
    }

    if (autosave.hasPending(noteId)) {
      return;
    }

    const currentDoc = view.state.doc.toString();
    if (currentDoc === body) {
      return;
    }

    view.dispatch(createRemoteSyncTransaction(currentDoc.length, body));
  }, [body, noteId]);

  return <div ref={containerRef} className={styles.editorContainer} />;
}
