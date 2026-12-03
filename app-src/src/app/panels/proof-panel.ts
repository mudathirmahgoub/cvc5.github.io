import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';

import { CheckStatus, ProofResults } from '../core/api';
import { BrowserCheckers } from '../core/browser-checkers';
import { FORMATS, ProofJob, Prover } from '../core/prover';
import { Solver } from '../core/solver';
import { ThemeService } from '../core/theme';
import { BrowserCvc5 } from '../core/wasm';
import { Workspace } from '../core/workspace';
import { CodeEditor } from '../editor/code-editor';
import { DOT, SMTLIB } from '../editor/smtlib-language';
import { DotGraph } from './dot-graph';

/** What each verdict of a checker means. */
export const VERDICTS: Record<
  CheckStatus,
  { label: string; icon: string; tone: string; help: string }
> = {
  pending: {
    label: 'Waiting',
    icon: 'codicon-circle-large',
    tone: 'muted',
    help: 'Waits for the proof.',
  },
  running: { label: 'Checking', icon: 'codicon-loading', tone: 'muted', help: 'Checks the proof.' },
  valid: {
    label: 'Valid',
    icon: 'codicon-pass-filled',
    tone: 'passed',
    help: 'Every step of the proof is correct.',
  },
  incomplete: {
    label: 'Valid, with holes',
    icon: 'codicon-pass',
    tone: 'unknown',
    help: 'The steps it checked are correct; some steps are trusted without a check.',
  },
  invalid: {
    label: 'Rejected',
    icon: 'codicon-error',
    tone: 'failed',
    help: 'A step of the proof did not check.',
  },
  unsupported: {
    label: 'Not supported',
    icon: 'codicon-circle-slash',
    tone: 'muted',
    help: 'The proof uses a theory this checker does not cover.',
  },
  timeout: {
    label: 'Timed out',
    icon: 'codicon-watch',
    tone: 'unknown',
    help: 'The checker ran out of time.',
  },
  error: {
    label: 'Error',
    icon: 'codicon-warning',
    tone: 'failed',
    help: 'The checker could not run.',
  },
  skipped: {
    label: 'Skipped',
    icon: 'codicon-debug-step-over',
    tone: 'muted',
    help: 'There was no proof to check.',
  },
};

const CHECKER_LINKS: Record<string, string> = {
  ethos: 'https://github.com/cvc5/ethos',
  logos: 'https://github.com/cvc5/logos',
  kairos: 'https://github.com/ajreynol/kairos',
  carcara: 'https://github.com/ufmg-smite/carcara',
};

@Component({
  selector: 'app-proof-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CodeEditor, DotGraph],
  template: `
    <div class="controls">
      <div class="row">
        <div class="segmented" role="radiogroup" aria-label="Proof format">
          @for (format of formats; track format.id) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="prover.format() === format.id"
              [title]="format.description"
              (click)="prover.format.set(format.id)"
            >
              {{ format.label }}
            </button>
          }
        </div>
        <span class="spacer"></span>
        <button
          type="button"
          class="btn"
          [class.btn-primary]="!prover.busy()"
          [class.btn-danger]="prover.busy()"
          (click)="ws.prove()"
        >
          <i
            class="codicon"
            [class.codicon-verified]="!prover.busy()"
            [class.codicon-debug-stop]="prover.busy()"
            aria-hidden="true"
          ></i>
          {{ prover.busy() ? 'Stop' : 'Prove' }}
        </button>
      </div>
      <p class="help">
        {{ formatInfo().description }}
        {{
          solver.engine() === 'browser'
            ? 'Made and checked in your browser.'
            : 'Made and checked on the web service.'
        }}
      </p>
      @if (prover.available().length > 0) {
        <div class="checkers" role="group" aria-label="Checkers">
          @for (checker of prover.available(); track checker.name) {
            <label class="checker" [title]="checker.description">
              <input
                type="checkbox"
                [checked]="!prover.disabled().includes(checker.name)"
                (change)="prover.toggle(checker.name)"
              />
              <span class="name">{{ title(checker.name) }}</span>
              <span class="muted">{{ checker.description }}</span>
            </label>
          }
        </div>
      } @else if (prover.checkersFailed()) {
        <p class="help warn">
          The web service could not be reached.
          <button type="button" class="link" (click)="solver.engine.set('browser')">
            Check proofs in your browser
          </button>
        </p>
      }
    </div>

    @if (prover.job(); as job) {
      @if (job.status === 'failed') {
        <div class="notice notice-error">
          <i class="codicon codicon-error" aria-hidden="true"></i><span>{{ job.message }}</span>
          @if (job.unreachable) {
            <button type="button" class="link" (click)="proveInBrowser()">
              Prove in your browser
            </button>
          }
        </div>
      }
      @if (job.results; as results) {
        <div class="summary">
          @if (results.result) {
            <span class="pill" [attr.data-answer]="results.result">{{ results.result }}</span>
          }
          <span class="muted">{{ details(job, results) }}</span>
        </div>

        @if (results.checks.length > 0) {
          <ul class="verdicts">
            @for (check of results.checks; track check.checker) {
              <li class="verdict" [attr.data-tone]="verdicts[check.status].tone">
                <div class="verdict-head">
                  <i
                    class="codicon {{ verdicts[check.status].icon }}"
                    [class.codicon-modifier-spin]="check.status === 'running'"
                    aria-hidden="true"
                  ></i>
                  <a
                    class="checker-name"
                    [href]="links[check.checker]"
                    target="_blank"
                    rel="noopener"
                    >{{ title(check.checker) }}</a
                  >
                  <span class="status">{{ verdicts[check.status].label }}</span>
                  <span class="spacer"></span>
                  @if (check.seconds) {
                    <span class="muted time">{{ check.seconds.toFixed(2) }} s</span>
                  }
                </div>
                <p class="verdict-help">
                  {{
                    check.status === 'skipped' && check.output
                      ? check.output
                      : check.status === 'running' && checkers.loading().includes(check.checker)
                        ? 'Downloading ' + title(check.checker) + '.'
                        : verdicts[check.status].help
                  }}
                </p>
                @if (check.output && check.status !== 'skipped' && check.status !== 'valid') {
                  <details>
                    <summary>Output of {{ title(check.checker) }}</summary>
                    <pre>{{ check.output }}</pre>
                  </details>
                }
              </li>
            }
          </ul>
        }

        @if (results.proof) {
          <div class="viewer">
            <div class="viewer-bar">
              <span class="viewer-title">Proof</span>
              @if (results.format === 'dot') {
                <div class="segmented small" role="radiogroup" aria-label="Show the proof as">
                  <button
                    type="button"
                    role="radio"
                    [attr.aria-checked]="dotView() === 'graph'"
                    (click)="dotView.set('graph')"
                  >
                    Graph
                  </button>
                  <button
                    type="button"
                    role="radio"
                    [attr.aria-checked]="dotView() === 'text'"
                    (click)="dotView.set('text')"
                  >
                    Text
                  </button>
                </div>
              }
              <span class="spacer"></span>
              @if (results.proofTruncated) {
                <span class="muted cut">Cut at {{ size(results.proof.length) }}</span>
              }
              <button
                type="button"
                class="icon-btn"
                title="Copy the proof"
                aria-label="Copy the proof"
                (click)="copy(results.proof)"
              >
                <i class="codicon codicon-copy" aria-hidden="true"></i>
              </button>
              @if (prover.proofUrl(); as url) {
                <a
                  class="icon-btn"
                  [href]="url"
                  [attr.download]="'proof.' + results.format"
                  title="Download the whole proof"
                  aria-label="Download the whole proof"
                >
                  <i class="codicon codicon-desktop-download" aria-hidden="true"></i>
                </a>
              }
            </div>
            <div class="viewer-body">
              @if (results.format === 'dot' && dotView() === 'graph') {
                <app-dot-graph [dot]="results.proof" />
              } @else {
                <app-code-editor
                  [value]="results.proof"
                  [language]="results.format === 'dot' ? dot : smtlib"
                  [readOnly]="true"
                  [dark]="themes.theme() === 'dark'"
                  ariaLabel="Proof"
                />
              }
            </div>
          </div>
        }

        @if (cvc5Output(); as text) {
          <details class="cvc5-output" [open]="!results.proof">
            <summary>Output of cvc5</summary>
            <pre>{{ text }}</pre>
          </details>
        }
      } @else if (job.status === 'running') {
        <div class="empty">
          <span class="spinner"></span>
          <p>cvc5 is making a proof…</p>
        </div>
      }
    } @else {
      <div class="empty">
        <i class="codicon codicon-verified" aria-hidden="true"></i>
        <p>
          When a problem is unsat, cvc5 can give a proof. Independent checkers then confirm every
          step.
        </p>
        <p class="muted small">
          <kbd>{{ mod }}</kbd> + <kbd>Shift</kbd> + <kbd>Enter</kbd>
        </p>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100%;
    }
    .controls {
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .spacer {
      flex: 1;
    }
    .help {
      margin: 6px 0 0;
      color: var(--text-muted);
      font-size: 12.5px;
    }
    .help.warn {
      color: var(--unknown);
    }
    .checkers {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 10px;
    }
    .checker {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 13px;
      cursor: pointer;
    }
    .checker input {
      translate: 0 3px;
    }
    .checker .name {
      font-weight: 600;
    }
    .checker .muted {
      font-size: 12.5px;
    }
    .summary {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px 0;
      font-size: 12.5px;
    }
    .pill {
      padding: 2px 10px;
      border-radius: 4px;
      background: var(--surface-2);
      font-family: var(--font-mono);
      font-weight: 700;
    }
    .pill[data-answer='unsat'] {
      background: var(--unsat-soft);
      color: var(--unsat);
    }
    .pill[data-answer='sat'] {
      background: var(--sat-soft);
      color: var(--sat);
    }
    .verdicts {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 8px;
      margin: 0;
      padding: 10px 12px 0;
      list-style: none;
    }
    .verdict {
      padding: 8px 10px;
      border: 1px solid var(--border);
      border-left: 3px solid var(--border-strong);
      border-radius: var(--radius);
    }
    .verdict[data-tone='passed'] {
      border-left-color: var(--passed);
    }
    .verdict[data-tone='failed'] {
      border-left-color: var(--failed);
    }
    .verdict[data-tone='unknown'] {
      border-left-color: var(--unknown);
    }
    .verdict-head {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    [data-tone='passed'] .verdict-head .codicon,
    [data-tone='passed'] .status {
      color: var(--passed);
    }
    [data-tone='failed'] .verdict-head .codicon,
    [data-tone='failed'] .status {
      color: var(--failed);
    }
    [data-tone='unknown'] .verdict-head .codicon,
    [data-tone='unknown'] .status {
      color: var(--unknown);
    }
    [data-tone='muted'] .verdict-head .codicon {
      color: var(--text-faint);
    }
    .checker-name {
      color: var(--text);
      font-weight: 650;
      text-decoration: none;
    }
    .checker-name:hover {
      text-decoration: underline;
    }
    .status {
      font-weight: 600;
      font-size: 13px;
    }
    .time {
      font-size: 12px;
    }
    .verdict-help {
      margin: 4px 0 0;
      color: var(--text-muted);
      font-size: 12.5px;
    }
    details {
      margin-top: 6px;
      font-size: 12.5px;
    }
    summary {
      color: var(--text-muted);
      cursor: pointer;
    }
    pre {
      max-height: 220px;
      margin: 6px 0 0;
      padding: 8px;
      overflow: auto;
      border-radius: 4px;
      background: var(--surface-1);
      font-family: var(--font-mono);
      font-size: 12px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .viewer {
      display: flex;
      flex-direction: column;
      height: clamp(260px, 55vh, 640px);
      margin: 10px 12px 0;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow: hidden;
    }
    .viewer-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 2px 4px 2px 10px;
      border-bottom: 1px solid var(--border);
      background: var(--surface-1);
    }
    .viewer-title {
      font-size: 12px;
      font-weight: 650;
      color: var(--text-muted);
    }
    .cut {
      font-size: 12px;
    }
    .viewer-body {
      flex: 1;
      min-height: 0;
    }
    .cvc5-output {
      margin: 10px 12px 12px;
    }
    .segmented.small button {
      height: 24px;
      padding: 0 8px;
      font-size: 12px;
    }
    .small {
      font-size: 12.5px;
    }
  `,
})
export class ProofPanel {
  protected readonly prover = inject(Prover);
  protected readonly ws = inject(Workspace);
  protected readonly solver = inject(Solver);
  protected readonly cvc5 = inject(BrowserCvc5);
  protected readonly checkers = inject(BrowserCheckers);
  protected readonly themes = inject(ThemeService);
  protected readonly formats = FORMATS;
  protected readonly verdicts = VERDICTS;
  protected readonly links = CHECKER_LINKS;
  protected readonly smtlib = SMTLIB;
  protected readonly dot = DOT;
  protected readonly dotView = signal<'graph' | 'text'>('graph');
  protected readonly mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';

  protected readonly formatInfo = computed(() =>
    FORMATS.find((f) => f.id === this.prover.format())!,
  );
  /** What cvc5 printed besides the proof and its answer. */
  protected readonly cvc5Output = computed(() => {
    const output = this.prover.job()?.results?.output?.trim() ?? '';
    return output === 'unsat' ? '' : output;
  });

  constructor() {
    // The checkers of the web service, when cvc5 runs there; those in the browser are known.
    effect(() => {
      if (this.solver.engine() === 'server') {
        untracked(() => void this.prover.loadCheckers());
      }
    });
  }

  /** `2 kB proof · cvc5 0.12 s · in your browser` */
  protected details(job: ProofJob, results: ProofResults): string {
    const parts: string[] = [];
    if (results.proofChars > 0) {
      parts.push(`${this.size(results.proofChars)} proof`);
    }
    if (results.seconds) {
      parts.push(`cvc5 ${results.seconds.toFixed(2)} s`);
    }
    if (job.engine === 'browser') {
      parts.push('in your browser');
      if (job.status === 'running' && this.cvc5.state() === 'loading') {
        const progress = this.cvc5.progress();
        parts.push(
          progress === null
            ? 'downloading cvc5'
            : `downloading cvc5, ${(progress * 100).toFixed(0)}%`,
        );
      }
    }
    return parts.join(' · ');
  }

  protected proveInBrowser(): void {
    this.solver.engine.set('browser');
    this.ws.prove();
  }

  protected title(name: string): string {
    return name.charAt(0).toUpperCase() + name.slice(1);
  }

  protected size(chars: number): string {
    return chars < 1000
      ? `${chars} characters`
      : chars < 1_000_000
        ? `${(chars / 1000).toFixed(0)} kB`
        : `${(chars / 1_000_000).toFixed(1)} MB`;
  }

  protected async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.ws.notify('Proof copied.', 'info');
    } catch {
      this.ws.notify('The proof could not be copied.', 'error');
    }
  }
}
