import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import { Examples, VARIANTS } from './core/examples';
import { Options } from './core/options';
import { readStored, writeStored } from './core/storage';
import { ThemeService } from './core/theme';
import { BrowserCvc5 } from './core/wasm';
import { PanelTab, Workspace } from './core/workspace';
import { CodeEditor, EditorProblem } from './editor/code-editor';
import { languageContext } from './editor/smtlib-language';
import { AboutDialog } from './panels/about-dialog';
import { ExamplesPanel } from './panels/examples-panel';
import { OptionsPanel } from './panels/options-panel';
import { OutputPanel } from './panels/output-panel';
import { ProofPanel, VERDICTS } from './panels/proof-panel';

type Layout = 'side' | 'bottom';

interface LayoutPrefs {
  layout?: Layout;
  sideSize?: number;
  bottomSize?: number;
  sidebar?: boolean;
}

const LAYOUT_KEY = 'cvc5.layout';
/** Below this width the results go under the editor and the examples become a drawer. */
const NARROW = '(max-width: 899px)';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AboutDialog, CodeEditor, ExamplesPanel, OptionsPanel, OutputPanel, ProofPanel],
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: {
    '(document:keydown.escape)': 'onEscape()',
    '(document:click)': 'menuOpen.set(false)',
  },
})
export class App {
  protected readonly ws = inject(Workspace);
  protected readonly themes = inject(ThemeService);
  protected readonly options = inject(Options);
  protected readonly examples = inject(Examples);
  protected readonly browser = inject(BrowserCvc5);
  protected readonly solver = this.ws.solver;
  protected readonly prover = this.ws.prover;

  private readonly prefs = readStored<LayoutPrefs>(LAYOUT_KEY) ?? {};
  private readonly narrowQuery = window.matchMedia(NARROW);
  protected readonly narrow = signal(this.narrowQuery.matches);

  private readonly preferredLayout = signal<Layout>(
    this.prefs.layout === 'bottom' ? 'bottom' : 'side',
  );
  protected readonly layout = computed<Layout>(() =>
    this.narrow() ? 'bottom' : this.preferredLayout(),
  );
  private readonly sideSize = signal(this.prefs.sideSize ?? 480);
  private readonly bottomSize = signal(
    this.prefs.bottomSize ?? Math.round(window.innerHeight * 0.42),
  );
  protected readonly panelSize = computed(() =>
    this.layout() === 'side' ? this.sideSize() : this.bottomSize(),
  );
  protected readonly panelMaximized = signal(false);

  /** On a narrow screen the examples start closed, since they cover the editor. */
  protected readonly sidebarOpen = signal(
    this.narrowQuery.matches ? false : (this.prefs.sidebar ?? true),
  );
  protected readonly menuOpen = signal(false);
  protected readonly cursor = signal({ line: 1, column: 1 });

  private readonly workspace = viewChild.required<ElementRef<HTMLElement>>('workspace');
  private readonly about = viewChild.required(AboutDialog);

  protected readonly tabs: { id: PanelTab; label: string; icon: string }[] = [
    { id: 'output', label: 'Output', icon: 'codicon-output' },
    { id: 'proof', label: 'Proof', icon: 'codicon-verified' },
    { id: 'options', label: 'Options', icon: 'codicon-settings' },
  ];

  /** The API versions of the current example, for the tabs above the editor. */
  protected readonly variants = computed(() => {
    const example = this.ws.example();
    return example ? VARIANTS.filter((variant) => example.variants[variant.key]) : [];
  });

  /** Errors of the last run, at their place in the problem, while the problem is the one run. */
  protected readonly problems = computed<EditorProblem[]>(() => {
    const run = this.solver.run();
    if (!run || run.problem !== this.ws.code()) {
      return [];
    }
    return (this.solver.result()?.items ?? []).flatMap((item) =>
      item.kind === 'error' && item.line !== null
        ? [
            {
              line: item.line,
              column: item.column ?? 1,
              message: item.message,
              severity: 'error' as const,
            },
          ]
        : [],
    );
  });

  /** The answers of the last run, after their queries, while the problem is the one run. */
  protected readonly answers = computed(() => {
    const run = this.solver.run();
    return run && run.problem === this.ws.code() ? (this.solver.result()?.answers ?? []) : [];
  });

  protected readonly statusText = computed(() => {
    if (this.solver.busy()) {
      return this.browser.state() === 'loading' ? 'Downloading cvc5…' : 'cvc5 is running…';
    }
    if (this.prover.busy()) {
      return 'Proving…';
    }
    if (this.ws.lastAction() === 'prove') {
      return this.proofStatus();
    }
    const run = this.solver.run();
    const result = this.solver.result();
    if (!run || !result) {
      return 'Ready';
    }
    if (run.status === 'failed') {
      return 'Could not run';
    }
    const answers = result.items.flatMap((item) =>
      item.kind === 'answer' ? [item.answer] : item.kind === 'solution' ? ['solved'] : [],
    );
    const parts = answers.length ? [answers.join(' · ')] : [];
    if (result.errors) {
      parts.push(`${result.errors} ${result.errors === 1 ? 'error' : 'errors'}`);
    }
    if (run.status === 'stopped') {
      parts.push('stopped');
    } else if (run.status === 'timeout' || result.items.some((item) => item.kind === 'timeout')) {
      parts.push('time limit');
    }
    return parts.join(' · ') || 'Done';
  });

  protected readonly statusKind = computed(() => {
    if (this.solver.busy() || this.prover.busy()) {
      return 'running';
    }
    if (this.ws.lastAction() === 'prove') {
      const job = this.prover.job();
      const failed =
        job?.status === 'failed' ||
        (job?.results?.checks ?? []).some((c) => VERDICTS[c.status].tone === 'failed');
      return job ? (failed ? 'error' : 'done') : 'idle';
    }
    const result = this.solver.result();
    if (!result) {
      return 'idle';
    }
    return result.errors > 0 || this.solver.run()?.status === 'failed' ? 'error' : 'done';
  });

  /** `unsat · Ethos: Valid · Logos: Valid` */
  private proofStatus(): string {
    const job = this.prover.job();
    if (!job) {
      return 'Ready';
    }
    if (job.status === 'failed') {
      return 'Could not prove';
    }
    const results = job.results;
    const parts = [results?.result ?? (job.status === 'stopped' ? 'stopped' : 'no answer')];
    for (const check of results?.checks ?? []) {
      parts.push(
        `${check.checker.charAt(0).toUpperCase() + check.checker.slice(1)}: ${VERDICTS[check.status].label}`,
      );
    }
    return parts.join(' · ');
  }

  protected readonly languageLabel = computed(() =>
    this.ws.language() === 'sygus2' ? 'SyGuS 2.1' : 'SMT-LIB 2.6',
  );

  constructor() {
    this.narrowQuery.addEventListener('change', (event) => {
      this.narrow.set(event.matches);
      if (event.matches) {
        this.sidebarOpen.set(false);
      }
    });
    // Completion of set-option knows the options once they are loaded.
    effect(() => (languageContext.options = this.options.catalog()));
    void this.options.load();
    this.ws.start();
  }

  // --- Header -----------------------------------------------------------------

  protected toggleSidebar(): void {
    this.sidebarOpen.update((open) => !open);
    this.savePrefs();
  }

  protected onExamplePicked(): void {
    if (this.narrow()) {
      this.sidebarOpen.set(false);
    }
  }

  protected toggleMenu(event: Event): void {
    // Keep the document click handler from closing the menu right away.
    event.stopPropagation();
    this.menuOpen.update((open) => !open);
  }

  protected openAbout(): void {
    this.about().open();
  }

  protected onFileChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      void this.ws.openFile(file);
    }
    // Allow choosing the same file again.
    input.value = '';
  }

  protected onEscape(): void {
    this.menuOpen.set(false);
    if (this.narrow()) {
      this.sidebarOpen.set(false);
    }
  }

  // --- Editor -----------------------------------------------------------------

  protected async copyVariant(): Promise<void> {
    const code = this.ws.variant()?.code;
    if (code) {
      try {
        await navigator.clipboard.writeText(code);
        this.ws.notify('Copied.', 'info');
      } catch {
        this.ws.notify('The code could not be copied.', 'error');
      }
    }
  }

  // --- Panel ------------------------------------------------------------------

  protected selectTab(tab: PanelTab): void {
    this.ws.activeTab.set(tab);
  }

  /** Left, Right, Home and End move between the tabs. */
  protected onTabKey(event: KeyboardEvent): void {
    const current = this.tabs.findIndex((tab) => tab.id === this.ws.activeTab());
    const last = this.tabs.length - 1;
    const next: Record<string, number> = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    };
    if (!(event.key in next)) {
      return;
    }
    event.preventDefault();
    const tab = this.tabs[next[event.key]];
    this.selectTab(tab.id);
    document.getElementById('tab-' + tab.id)?.focus();
  }

  protected badge(tab: PanelTab): { text: string; kind: string } | null {
    if (tab === 'output') {
      const result = this.solver.result();
      if (result?.errors) {
        return { text: String(result.errors), kind: 'failed' };
      }
      return null;
    }
    if (tab === 'proof') {
      const checks = this.prover.job()?.results?.checks ?? [];
      const tones = checks.map((check) => VERDICTS[check.status].tone);
      if (tones.includes('failed')) {
        return { text: '✕', kind: 'failed' };
      }
      if (checks.length && checks.every((check) => check.status === 'valid')) {
        return { text: '✓', kind: 'passed' };
      }
      return null;
    }
    const changed = this.options.changed();
    return changed ? { text: String(changed), kind: 'info' } : null;
  }

  protected toggleLayout(): void {
    this.preferredLayout.update((layout) => (layout === 'side' ? 'bottom' : 'side'));
    this.savePrefs();
  }

  protected toggleMaximized(): void {
    this.panelMaximized.update((maximized) => !maximized);
  }

  /** Drags the border between the editor and the panel. */
  protected onSplitterDown(event: PointerEvent): void {
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
    const move = (e: PointerEvent) => this.resizeTo(e.clientX, e.clientY);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      document.body.style.userSelect = '';
      this.savePrefs();
    };
    document.body.style.userSelect = 'none';
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  /** Arrow keys move the border too. */
  protected onSplitterKey(event: KeyboardEvent): void {
    const side = this.layout() === 'side';
    const grow = side ? 'ArrowLeft' : 'ArrowUp';
    const shrink = side ? 'ArrowRight' : 'ArrowDown';
    if (event.key !== grow && event.key !== shrink) {
      return;
    }
    event.preventDefault();
    this.setPanelSize(this.panelSize() + (event.key === grow ? 24 : -24));
    this.savePrefs();
  }

  private resizeTo(x: number, y: number): void {
    const box = this.workspace().nativeElement.getBoundingClientRect();
    this.setPanelSize(this.layout() === 'side' ? box.right - x : box.bottom - y);
  }

  private setPanelSize(size: number): void {
    const box = this.workspace().nativeElement.getBoundingClientRect();
    if (this.layout() === 'side') {
      this.sideSize.set(Math.round(Math.min(Math.max(size, 300), Math.max(box.width - 240, 300))));
    } else {
      this.bottomSize.set(
        Math.round(Math.min(Math.max(size, 120), Math.max(box.height - 100, 120))),
      );
    }
  }

  private savePrefs(): void {
    const prefs: LayoutPrefs = {
      layout: this.preferredLayout(),
      sideSize: this.sideSize(),
      bottomSize: this.bottomSize(),
      sidebar: this.narrow() ? this.prefs.sidebar : this.sidebarOpen(),
    };
    writeStored(LAYOUT_KEY, prefs);
  }
}
