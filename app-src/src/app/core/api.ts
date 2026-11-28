import { Injectable, inject } from '@angular/core';

import { CVC5_ENVIRONMENT } from './config';

/** The versions of what the web service runs (GET /version). */
export interface Versions {
  cvc5?: string;
  ethos?: string;
  logos?: string;
  carcara?: string;
  /** Commit of cvc5 the examples come from. */
  examples?: string;
  service?: string;
}

/** An option of cvc5 (GET /arguments): `simplification`, a mode with values none and batch. */
export interface OptionInfo {
  category: 'common' | 'regular' | 'expert' | string;
  type: 'bool' | 'int' | 'float' | 'mode' | 'text' | string;
  description: string;
  defaultValue: string;
  /** For a bool: --no-NAME exists too. */
  alternate?: boolean;
  allowedValues?: string[] | null;
  modes?: { name: string; help: string }[];
  min?: number;
  max?: number;
  /** The module of cvc5 that defines it: "SMT Layer", "Quantifiers". */
  module?: string;
  /** Features it does not work with, e.g. "proofs". */
  noSupport?: string;
}

export type ProofFormat = 'cpc' | 'alethe' | 'dot';

export interface CheckerInfo {
  name: string;
  format: ProofFormat;
  description: string;
}

/** An example of cvc5 and its versions in the APIs: `{ cpp: 'cpp/sets.cpp', python: ... }`. */
export interface Example {
  name: string;
  language: 'smtlib' | 'sygus';
  path: string;
  variants: Record<string, string>;
}

export interface RawResults {
  data: string;
  jobFinished: boolean;
}

export type CheckStatus =
  | 'pending'
  | 'running'
  | 'valid'
  | 'incomplete'
  | 'invalid'
  | 'unsupported'
  | 'timeout'
  | 'error'
  | 'skipped';

export interface ProofResults {
  jobId: string;
  jobFinished: boolean;
  format: ProofFormat;
  /** "unsat" when there is a proof; otherwise the first answer, or null. */
  result: string | null;
  output: string | null;
  seconds: number;
  timedOut: boolean;
  proof: string | null;
  proofChars: number;
  proofTruncated: boolean;
  checks: { checker: string; status: CheckStatus; output: string; seconds: number }[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    /** 0 when the service could not be reached. */
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * The cvc5 web service (https://github.com/cvc5/webservice).
 *
 *   const { jobId } = await api.run('(check-sat)', { 'produce-models': 'true' });
 *   const results = await api.rawResults(jobId);   // { data: 'sat\n', jobFinished: true }
 */
@Injectable({ providedIn: 'root' })
export class Cvc5Api {
  readonly baseUrl = inject(CVC5_ENVIRONMENT).apiUrl;

  version(): Promise<Versions> {
    return this.get('version');
  }

  options(): Promise<Record<string, OptionInfo>> {
    return this.get('arguments');
  }

  checkers(): Promise<CheckerInfo[]> {
    return this.get('checkers');
  }

  async examples(): Promise<Example[]> {
    return (await this.get<{ examples: Example[] }>('examples/index')).examples;
  }

  async exampleFile(path: string): Promise<string> {
    return (await this.get<{ code: string }>('examples/file?path=' + encodeURIComponent(path)))
      .code;
  }

  async run(code: string, args: Record<string, string>): Promise<string> {
    return (await this.post<{ jobId: string }>('run', { code, arguments: args })).jobId;
  }

  rawResults(jobId: string): Promise<RawResults> {
    return this.get('getRawResults/' + encodeURIComponent(jobId));
  }

  async prove(
    code: string,
    args: Record<string, string>,
    format: ProofFormat,
    checkers: string[],
  ): Promise<string> {
    return (
      await this.post<{ jobId: string }>('prove', { code, arguments: args, format, checkers })
    ).jobId;
  }

  proofResults(jobId: string): Promise<ProofResults> {
    return this.get('getProofResults/' + encodeURIComponent(jobId));
  }

  /** The whole proof, which /getProofResults cuts at a million characters. */
  proofUrl(jobId: string): string {
    return this.baseUrl + 'getProof/' + encodeURIComponent(jobId);
  }

  async cancel(jobId: string): Promise<void> {
    await this.request('cancelJob/' + encodeURIComponent(jobId), { method: 'GET' });
  }

  /** A job of the previous web app, from a link like `/app/#temp_1b2c...`. */
  async job(jobId: string): Promise<string> {
    return (await this.get<{ code: string }>('getJob/' + encodeURIComponent(jobId))).code;
  }

  private async get<T>(path: string): Promise<T> {
    return (await this.request(path, { method: 'GET' })).json() as Promise<T>;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const response = await this.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.json() as Promise<T>;
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(this.baseUrl + path, { ...init, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new ApiError('The cvc5 web service could not be reached.', 0);
    }
    if (!response.ok) {
      const text = (await response.text().catch(() => '')).trim();
      throw new ApiError(
        text && text.length < 300 ? text : `The web service answered ${response.status}.`,
        response.status,
      );
    }
    return response;
  }
}
