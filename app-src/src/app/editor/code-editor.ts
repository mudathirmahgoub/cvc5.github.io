import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type * as Monaco from 'monaco-editor/editor';

import { Answer } from '../core/output';
import { DARK_THEME, LIGHT_THEME, loadMonaco } from './monaco-loader';

export interface EditorProblem {
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning';
}

/**
 * Monaco, the editor of VS Code.
 *
 *   <app-code-editor [value]="code()" language="smtlib" (valueChange)="code.set($event)" />
 *   <app-code-editor [value]="proof" language="smtlib" [readOnly]="true" />
 */
@Component({
  selector: 'app-code-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!--
      Monaco opens its menus inside this element, outside the editor that
      carries its theme colors. "monaco-component" gives them those colors.
    -->
    <div #host class="host monaco-component"></div>
    @switch (state()) {
      @case ('loading') {
        <div class="veil"><span class="spinner"></span> Loading the editor…</div>
      }
      @case ('failed') {
        <div class="veil" role="alert">
          The editor could not be loaded.
          <button type="button" class="link" (click)="create()">Try again</button>
        </div>
      }
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      height: 100%;
      min-height: 0;
    }
    .host {
      height: 100%;
    }
    .veil {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      color: var(--text-muted);
    }
  `,
})
export class CodeEditor {
  readonly value = input('');
  readonly language = input('smtlib');
  readonly readOnly = input(false);
  readonly dark = input(false);
  readonly ariaLabel = input('Problem');
  /** Errors of cvc5, underlined in the text. */
  readonly problems = input<EditorProblem[]>([]);
  /** Answers of cvc5, shown after the line of their query. */
  readonly answers = input<{ line: number; answer: Answer }[]>([]);
  /** Position to scroll to; `seq` tells two requests for the same position apart. */
  readonly reveal = input<{ line: number; column: number; seq: number } | null>(null);

  readonly valueChange = output<string>();
  /** Ctrl+Enter or Cmd+Enter. */
  readonly run = output<void>();
  /** Ctrl+Shift+Enter or Cmd+Shift+Enter. */
  readonly prove = output<void>();
  readonly cursorChange = output<{ line: number; column: number }>();

  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  private readonly ready = computed(() => this.state() === 'ready');
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');

  private monaco!: typeof Monaco;
  private editor!: Monaco.editor.IStandaloneCodeEditor;
  private inline!: Monaco.editor.IEditorDecorationsCollection;
  /** True while the app, not the user, changes the text. */
  private applying = false;
  private destroyed = false;

  constructor() {
    afterNextRender(() => void this.create());
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      if (this.ready()) {
        this.editor.getModel()?.dispose();
        this.editor.dispose();
      }
    });

    effect(() => {
      const value = this.value();
      if (this.ready() && value !== this.editor.getValue()) {
        this.applying = true;
        const model = this.editor.getModel()!;
        if (this.readOnly()) {
          model.setValue(value);
        } else {
          // Undo goes back to the text before a change made by the app,
          // e.g. an example opened by mistake. (Edits are refused in read-only editors.)
          this.editor.executeEdits('app', [{ range: model.getFullModelRange(), text: value }]);
          this.editor.pushUndoStop();
        }
        this.applying = false;
        this.editor.setPosition({ lineNumber: 1, column: 1 });
        this.editor.setScrollTop(0);
      }
    });

    effect(() => {
      const language = this.language();
      if (this.ready()) {
        this.monaco.editor.setModelLanguage(this.editor.getModel()!, language);
      }
    });

    effect(() => {
      const readOnly = this.readOnly();
      if (this.ready()) {
        this.editor.updateOptions({ readOnly });
      }
    });

    effect(() => {
      const dark = this.dark();
      if (this.ready()) {
        this.monaco.editor.setTheme(dark ? DARK_THEME : LIGHT_THEME);
      }
    });

    effect(() => {
      const problems = this.problems();
      if (this.ready()) {
        this.showProblems(problems);
      }
    });

    effect(() => {
      const answers = this.answers();
      if (this.ready()) {
        this.showAnswers(answers);
      }
    });

    effect(() => {
      const target = this.reveal();
      if (!target || !this.ready()) {
        return;
      }
      const model = this.editor.getModel()!;
      const lineNumber = Math.min(Math.max(target.line, 1), model.getLineCount());
      const column = Math.min(Math.max(target.column, 1), model.getLineMaxColumn(lineNumber));
      this.editor.setPosition({ lineNumber, column });
      this.editor.revealPositionInCenter({ lineNumber, column });
      // On a touch screen, focusing would open the keyboard over the results.
      if (!window.matchMedia('(pointer: coarse)').matches) {
        this.editor.focus();
      }
    });
  }

  protected async create(): Promise<void> {
    this.state.set('loading');
    try {
      this.monaco = await loadMonaco();
    } catch (error) {
      console.error(error);
      this.state.set('failed');
      return;
    }
    if (this.destroyed) {
      return;
    }
    const monaco = this.monaco;
    const css = getComputedStyle(document.documentElement);
    // On a phone, every column of the margin is taken from the code.
    const compact = window.matchMedia('(max-width: 639px)').matches;
    this.editor = monaco.editor.create(this.host().nativeElement, {
      value: this.value(),
      language: this.language(),
      readOnly: this.readOnly(),
      theme: this.dark() ? DARK_THEME : LIGHT_THEME,
      ariaLabel: this.ariaLabel(),
      fontFamily: css.getPropertyValue('--font-mono').trim() || 'monospace',
      fontSize: parseFloat(css.getPropertyValue('--editor-font-size')) || 13.5,
      tabSize: 2,
      detectIndentation: false,
      lineNumbersMinChars: compact ? 3 : 4,
      folding: !compact,
      automaticLayout: true,
      // Hovers and suggestions may extend over the neighboring panels.
      fixedOverflowWidgets: true,
      minimap: { enabled: false },
      stickyScroll: { enabled: false },
      scrollBeyondLastLine: false,
      padding: { top: 8, bottom: 8 },
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: 'active' },
      renderValidationDecorations: 'on',
    });
    this.inline = this.editor.createDecorationsCollection();

    this.editor.onDidChangeModelContent(() => {
      if (!this.applying) {
        this.valueChange.emit(this.editor.getValue());
      }
    });
    this.editor.onDidChangeCursorPosition((event) => {
      this.cursorChange.emit({ line: event.position.lineNumber, column: event.position.column });
    });
    this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => this.run.emit());
    this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter, () =>
      this.prove.emit(),
    );
    this.state.set('ready');
  }

  private showProblems(problems: EditorProblem[]): void {
    const model = this.editor.getModel()!;
    this.monaco.editor.setModelMarkers(
      model,
      'cvc5',
      problems
        .filter((problem) => problem.line >= 1 && problem.line <= model.getLineCount())
        .map((problem) => {
          // The word at the place of the error, or the rest of the line.
          const word = model.getWordAtPosition({
            lineNumber: problem.line,
            column: problem.column,
          });
          return {
            severity:
              problem.severity === 'error'
                ? this.monaco.MarkerSeverity.Error
                : this.monaco.MarkerSeverity.Warning,
            source: 'cvc5',
            message: problem.message,
            startLineNumber: problem.line,
            startColumn: word?.startColumn ?? problem.column,
            endLineNumber: problem.line,
            endColumn: word?.endColumn ?? model.getLineMaxColumn(problem.line),
          };
        }),
    );
  }

  /** `(check-sat)  sat`: each answer after its query, until the text changes. */
  private showAnswers(answers: { line: number; answer: Answer }[]): void {
    const model = this.editor.getModel()!;
    this.inline.set(
      answers
        .filter((answer) => answer.line <= model.getLineCount())
        .map(({ line, answer }) => {
          // The answer goes after the query, which may end on a later line.
          const end = model.getLineMaxColumn(line);
          return {
            range: new this.monaco.Range(line, end, line, end),
            options: {
              // The range is empty: the answer is drawn after the end of the line.
              showIfCollapsed: true,
              after: {
                content: answer === 'solution' ? 'solved' : answer,
                inlineClassName: `cvc5-answer cvc5-answer-${answer}`,
              },
              stickiness: this.monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
              overviewRuler: {
                color: answer === 'sat' ? '#2a8a3e' : answer === 'unsat' ? '#2c7a96' : '#9a6700',
                position: this.monaco.editor.OverviewRulerLane.Right,
              },
            },
          };
        }),
    );
  }
}
