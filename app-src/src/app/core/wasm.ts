import { Injectable, signal } from '@angular/core';

/** What `scripts/fetch-wasm.sh` writes next to cvc5.wasm. */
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
 * cvc5 in this browser: cvc5.wasm of a cvc5 release, run in a Web Worker
 * (public/cvc5/runner.js). The page compiles it once; each run instantiates
 * it in a new worker, which stopping a run terminates.
 *
 *   const run = cvc5.run({ code, file: 'input.smt2', args: [], timeLimitMs: 30000, onLine });
 *   await run.done;   // { timedOut: false, stopped: false, aborted: false }
 */
@Injectable({ providedIn: 'root' })
export class BrowserCvc5 {
  readonly state = signal<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  /** Of the download, from 0 to 1. */
  readonly progress = signal(0);
  readonly version = signal<string | null>(null);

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
          worker = new Worker('cvc5/runner.js');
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
          worker.postMessage({ module, file: job.file, code: job.code, args: job.args });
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

  private async compile(): Promise<WebAssembly.Module> {
    this.state.set('loading');
    this.progress.set(0);
    const manifest = (await (await fetch('cvc5/manifest.json')).json()) as Manifest;
    this.version.set(manifest.version);
    const response = await fetch('cvc5/cvc5.wasm');
    if (!response.ok || !response.body) {
      throw new Error(`cvc5.wasm could not be downloaded (${response.status}).`);
    }
    // Counted after decompression, so the size is that of the file.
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
      this.progress.set(Math.min(received / manifest.bytes, 1));
    }
    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const module = await WebAssembly.compile(bytes);
    this.state.set('ready');
    return module;
  }
}
