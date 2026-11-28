import { Injectable, computed, effect, inject, signal } from '@angular/core';

import { ApiError, CheckerInfo, Cvc5Api, ProofFormat, ProofResults } from './api';
import { Options } from './options';
import { readStored, writeStored } from './storage';

export interface ProofJob {
  jobId: string | null;
  status: 'running' | 'done' | 'stopped' | 'failed';
  results: ProofResults | null;
  message?: string;
}

export const FORMATS: { id: ProofFormat; label: string; description: string }[] = [
  {
    id: 'cpc',
    label: 'CPC',
    description: 'The proof calculus of cvc5, checked by Ethos and Logos.',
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
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks the web service for a proof of unsatisfiability, and has it checked.
 *
 *   await prover.prove(problem, 'smt2');
 *   prover.job()?.results?.checks;   // [{ checker: 'ethos', status: 'valid', ... }]
 */
@Injectable({ providedIn: 'root' })
export class Prover {
  private readonly api = inject(Cvc5Api);
  private readonly options = inject(Options);

  readonly format = signal<ProofFormat>(readStored<ProofFormat>(FORMAT_KEY) ?? 'cpc');
  /** Checkers turned off, by name: all are on by default. */
  readonly disabled = signal<string[]>(readStored<string[]>(CHECKERS_KEY) ?? []);
  readonly checkers = signal<CheckerInfo[] | null>(null);
  readonly checkersFailed = signal(false);
  readonly job = signal<ProofJob | null>(null);
  readonly busy = computed(() => this.job()?.status === 'running');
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

  constructor() {
    effect(() => writeStored(FORMAT_KEY, this.format()));
    effect(() => writeStored(CHECKERS_KEY, this.disabled()));
  }

  async loadCheckers(): Promise<void> {
    if (this.checkers()) {
      return;
    }
    try {
      this.checkers.set(await this.api.checkers());
      this.checkersFailed.set(false);
    } catch {
      this.checkersFailed.set(true);
    }
  }

  toggle(checker: string): void {
    this.disabled.update((names) =>
      names.includes(checker) ? names.filter((name) => name !== checker) : [...names, checker],
    );
  }

  async prove(problem: string, language: 'smt2' | 'sygus2'): Promise<void> {
    this.stop();
    const generation = ++this.generation;
    this.job.set({ jobId: null, status: 'running', results: null });
    const update = (change: Partial<ProofJob>) => {
      if (generation === this.generation) {
        this.job.update((job) => (job ? { ...job, ...change } : job));
      }
    };
    try {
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
    } catch (error) {
      update({
        status: 'failed',
        message:
          error instanceof ApiError && error.status === 0
            ? 'Proofs are made and checked on the cvc5 web service, which could not be reached.'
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
    if (job.jobId) {
      void this.api.cancel(job.jobId).catch(() => undefined);
    }
    this.job.set({ ...job, status: 'stopped' });
  }

  proofUrl(): string | null {
    const jobId = this.job()?.jobId;
    return jobId ? this.api.proofUrl(jobId) : null;
  }
}
