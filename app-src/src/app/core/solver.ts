import { Injectable, computed, effect, inject, signal } from '@angular/core';

import { ApiError, Cvc5Api } from './api';
import { Options, toArgs } from './options';
import { Interpretation, interpret } from './output';
import { readStored, writeStored } from './storage';
import { BrowserCvc5 } from './wasm';

/** Where cvc5 runs: on the web service, or in this browser (WebAssembly). */
export type Engine = 'server' | 'browser';

export interface Run {
  engine: Engine;
  status: 'running' | 'done' | 'stopped' | 'timeout' | 'failed';
  output: string;
  /** The problem as it was run, to match answers with its lines. */
  problem: string;
  started: number;
  seconds: number | null;
  /** Why the run failed, e.g. the web service could not be reached. */
  message?: string;
}

const ENGINE_KEY = 'cvc5.engine';
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs cvc5 on a problem, and keeps its output as it comes.
 *
 *   await solver.start('(set-logic QF_LIA) ... (check-sat)', 'smt2');
 *   solver.run()?.output;            // 'sat\n'
 *   solver.result()?.answers;        // [{ line: 3, answer: 'sat' }]
 */
@Injectable({ providedIn: 'root' })
export class Solver {
  private readonly api = inject(Cvc5Api);
  private readonly options = inject(Options);
  private readonly browser = inject(BrowserCvc5);

  readonly engine = signal<Engine>(
    readStored<Engine>(ENGINE_KEY) === 'browser' ? 'browser' : 'server',
  );
  readonly run = signal<Run | null>(null);
  readonly busy = computed(() => this.run()?.status === 'running');
  readonly result = computed<Interpretation | null>(() => {
    const run = this.run();
    return run ? interpret(run.output, run.problem) : null;
  });

  private stopRun: (() => void) | null = null;
  private generation = 0;

  constructor() {
    effect(() => writeStored(ENGINE_KEY, this.engine()));
  }

  async start(problem: string, language: 'smt2' | 'sygus2'): Promise<void> {
    this.stop();
    const generation = ++this.generation;
    const engine = this.engine();
    const started = performance.now();
    this.run.set({ engine, status: 'running', output: '', problem, started, seconds: null });
    const update = (change: Partial<Run>) => {
      if (generation === this.generation) {
        this.run.update((run) => (run ? { ...run, ...change } : run));
      }
    };
    const finish = (change: Partial<Run>) =>
      update({ seconds: (performance.now() - started) / 1000, ...change });
    try {
      if (engine === 'server') {
        await this.onServer(problem, language, generation, update, finish);
      } else {
        await this.inBrowser(problem, language, generation, update, finish);
      }
    } catch (error) {
      finish({
        status: 'failed',
        message:
          error instanceof ApiError && error.status === 0
            ? 'The cvc5 web service could not be reached. You can run cvc5 in your browser instead.'
            : error instanceof Error
              ? error.message
              : String(error),
      });
    }
  }

  stop(): void {
    if (this.busy()) {
      this.stopRun?.();
    }
    this.stopRun = null;
  }

  private async onServer(
    problem: string,
    language: 'smt2' | 'sygus2',
    generation: number,
    update: (change: Partial<Run>) => void,
    finish: (change: Partial<Run>) => void,
  ): Promise<void> {
    const jobId = await this.api.run(problem, this.options.forRun(language));
    let stopped = false;
    this.stopRun = () => {
      stopped = true;
      void this.api.cancel(jobId).catch(() => undefined);
      finish({ status: 'stopped' });
    };
    // Quick at first, for the many problems solved at once; then once a second.
    for (let wait = 150; ; wait = Math.min(wait * 1.6, 1000)) {
      await delay(wait);
      if (stopped || generation !== this.generation) {
        return;
      }
      const results = await this.api.rawResults(jobId);
      if (stopped || generation !== this.generation) {
        return;
      }
      update({ output: results.data });
      if (results.jobFinished) {
        finish({ status: 'done' });
        return;
      }
    }
  }

  private async inBrowser(
    problem: string,
    language: 'smt2' | 'sygus2',
    generation: number,
    update: (change: Partial<Run>) => void,
    finish: (change: Partial<Run>) => void,
  ): Promise<void> {
    const values = this.options.forRun(language);
    // The file name tells cvc5 the language; it ignores --tlimit in WebAssembly.
    const lang = values['lang'];
    delete values['tlimit'];
    if (lang === 'smt2' || lang === 'sygus2') {
      delete values['lang'];
    }
    await this.options.load();
    let output = '';
    let flush: ReturnType<typeof setTimeout> | null = null;
    const run = this.browser.run({
      code: problem,
      file: language === 'sygus2' ? 'input.sy' : 'input.smt2',
      args: toArgs(values, this.options.catalog()),
      timeLimitMs: this.options.timeLimit() * 1000,
      // Lines come one by one; the page is updated at most every 50 ms.
      onLine: (line) => {
        output += line + '\n';
        flush ??= setTimeout(() => {
          flush = null;
          update({ output });
        }, 50);
      },
    });
    this.stopRun = () => run.stop();
    const result = await run.done;
    if (flush) {
      clearTimeout(flush);
    }
    if (generation !== this.generation) {
      return;
    }
    if (result.timedOut) {
      output += `cvc5 interrupted by timeout.\n`;
    }
    finish({
      output,
      status: result.stopped ? 'stopped' : result.timedOut ? 'timeout' : 'done',
    });
  }
}
