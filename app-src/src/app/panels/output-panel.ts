import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

import { Options } from '../core/options';
import { parse, pretty } from '../core/sexpr';
import { Solver } from '../core/solver';
import { BrowserCvc5 } from '../core/wasm';
import { Workspace } from '../core/workspace';

@Component({
  selector: 'app-output-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (solver.run(); as run) {
      <div class="bar">
        <span class="summary">
          @for (count of counts(); track count.label) {
            <span class="chip" [attr.data-kind]="count.kind">{{ count.n }} {{ count.label }}</span>
          }
        </span>
        <span class="spacer"></span>
        <span class="meta">
          {{ run.engine === 'server' ? 'Server' : 'Browser' }}
          @if (run.status === 'running') {
            · {{ elapsed() }}
          } @else if (run.seconds !== null) {
            · {{ run.seconds.toFixed(2) }} s
          }
        </span>
        <button
          type="button"
          class="icon-btn"
          [attr.aria-pressed]="raw()"
          [title]="raw() ? 'Show the results' : 'Show the output of cvc5 as it is'"
          [attr.aria-label]="raw() ? 'Show the results' : 'Show the output of cvc5 as it is'"
          (click)="raw.set(!raw())"
        >
          <i class="codicon codicon-output" aria-hidden="true"></i>
        </button>
        <button
          type="button"
          class="icon-btn"
          title="Copy the output"
          aria-label="Copy the output"
          (click)="copy()"
        >
          <i class="codicon codicon-copy" aria-hidden="true"></i>
        </button>
      </div>

      @if (run.status === 'running' && browser.state() === 'loading') {
        <div class="loading">
          <span>Downloading cvc5 for your browser, once…</span>
          @let progress = browser.progress();
          @if (progress === null) {
            <progress></progress>
          } @else {
            <progress max="1" [value]="progress"></progress>
            <span class="muted">{{ (progress * 100).toFixed(0) }}%</span>
          }
        </div>
      }

      @if (raw()) {
        <pre class="raw">{{ run.output || ' ' }}</pre>
      } @else {
        <div class="items">
          @for (item of solver.result()?.items ?? []; track $index) {
            @switch (item.kind) {
              @case ('answer') {
                <div class="answer" [attr.data-answer]="item.answer">
                  <span class="pill">{{ item.answer }}</span>
                  @if (item.line !== null) {
                    <button type="button" class="link line" (click)="ws.revealLine(item.line)">
                      line {{ item.line }}
                    </button>
                  }
                  <span class="spacer"></span>
                  @if (item.answer === 'unsat') {
                    <button
                      type="button"
                      class="btn btn-small"
                      title="Make a proof and check it"
                      (click)="ws.prove()"
                    >
                      <i class="codicon codicon-verified" aria-hidden="true"></i> Prove
                    </button>
                  }
                </div>
              }
              @case ('model') {
                <section class="card">
                  <h4>Model</h4>
                  <table>
                    @for (entry of item.entries; track $index) {
                      <tr>
                        <th class="mono">
                          {{ entry.name }}
                          @if (entry.params) {
                            <span class="params">({{ entry.params }})</span>
                          }
                        </th>
                        <td class="mono sort">{{ entry.sort }}</td>
                        <td class="mono value">{{ entry.value }}</td>
                      </tr>
                    }
                  </table>
                </section>
              }
              @case ('values') {
                <section class="card">
                  <h4>Values</h4>
                  <table>
                    @for (pair of item.pairs; track $index) {
                      <tr>
                        <th class="mono">{{ pair.term }}</th>
                        <td class="mono value">{{ pair.value }}</td>
                      </tr>
                    }
                  </table>
                </section>
              }
              @case ('solution') {
                <section class="card">
                  <h4>
                    Solution
                    @if (item.line !== null) {
                      <button type="button" class="link line" (click)="ws.revealLine(item.line)">
                        line {{ item.line }}
                      </button>
                    }
                  </h4>
                  <pre class="mono code">{{ prettyText(item.text) }}</pre>
                </section>
              }
              @case ('error') {
                <div class="notice notice-error">
                  <i class="codicon codicon-error" aria-hidden="true"></i>
                  <span class="message">
                    @if (item.line !== null) {
                      <button
                        type="button"
                        class="link"
                        (click)="ws.revealLine(item.line, item.column ?? 1)"
                      >
                        Line {{ item.line
                        }}{{ item.column ? ', column ' + item.column : '' }}</button
                      >:
                    }
                    {{ item.message }}
                  </span>
                </div>
              }
              @case ('timeout') {
                <div class="notice notice-warning">
                  <i class="codicon codicon-watch" aria-hidden="true"></i>
                  <span>
                    cvc5 reached the time limit of {{ options.timeLimit() }} s.
                    <button type="button" class="link" (click)="ws.activeTab.set('options')">
                      Raise it
                    </button>
                  </span>
                </div>
              }
              @case ('text') {
                <p class="text">{{ item.text }}</p>
              }
              @default {
                <pre class="mono code">{{ $any(item).text }}</pre>
              }
            }
          }
          @if (run.status === 'running') {
            <div class="running">
              <span class="spinner"></span>
              <span>cvc5 is running…</span>
              <button type="button" class="btn btn-small" (click)="solver.stop()">Stop</button>
            </div>
          } @else if (run.status === 'stopped') {
            <p class="muted end">Stopped.</p>
          } @else if (run.status === 'failed') {
            <div class="notice notice-error">
              <i class="codicon codicon-error" aria-hidden="true"></i>
              <span>
                {{ run.message }}
                @if (run.engine === 'server') {
                  <button type="button" class="link" (click)="runInBrowser()">
                    Run in your browser
                  </button>
                }
              </span>
            </div>
          } @else if ((solver.result()?.items ?? []).length === 0) {
            <p class="muted end">cvc5 printed nothing.</p>
          }
        </div>
      }
    } @else {
      <div class="empty">
        <i class="codicon codicon-play-circle" aria-hidden="true"></i>
        <p>
          Run the problem to see what cvc5 answers: <kbd>{{ mod }}</kbd> + <kbd>Enter</kbd>
        </p>
        <p class="muted small">
          {{
            solver.engine() === 'server'
              ? 'cvc5 runs on the cvc5 web service.'
              : 'cvc5 runs in your browser.'
          }}
        </p>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .bar {
      position: sticky;
      top: 0;
      z-index: 1;
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 40px;
      padding: 4px 6px 4px 12px;
      border-bottom: 1px solid var(--border);
      background: var(--surface-0);
    }
    .spacer {
      flex: 1;
    }
    .summary {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .chip {
      padding: 1px 8px;
      border-radius: 10px;
      background: var(--surface-2);
      font-size: 12px;
      font-weight: 600;
    }
    .chip[data-kind='sat'] {
      background: var(--sat-soft);
      color: var(--sat);
    }
    .chip[data-kind='unsat'] {
      background: var(--unsat-soft);
      color: var(--unsat);
    }
    .chip[data-kind='unknown'] {
      background: var(--unknown-soft);
      color: var(--unknown);
    }
    .chip[data-kind='error'] {
      background: var(--failed-soft);
      color: var(--failed);
    }
    .meta {
      color: var(--text-muted);
      font-size: 12px;
      white-space: nowrap;
    }
    .loading {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 10px 12px 0;
      font-size: 13px;
    }
    progress {
      flex: 1;
      accent-color: var(--accent);
    }
    .raw {
      margin: 0;
      padding: 10px 12px;
      font-family: var(--font-mono);
      font-size: 12.5px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .items {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 10px 12px 16px;
    }
    .items .notice {
      margin: 0;
    }
    .answer {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 8px 6px 6px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .pill {
      min-width: 64px;
      padding: 2px 10px;
      border-radius: 4px;
      background: var(--surface-2);
      font-family: var(--font-mono);
      font-weight: 700;
      text-align: center;
    }
    [data-answer='sat'] .pill {
      background: var(--sat-soft);
      color: var(--sat);
    }
    [data-answer='unsat'] .pill {
      background: var(--unsat-soft);
      color: var(--unsat);
    }
    [data-answer='unknown'] .pill,
    [data-answer='infeasible'] .pill,
    [data-answer='fail'] .pill {
      background: var(--unknown-soft);
      color: var(--unknown);
    }
    .line {
      font-size: 12.5px;
    }
    .card {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow: hidden;
    }
    h4 {
      display: flex;
      align-items: baseline;
      gap: 10px;
      margin: 0;
      padding: 6px 10px;
      border-bottom: 1px solid var(--border);
      background: var(--surface-1);
      font-size: 12px;
      font-weight: 650;
      color: var(--text-muted);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    tr + tr {
      border-top: 1px solid var(--border);
    }
    th,
    td {
      padding: 5px 10px;
      text-align: left;
      vertical-align: top;
    }
    th {
      font-weight: 600;
      white-space: nowrap;
    }
    .params,
    .sort {
      color: var(--text-muted);
      font-weight: 400;
    }
    .value {
      width: 100%;
      overflow-wrap: anywhere;
    }
    .code {
      margin: 0;
      padding: 8px 10px;
      font-size: 12.5px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .text {
      margin: 0;
      white-space: pre-wrap;
    }
    .message {
      white-space: pre-wrap;
    }
    .running {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--text-muted);
    }
    .end {
      margin: 0;
    }
    .small {
      font-size: 12.5px;
    }
  `,
})
export class OutputPanel {
  protected readonly solver = inject(Solver);
  protected readonly browser = inject(BrowserCvc5);
  protected readonly options = inject(Options);
  protected readonly ws = inject(Workspace);
  protected readonly raw = signal(false);
  protected readonly mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';

  private readonly now = signal(performance.now());
  protected readonly elapsed = computed(() => {
    const run = this.solver.run();
    return run ? `${((this.now() - run.started) / 1000).toFixed(1)} s` : '';
  });

  /** `2 sat · 1 unsat · 1 error` */
  protected readonly counts = computed(() => {
    const result = this.solver.result();
    if (!result) {
      return [];
    }
    const counts = new Map<string, number>();
    for (const item of result.items) {
      const key = item.kind === 'answer' ? item.answer : item.kind === 'error' ? 'error' : null;
      if (key) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return [...counts].map(([label, n]) => ({
      label: label === 'error' && n > 1 ? 'errors' : label,
      kind: label,
      n,
    }));
  });

  constructor() {
    // The clock of a run.
    let timer: ReturnType<typeof setInterval> | undefined;
    effect(() => {
      clearInterval(timer);
      if (this.solver.busy()) {
        timer = setInterval(() => this.now.set(performance.now()), 100);
      }
    });
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected prettyText(text: string): string {
    const [list] = parse(text);
    if (list?.type !== 'list') {
      return text;
    }
    return list.items.map((item) => pretty(item, 64)).join('\n');
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.solver.run()?.output ?? '');
      this.ws.notify('Output copied.', 'info');
    } catch {
      this.ws.notify('The output could not be copied.', 'error');
    }
  }

  protected runInBrowser(): void {
    this.solver.engine.set('browser');
    this.ws.run();
  }
}
