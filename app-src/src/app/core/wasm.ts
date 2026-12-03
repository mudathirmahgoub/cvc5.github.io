import { Injectable, inject, signal } from '@angular/core';
import { CVC5_ENVIRONMENT, DEFAULT_WASM_URL } from './config';

/** What `scripts/fetch-wasm.sh` writes next to cvc5.wasm. Other folders may have none. */
interface Manifest {
  version: string;
  bytes: number;
}

export interface BrowserJob {
  code: string;
  /** `input.smt2` or `input.sy`: cvc5 shows it in its messages. */
  file: string;
  args: string[];
  /** cvc5 in WebAssembly ignores --tlimit: the worker is stopped instead. */
  timeLimitMs: number;
  /** Each line cvc5 prints, as it prints it. */
  onLine: (line: string) => void;
}

export interface BrowserRun {
  done: Promise<{ timedOut: boolean; stopped: boolean; aborted: boolean }>;
  stop(): void;
}

/**
 * cvc5 in this browser: cvc5.js and cvc5.wasm of a build of cvc5, run in a Web
 * Worker (public/cvc5/runner.js). They come from the folder `wasmUrl` of
 * environment.js: the copy in the app (cvc5/) by default. The page compiles
 * cvc5.wasm once; each run instantiates it in a new worker, which stopping a
 * run terminates.
 *
 *   const run = cvc5.run({ code, file: 'input.smt2', args: [], timeLimitMs: 30000, onLine });
 *   await run.done;   // { timedOut: false, stopped: false, aborted: false }
 */
@Injectable({ providedIn: 'root' })
export class BrowserCvc5 {
  readonly state = signal<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  /** Of the download, from 0 to 1; null if the size of cvc5.wasm is not known. */
  readonly progress = signal<number | null>(0);
  readonly version = signal<string | null>(null);
  /** Where cvc5.js and cvc5.wasm are, e.g. `https://you.github.io/app/cvc5/`. */
  readonly folder = inject(CVC5_ENVIRONMENT).wasmUrl;
  /** Whether cvc5 is the copy in the app, whose version is in cvc5/checkers/versions.json. */
  readonly bundled = this.folder === new URL(DEFAULT_WASM_URL, document.baseURI).href;

  private module: Promise<WebAssembly.Module> | null = null;

  /** Downloads and compiles cvc5, once. */
  load(): Promise<WebAssembly.Module> {
    this.module ??= this.compile().catch((error: unknown) => {
      this.module = null;
      this.state.set('failed');
      throw error;
    });
    return this.module;
  }

  run(job: BrowserJob): BrowserRun {
    type Result = { timedOut: boolean; stopped: boolean; aborted: boolean };
    let worker: Worker | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    let finish: (result: Result) => void = () => {};
    const end = (result: Result) => {
      if (!ended) {
        ended = true;
        clearTimeout(timer);
        worker?.terminate();
        finish(result);
      }
    };
    const done = new Promise<Result>((resolve, reject) => {
      finish = resolve;
      this.load().then(
        (module) => {
          if (ended) {
            return;
          }
          worker = this.worker();
          worker.onmessage = ({ data }) => {
            if (data.type === 'done') {
              end({ timedOut: false, stopped: false, aborted: data.aborted });
            } else {
              job.onLine(data.text);
            }
          };
          worker.onerror = (event) => {
            event.preventDefault();
            job.onLine(`cvc5 stopped: ${event.message}`);
            end({ timedOut: false, stopped: false, aborted: true });
          };
          worker.postMessage(this.job(module, job.file, job.code, job.args));
          // From the start of cvc5, not of the download.
          timer = setTimeout(
            () => end({ timedOut: true, stopped: false, aborted: false }),
            job.timeLimitMs,
          );
        },
        (error: unknown) => {
          ended = true;
          reject(error);
        },
      );
    });
    return { done, stop: () => end({ timedOut: false, stopped: true, aborted: false }) };
  }

  /** The worker stays in the app, wherever cvc5 is: a worker comes from the page's own site. */
  private worker(): Worker {
    return new Worker('cvc5/runner.js');
  }

  /** The message of runner.js. */
  private job(module: WebAssembly.Module, file: string, code: string, args: string[]) {
    return { module, glue: this.folder + 'cvc5.js', file, code, args };
  }

  private async compile(): Promise<WebAssembly.Module> {
    this.state.set('loading');
    this.progress.set(0);
    const manifest = await fetch(this.folder + 'manifest.json')
      .then((response) => (response.ok ? (response.json() as Promise<Manifest>) : null))
      .catch(() => null);
    if (manifest?.version) {
      this.version.set(manifest.version);
    }
    const response = await fetch(this.folder + 'cvc5.wasm');
    if (!response.ok || !response.body) {
      throw new Error(
        `cvc5.wasm could not be downloaded from ${this.folder} (${response.status}).`,
      );
    }
    // Counted after decompression, so the size is that of the file. Without a manifest,
    // Content-Length is that of the file if the server does not compress it.
    const total = manifest?.bytes || Number(response.headers.get('content-length')) || 0;
    this.progress.set(total ? 0 : null);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
      received += value.length;
      if (total) {
        this.progress.set(Math.min(received / total, 1));
      }
    }
    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const module = await WebAssembly.compile(bytes);
    this.state.set('ready');
    if (!manifest?.version) {
      this.askVersion(module);
    }
    return module;
  }

  /**
   * Asks cvc5 its version, for a folder without manifest.json:
   *
   *   cvc5 1.4.2 [git 282d5e0 on branch HEAD]        cvc5 --version
   *   This is cvc5 version 1.0.0 [git tag 1.0.0]     before cvc5 1.1
   */
  private askVersion(module: WebAssembly.Module): void {
    const worker = this.worker();
    worker.onmessage = ({ data }) => {
      const version = /^(?:This is )?cvc5 (?:version )?(\S+)/.exec(data.text ?? '')?.[1];
      if (version) {
        this.version.set(version);
      }
      if (version || data.type === 'done') {
        worker.terminate();
      }
    };
    worker.onerror = () => worker.terminate();
    worker.postMessage(this.job(module, 'input.smt2', '', ['--version']));
  }
}
