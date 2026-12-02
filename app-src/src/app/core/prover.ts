import { Injectable, computed, effect, inject, signal } from '@angular/core';

import { ApiError, CheckerInfo, Cvc5Api, ProofFormat, ProofResults } from './api';
import { BrowserCheckers } from './browser-checkers';
import { Options } from './options';
import { isNoise } from './output';
import {
  BROWSER_CHECKERS,
  PROOF_OPTIONS,
  cleanOutput,
  desugarDefineConst,
  noProofReason,
  splitProof,
  verdict,
} from './proofs';
import { Engine, Solver } from './solver';
import { readStored, writeStored } from './storage';
import { BrowserCvc5 } from './wasm';

export interface ProofJob {
  jobId: string | null;
  engine: Engine;
  status: 'running' | 'done' | 'stopped' | 'failed';
  results: ProofResults | null;
  message?: string;
  /** The web service could not be reached: the browser can make the proof instead. */
  unreachable?: boolean;
  /** A link to the whole proof, when the browser made it. */
  download?: string;
}

export const FORMATS: { id: ProofFormat; label: string; description: string }[] = [
  {
    id: 'cpc',
    label: 'CPC',
    description: 'The proof calculus of cvc5, checked by Ethos, Logos and Kairos.',
  },
  {
    id: 'alethe',
    label: 'Alethe',
    description: 'A format shared by SMT solvers, checked by Carcara.',
  },
  { id: 'dot', label: 'DOT', description: 'The proof as a graph, to look at.' },
];

const FORMAT_KEY = 'cvc5.proofFormat';
const CHECKERS_KEY = 'cvc5.checkers';
/** The proof shown is cut there, as on the web service; the download has all of it. */
const MAX_PROOF_CHARS = 1_000_000;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Makes a proof of unsatisfiability, and has it checked: on the web service,
 * or in this browser, wherever cvc5 runs (Solver.engine).
 *
 *   await prover.prove(problem, 'smt2');
 *   prover.job()?.results?.checks;   // [{ checker: 'ethos', status: 'valid', ... }]
 */
@Injectable({ providedIn: 'root' })
export class Prover {
  private readonly api = inject(Cvc5Api);
  private readonly options = inject(Options);
  private readonly solver = inject(Solver);
  private readonly cvc5 = inject(BrowserCvc5);
  private readonly browserCheckers = inject(BrowserCheckers);

  readonly format = signal<ProofFormat>(readStored<ProofFormat>(FORMAT_KEY) ?? 'cpc');
  /** Checkers turned off, by name: all are on by default. */
  readonly disabled = signal<string[]>(readStored<string[]>(CHECKERS_KEY) ?? []);
  readonly job = signal<ProofJob | null>(null);
  readonly busy = computed(() => this.job()?.status === 'running');

  private readonly serverCheckers = signal<CheckerInfo[] | null>(null);
  private readonly serverFailed = signal(false);
  readonly checkers = computed<CheckerInfo[] | null>(() =>
    this.solver.engine() === 'browser' ? BROWSER_CHECKERS : this.serverCheckers(),
  );
  readonly checkersFailed = computed(
    () => this.solver.engine() === 'server' && this.serverFailed(),
  );
  /** The checkers of the chosen format. */
  readonly available = computed(() =>
    (this.checkers() ?? []).filter((c) => c.format === this.format()),
  );
  readonly chosen = computed(() =>
    this.available()
      .filter((c) => !this.disabled().includes(c.name))
      .map((c) => c.name),
  );

  private generation = 0;
  private stopBrowser: (() => void) | null = null;

  constructor() {
    effect(() => writeStored(FORMAT_KEY, this.format()));
    effect(() => writeStored(CHECKERS_KEY, this.disabled()));
  }

  /** The checkers of the web service. */
  async loadCheckers(): Promise<void> {
    if (this.serverCheckers()) {
      return;
    }
    try {
      this.serverCheckers.set(await this.api.checkers());
      this.serverFailed.set(false);
    } catch {
      this.serverFailed.set(true);
    }
  }

  toggle(checker: string): void {
    this.disabled.update((names) =>
      names.includes(checker) ? names.filter((name) => name !== checker) : [...names, checker],
    );
  }

  async prove(problem: string, language: 'smt2' | 'sygus2'): Promise<void> {
    this.stop();
    this.forgetDownload();
    const generation = ++this.generation;
    const engine = this.solver.engine();
    this.job.set({ jobId: null, engine, status: 'running', results: null });
    const update = (change: Partial<ProofJob>) => {
      if (generation === this.generation) {
        this.job.update((job) => (job ? { ...job, ...change } : job));
      }
    };
    try {
      if (engine === 'browser') {
        await this.inBrowser(problem, language, generation, update);
      } else {
        await this.onServer(problem, language, generation, update);
      }
    } catch (error) {
      const unreachable = error instanceof ApiError && error.status === 0;
      update({
        status: 'failed',
        unreachable,
        message: unreachable
          ? 'The cvc5 web service could not be reached. You can make and check the proof in your browser instead.'
          : error instanceof ApiError && error.status === 404
            ? 'This web service makes no proofs: it runs an older version of the cvc5 web service.'
            : error instanceof Error
              ? error.message
              : String(error),
      });
    }
  }

  stop(): void {
    const job = this.job();
    if (job?.status !== 'running') {
      return;
    }
    this.generation++;
    this.stopBrowser?.();
    this.stopBrowser = null;
    if (job.jobId && job.engine === 'server') {
      void this.api.cancel(job.jobId).catch(() => undefined);
    }
    const results = job.results && {
      ...job.results,
      checks: job.results.checks.map((check) =>
        check.status === 'pending' || check.status === 'running'
          ? { ...check, status: 'skipped' as const, output: 'Cancelled.' }
          : check,
      ),
    };
    this.job.set({ ...job, results, status: 'stopped' });
  }

  proofUrl(): string | null {
    const job = this.job();
    if (job?.download) {
      return job.download;
    }
    return job?.jobId && job.engine === 'server' ? this.api.proofUrl(job.jobId) : null;
  }

  private async onServer(
    problem: string,
    language: 'smt2' | 'sygus2',
    generation: number,
    update: (change: Partial<ProofJob>) => void,
  ): Promise<void> {
    await this.loadCheckers();
    const jobId = await this.api.prove(
      problem,
      this.options.forRun(language),
      this.format(),
      this.chosen(),
    );
    update({ jobId });
    for (let wait = 200; ; wait = Math.min(wait * 1.5, 1000)) {
      await delay(wait);
      if (generation !== this.generation) {
        return;
      }
      const results = await this.api.proofResults(jobId);
      if (generation !== this.generation) {
        return;
      }
      update({ results });
      if (results.jobFinished) {
        update({ status: 'done' });
        return;
      }
    }
  }

  /** cvc5 in WebAssembly prints the proof; each checker in WebAssembly checks it. */
  private async inBrowser(
    problem: string,
    language: 'smt2' | 'sygus2',
    generation: number,
    update: (change: Partial<ProofJob>) => void,
  ): Promise<void> {
    const format = this.format();
    const checkers = BROWSER_CHECKERS.filter(
      (c) => c.format === format && !this.disabled().includes(c.name),
    );
    const results: ProofResults = {
      jobId: 'browser',
      jobFinished: false,
      format,
      result: null,
      output: null,
      seconds: 0,
      timedOut: false,
      proof: null,
      proofChars: 0,
      proofTruncated: false,
      checks: checkers.map((c) => ({ checker: c.name, status: 'pending', output: '', seconds: 0 })),
    };
    const show = () => update({ results: { ...results, checks: [...results.checks] } });
    show();

    const timeLimitMs = this.options.timeLimit() * 1000;
    const args = [
      ...PROOF_OPTIONS[format],
      ...(await this.options.browserArgs(language)),
      '--dump-proofs',
      `--proof-format-mode=${format}`,
    ];
    if (generation !== this.generation) {
      return;
    }
    const lines: string[] = [];
    const started = performance.now();
    const run = this.cvc5.run({
      code: problem,
      file: language === 'sygus2' ? 'input.sy' : 'input.smt2',
      args,
      timeLimitMs,
      onLine: (line) => {
        if (!isNoise(line)) {
          lines.push(line);
        }
      },
    });
    this.stopBrowser = () => run.stop();
    const ran = await run.done;
    if (ran.stopped || generation !== this.generation) {
      return;
    }
    const split = splitProof(lines.join('\n'));
    const proof = split.proof;
    results.result = split.result;
    results.output = split.output + (ran.timedOut ? '\ncvc5 interrupted by timeout.' : '');
    results.seconds = (performance.now() - started) / 1000;
    results.timedOut = ran.timedOut;
    if (proof !== null) {
      results.proofChars = proof.length;
      results.proofTruncated = proof.length > MAX_PROOF_CHARS;
      results.proof = results.proofTruncated ? proof.slice(0, MAX_PROOF_CHARS) : proof;
      update({ download: URL.createObjectURL(new Blob([proof], { type: 'text/plain' })) });
    } else {
      const reason = noProofReason(results.output, results.result, ran.timedOut);
      results.checks = results.checks.map((c) => ({ ...c, status: 'skipped', output: reason }));
    }
    show();

    if (proof !== null && checkers.length > 0) {
      // Each in its own worker, at the same time.
      const stops: (() => void)[] = [];
      this.stopBrowser = () => stops.forEach((stop) => stop());
      const forCheckers = desugarDefineConst(problem);
      await Promise.all(
        checkers.map(async (checker, index) => {
          results.checks[index] = { ...results.checks[index], status: 'running' };
          show();
          let check: ProofResults['checks'][number];
          try {
            // Downloaded once, before the time of the check starts.
            await this.browserCheckers.load(checker.name);
            if (generation !== this.generation) {
              return;
            }
            const files: Record<string, string> = {
              [checker.file]: (checker.prelude ?? '') + proof + '\n',
            };
            if (checker.problem) {
              files['/problem.smt2'] = forCheckers;
            }
            const begin = performance.now();
            const checking = this.browserCheckers.run({
              name: checker.name,
              files,
              args: checker.args,
              timeLimitMs,
            });
            stops.push(() => checking.stop());
            const checked = await checking.done;
            if (checked.stopped) {
              return;
            }
            const output = cleanOutput(checked.output);
            check = {
              checker: checker.name,
              status: verdict(checker, output, checked.exitCode, checked.timedOut),
              output,
              seconds: (performance.now() - begin) / 1000,
            };
          } catch (error) {
            check = {
              checker: checker.name,
              status: 'error',
              output: `The checker could not be loaded: ${error instanceof Error ? error.message : error}`,
              seconds: 0,
            };
          }
          if (generation === this.generation) {
            results.checks[index] = check;
            show();
          }
        }),
      );
      if (generation !== this.generation) {
        return;
      }
    }
    this.stopBrowser = null;
    results.jobFinished = true;
    show();
    update({ status: 'done' });
  }

  private forgetDownload(): void {
    const download = this.job()?.download;
    if (download) {
      URL.revokeObjectURL(download);
    }
  }
}
