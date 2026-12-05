import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

const TASK_LINE_REGEX = /^(\s*[-*+]\s+)(\[([ xX])\])(?=\s|$)/;

export interface TaskCheckboxMatch {
  boxStart: number;
  boxEnd: number;
  checked: boolean;
}

export function findTaskCheckboxMatch(
  lineText: string,
): TaskCheckboxMatch | null {
  const match = TASK_LINE_REGEX.exec(lineText);
  if (!match) {
    return null;
  }
  const prefix = match[1] ?? "";
  const box = match[2] ?? "";
  const stateChar = match[3] ?? " ";

  return {
    boxStart: prefix.length,
    boxEnd: prefix.length + box.length,
    checked: stateChar.toLowerCase() === "x",
  };
}

/**
 * Toggles a Markdown task checkbox on a single line (`- [ ]` <-> `- [x]`).
 * Returns `null` if the line does not contain a task checkbox.
 */
export function toggleTaskCheckboxInLine(lineText: string): string | null {
  const match = findTaskCheckboxMatch(lineText);
  if (!match) {
    return null;
  }
  const replacement = match.checked ? "[ ]" : "[x]";
  return (
    lineText.slice(0, match.boxStart) +
    replacement +
    lineText.slice(match.boxEnd)
  );
}

class TaskCheckboxWidget extends WidgetType {
  private readonly checked: boolean;
  private readonly pos: number;

  constructor(checked: boolean, pos: number) {
    super();
    this.checked = checked;
    this.pos = pos;
  }

  eq(other: TaskCheckboxWidget): boolean {
    return other.checked === this.checked && other.pos === this.pos;
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = this.checked;
    input.className = "cm-task-checkbox";
    input.setAttribute("aria-label", this.checked ? "Completed task" : "Task");

    input.addEventListener("mousedown", (event) => {
      // Prevent CodeMirror from moving the text caret into the replaced brackets.
      event.preventDefault();
    });

    input.addEventListener("change", () => {
      const line = view.state.doc.lineAt(this.pos);
      const toggled = toggleTaskCheckboxInLine(line.text);
      if (toggled === null) {
        return;
      }
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: toggled },
      });
    });

    return input;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildCheckboxDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();

  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      const match = findTaskCheckboxMatch(line.text);

      if (match) {
        const boxFrom = line.from + match.boxStart;
        const boxTo = line.from + match.boxEnd;
        builder.add(
          boxFrom,
          boxTo,
          Decoration.replace({
            widget: new TaskCheckboxWidget(match.checked, boxFrom),
          }),
        );

        if (match.checked && boxTo < line.to) {
          builder.add(
            boxTo,
            line.to,
            Decoration.mark({ class: "cm-task-done" }),
          );
        }
      }

      if (line.to >= to) {
        break;
      }
      pos = line.to + 1;
    }
  }

  return builder.finish();
}

export const taskCheckboxExtension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildCheckboxDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildCheckboxDecorations(update.view);
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
  },
);
