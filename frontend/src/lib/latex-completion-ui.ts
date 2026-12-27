import {
  acceptCompletion,
  closeCompletion,
  completionStatus,
  currentCompletions,
  selectedCompletionIndex,
  setSelectedCompletion,
} from '@codemirror/autocomplete';
import { indentMore, indentLess } from '@codemirror/commands';
import { Prec, type EditorSelection, type Text } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap, type ViewUpdate } from '@codemirror/view';

function acceptSelected(view: EditorView): boolean {
  if (acceptCompletion(view)) return true;
  if (selectedCompletionIndex(view.state) === null && currentCompletions(view.state).length) {
    view.dispatch({ effects: setSelectedCompletion(0) });
    return acceptCompletion(view);
  }
  return false;
}

// The automatic completion query is asynchronous (especially for imported macros). If Tab
// arrives during that query, keep focus and accept it as soon as the list is ready rather than
// detaching the editor focus or indenting before the first suggestion becomes available.
const tabAcceptance = ViewPlugin.fromClass(
  class {
    private pending: { doc: Text; selection: EditorSelection } | undefined;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(private readonly view: EditorView) {}

    run(): boolean {
      const view = this.view;
      if (view.state.readOnly) return false;
      this.cancel();
      if (acceptSelected(view)) return true;
      if (completionStatus(view.state) !== 'pending') return indentMore(view);
      this.pending = { doc: view.state.doc, selection: view.state.selection };
      this.timer = setTimeout(() => this.finish(true), 1200);
      return true;
    }

    update(update: ViewUpdate): void {
      if (!this.pending) return;
      if (update.docChanged || update.selectionSet || !this.view.hasFocus) {
        this.cancel();
        return;
      }
      if (completionStatus(update.state) !== 'pending' || currentCompletions(update.state).length) {
        // CodeMirror prohibits dispatch inside its current update cycle.
        queueMicrotask(() => this.finish(false));
      }
    }

    private finish(timedOut: boolean): void {
      const view = this.view;
      const pending = this.pending;
      if (!pending) return;
      if (
        !view.hasFocus ||
        view.state.doc !== pending.doc ||
        !view.state.selection.eq(pending.selection)
      ) {
        this.cancel();
        return;
      }
      if (
        !timedOut &&
        completionStatus(view.state) === 'pending' &&
        !currentCompletions(view.state).length
      ) {
        return;
      }
      this.cancel();
      if (!acceptSelected(view)) {
        if (timedOut) closeCompletion(view);
        indentMore(view);
      }
    }

    cancel(): void {
      this.pending = undefined;
      clearTimeout(this.timer);
      this.timer = undefined;
    }

    destroy(): void {
      this.cancel();
    }
  },
);

export function latexCompletionUI() {
  return [
    tabAcceptance,
    Prec.highest(
      keymap.of([
        {
          key: 'Tab',
          run: (view) => view.plugin(tabAcceptance)?.run() ?? false,
          shift: indentLess,
        },
        // Keep CodeMirror's native Escape handling, including its accessible Escape+Tab focus exit,
        // but make sure it cannot trigger an old queued Tab fallback after the popup closes.
        {
          key: 'Escape',
          run: (view) => {
            view.plugin(tabAcceptance)?.cancel();
            return false;
          },
        },
      ]),
    ),
    // The regular editor theme has priority over CodeMirror's default light base theme, whose
    // white tooltip combined with inherited dark-mode text previously made suggestions invisible.
    // CSS custom properties keep this popup correct when the app changes theme without reopening
    // the document.
    EditorView.theme({
      '.cm-tooltip.cm-tooltip-autocomplete, .cm-tooltip.cm-completionInfo': {
        backgroundColor: 'var(--soft)',
        color: 'var(--ink)',
        border: '1px solid var(--line)',
        borderRadius: '6px',
        boxShadow: '0 5px 16px #0003',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul': {
        minWidth: 'min(250px, 85vw)',
        maxWidth: 'min(440px, 88vw)',
        maxHeight: 'min(16em, 38vh)',
        color: 'var(--ink)',
      },
      '.cm-tooltip.cm-tooltip-autocomplete ul li': {
        color: 'var(--ink)',
        padding: '4px 8px',
      },
      '.cm-tooltip.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: 'var(--selected)',
        color: 'var(--accent)',
        boxShadow: 'inset 3px 0 var(--accent)',
      },
      '.cm-tooltip.cm-tooltip-autocomplete .cm-completionDetail': {
        color: 'var(--muted)',
      },
      '.cm-tooltip.cm-tooltip-autocomplete li[aria-selected] .cm-completionDetail': {
        color: 'var(--ink)',
      },
    }),
  ];
}
