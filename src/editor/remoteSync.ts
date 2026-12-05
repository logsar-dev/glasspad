import {
  Annotation,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";

export const externalSyncAnnotation = Annotation.define<boolean>();

/**
 * Builds a CodeMirror transaction that applies an incoming body from another
 * window without marking it dirty or adding it to this window's Undo history.
 */
export function createRemoteSyncTransaction(
  currentDocLength: number,
  body: string,
): TransactionSpec {
  return {
    changes: { from: 0, to: currentDocLength, insert: body },
    annotations: [
      externalSyncAnnotation.of(true),
      Transaction.addToHistory.of(false),
    ],
  };
}
