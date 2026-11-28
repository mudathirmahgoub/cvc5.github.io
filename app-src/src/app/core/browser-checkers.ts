import { Injectable, signal } from '@angular/core';

export interface CheckerJob {
  name: string;
  /** Files of the checker, by path: `{ '/proof.eo': '...' }`. */
  files: Record<string, string>;
  args: string[];
  timeLimitMs: number;
}

export interface CheckerRun {
  done: Promise<{ exitCode: number; output: string; timedOut: boolean; stopped: boolean }>;
  stop(): void;
}

/**
 * The checkers of proofs in this browser: checkers/<name>.wasm, built by
 * scripts/build-checkers.sh, run in a Web Worker (public/cvc5/checker.js).
 * Each is downloaded and compiled once, when first used.
 *
 *   const run = checkers.run({ name: 'ethos', files, args, timeLimitMs: 30000 });
 *   await run.done;   // { exitCode: 0, output: 'correct', timedOut: false, stopped: false }
 */
@Injectable({ providedIn: 'root' })
export class BrowserCheckers {
  /** Checkers being downloaded. */
  readonly loading = signal<string[]>([]);

  private readonly modules = new Map<string, Promise<WebAssembly.Module>>();

  load(name: string): Promise<WebAssembly.Module> {
    let module = this.modules.get(name);
    if (!module) {
      module = this.compile(name).catch((error: unknown) => {
        this.modules.delete(name);
        throw error;
      });
      this.modules.set(name, module);
    }
    return module;
  }

  run(job: CheckerJob): CheckerRun {
    type Result = { exitCode: number; output: string; timedOut: boolean; stopped: boolean };
    let worker: Worker | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    let output = '';
    let finish: (result: Result) => void = () => {};
    const end = (result: Omit<Result, 'output'>) => {
      if (!ended) {
        ended = true;
        clearTimeout(timer);
        worker?.terminate();
        finish({ ...result, output });
      }
    };
    const done = new Promise<Result>((resolve, reject) => {
      finish = resolve;
      this.load(job.name).then(
        (module) => {
          if (ended) {
            return;
          }
          worker = new Worker('cvc5/checker.js');
          worker.onmessage = ({ data }) => {
            if (data.type === 'done') {
              end({ exitCode: data.exitCode, timedOut: false, stopped: false });
            } else {
              output += data.text + '\n';
            }
          };
          worker.onerror = (event) => {
            event.preventDefault();
            output += `${job.name} stopped: ${event.message}\n`;
            end({ exitCode: 134, timedOut: false, stopped: false });
          };
          worker.postMessage({ name: job.name, module, files: job.files, args: job.args });
          timer = setTimeout(
            () => end({ exitCode: -1, timedOut: true, stopped: false }),
            job.timeLimitMs,
          );
        },
        (error: unknown) => {
          ended = true;
          reject(error);
        },
      );
    });
    return { done, stop: () => end({ exitCode: -1, timedOut: false, stopped: true }) };
  }

  private async compile(name: string): Promise<WebAssembly.Module> {
    this.loading.update((names) => [...names, name]);
    try {
      const response = await fetch(`cvc5/checkers/${name}.wasm`);
      if (!response.ok) {
        throw new Error(`${name}.wasm could not be downloaded (${response.status}).`);
      }
      // Not compileStreaming: it needs the server to send .wasm as application/wasm.
      return await WebAssembly.compile(await response.arrayBuffer());
    } finally {
      this.loading.update((names) => names.filter((n) => n !== name));
    }
  }
}
