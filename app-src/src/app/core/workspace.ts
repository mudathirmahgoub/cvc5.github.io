import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { Cvc5Api, Example } from './api';
import { Examples, VARIANTS } from './examples';
import { Options } from './options';
import { Prover } from './prover';
import { decode, encode, route } from './share';
import { isSygus, logicOf } from './sexpr';
import { Solver } from './solver';
import { readStored, writeStored } from './storage';

export type PanelTab = 'output' | 'proof' | 'options';

export interface Toast {
  text: string;
  kind: 'info' | 'error';
}

/** The API version of an example shown instead of the problem: C++, Python, ... */
export interface VariantView {
  key: string;
  label: string;
  language: string;
  path: string;
  code: string | null;
  failed: boolean;
}

const DRAFT_KEY = 'cvc5.draft';

export const WELCOME = `; Welcome to cvc5 online. Press Run (Ctrl+Enter), or open an example.
(set-logic QF_LIA)
(declare-const x Int)
(declare-const y Int)
(assert (and (> x 0) (> y 0) (= (+ x y) 10)))
(assert (> x (* 2 y)))
(check-sat)
(get-model)

(assert (< x 5))
(check-sat)
`;

/** The problem being edited, and what the user does with it. */
@Injectable({ providedIn: 'root' })
export class Workspace {
  private readonly api = inject(Cvc5Api);
  private readonly examples = inject(Examples);
  private readonly options = inject(Options);
  readonly solver = inject(Solver);
  readonly prover = inject(Prover);

  private readonly draft = readStored<{ code: string; name: string }>(DRAFT_KEY);
  readonly code = signal(this.draft?.code ?? WELCOME);
  readonly name = signal(this.draft?.name ?? 'problem.smt2');
  /** The example the problem comes from, for its API versions. */
  readonly example = signal<Example | null>(null);
  readonly variant = signal<VariantView | null>(null);
  readonly activeTab = signal<PanelTab>('output');
  readonly loading = signal(false);
  readonly toast = signal<Toast | null>(null);
  readonly reveal = signal<{ line: number; column: number; seq: number } | null>(null);
  /** What the status bar sums up. */
  readonly lastAction = signal<'run' | 'prove' | null>(null);

  readonly language = computed<'smt2' | 'sygus2'>(() =>
    this.name().endsWith('.sy') || isSygus(this.code()) ? 'sygus2' : 'smt2',
  );
  readonly logic = computed(() => logicOf(this.code()));

  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;

  constructor() {
    // The draft survives reloads.
    effect(() => {
      const draft = { code: this.code(), name: this.name() };
      const timer = setTimeout(() => writeStored(DRAFT_KEY, draft), 300);
      return () => clearTimeout(timer);
    });
  }

  start(): void {
    void this.examples.load();
    void this.openRoute(location.hash);
    window.addEventListener('hashchange', () => void this.openRoute(location.hash));
  }

  edit(code: string): void {
    this.code.set(code);
    // The link no longer opens what is in the editor.
    if (location.hash) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  run(): void {
    if (this.solver.busy()) {
      this.solver.stop();
      return;
    }
    // The answers are shown in the problem.
    this.variant.set(null);
    this.activeTab.set('output');
    this.lastAction.set('run');
    void this.solver.start(this.code(), this.language());
  }

  prove(): void {
    if (this.prover.busy()) {
      this.prover.stop();
      return;
    }
    this.variant.set(null);
    this.activeTab.set('proof');
    this.lastAction.set('prove');
    void this.prover.prove(this.code(), this.language());
  }

  async openExample(example: Example): Promise<void> {
    this.loading.set(true);
    try {
      const code = await this.examples.file(example.path);
      this.setProblem(code, example.path.split('/').pop()!, example);
      history.replaceState(
        null,
        '',
        `${location.pathname}${location.search}#example=${example.path}`,
      );
    } catch (error) {
      this.notify(
        error instanceof Error ? error.message : 'The example could not be loaded.',
        'error',
      );
    } finally {
      this.loading.set(false);
    }
  }

  /** Shows the API version of the example (`cpp`, `python`, ...), or the problem (null). */
  async showVariant(key: string | null): Promise<void> {
    const example = this.example();
    const info = VARIANTS.find((v) => v.key === key);
    const path = key && example?.variants[key];
    if (!info || !path) {
      this.variant.set(null);
      return;
    }
    const view: VariantView = { ...info, path, code: null, failed: false };
    this.variant.set(view);
    try {
      const code = await this.examples.file(path);
      if (this.variant()?.path === path) {
        this.variant.set({ ...view, code });
      }
    } catch {
      if (this.variant()?.path === path) {
        this.variant.set({ ...view, failed: true });
      }
    }
  }

  newProblem(): void {
    this.setProblem('(set-logic ALL)\n\n(check-sat)\n', 'problem.smt2', null);
    history.replaceState(null, '', location.pathname + location.search);
  }

  async openFile(file: File): Promise<void> {
    if (file.size > 2_000_000) {
      this.notify('The file is too large: the limit is 2 MB.', 'error');
      return;
    }
    this.setProblem(await file.text(), file.name, null);
  }

  download(): void {
    const blob = new Blob([this.code()], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = this.name();
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  /** Copies a link that opens this problem, with its options. */
  async share(): Promise<void> {
    try {
      const data = await encode({
        code: this.code(),
        options: this.options.values(),
        name: this.name(),
      });
      const url = `${location.origin}${location.pathname}#code=${data}`;
      history.replaceState(null, '', url);
      await navigator.clipboard.writeText(url);
      this.notify(
        url.length > 8000
          ? 'Link copied. It is long: some sites may cut it.'
          : 'Link copied: it opens this problem and its options.',
        'info',
      );
    } catch {
      this.notify('The link is in the address bar: copy it from there.', 'info');
    }
  }

  revealLine(line: number, column = 1): void {
    this.variant.set(null);
    this.reveal.set({ line, column, seq: ++this.seq });
  }

  notify(text: string, kind: Toast['kind']): void {
    clearTimeout(this.toastTimer);
    this.toast.set({ text, kind });
    this.toastTimer = setTimeout(() => this.toast.set(null), kind === 'error' ? 8000 : 4000);
  }

  dismissToast(): void {
    clearTimeout(this.toastTimer);
    this.toast.set(null);
  }

  private setProblem(code: string, name: string, example: Example | null): void {
    this.code.set(code);
    this.name.set(name);
    this.example.set(example);
    this.variant.set(null);
    this.lastAction.set(null);
    untracked(() => {
      this.solver.stop();
      this.solver.run.set(null);
      this.prover.stop();
      this.prover.job.set(null);
    });
  }

  private async openRoute(hash: string): Promise<void> {
    const target = route(hash);
    if (target.kind === 'none') {
      return;
    }
    this.loading.set(true);
    try {
      switch (target.kind) {
        case 'shared': {
          const shared = await decode(target.data);
          this.setProblem(shared.code, shared.name ?? 'problem.smt2', null);
          if (shared.options && Object.keys(shared.options).length > 0) {
            this.options.values.set(shared.options);
          }
          break;
        }
        case 'example': {
          await this.examples.load();
          const example = this.examples.find(target.path);
          if (example) {
            const code = await this.examples.file(example.path);
            this.setProblem(code, example.path.split('/').pop()!, example);
          } else {
            this.notify(`There is no example ${target.path}.`, 'error');
          }
          break;
        }
        case 'job': {
          const code = await this.api.job(target.id);
          this.setProblem(code, 'problem.smt2', null);
          break;
        }
      }
    } catch {
      this.notify('The link could not be opened: it may have expired.', 'error');
    } finally {
      this.loading.set(false);
    }
  }
}
