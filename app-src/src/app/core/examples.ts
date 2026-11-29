import { Injectable, signal } from '@angular/core';

import { readStored, writeStored } from './storage';

/** An example of cvc5: `{ name: 'sets', language: 'smtlib', path: 'smtlib/sets.smt2' }`. */
export interface Example {
  name: string;
  language: 'smtlib' | 'sygus';
  path: string;
}

/**
 * The SMT-LIB and SyGuS problems in examples/api/smtlib of cvc5, from the paths of its files:
 *
 *   buildIndex(['smtlib/sets.smt2', 'smtlib/sygus-fun.sy', 'smtlib/README.md'])
 *   // [{ name: 'sets', language: 'smtlib', path: 'smtlib/sets.smt2' },
 *   //  { name: 'sygus-fun', language: 'sygus', path: 'smtlib/sygus-fun.sy' }]
 */
export function buildIndex(paths: string[]): Example[] {
  return paths
    .filter((path) => /^smtlib\/[^/]+\.(smt2|sy)$/.test(path))
    .map((path): Example => ({
      name: path.slice('smtlib/'.length).replace(/\.[^.]*$/, ''),
      language: path.endsWith('.sy') ? 'sygus' : 'smtlib',
      path,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const GITHUB_API = 'https://api.github.com/repos/cvc5/cvc5/contents/examples/api/smtlib?ref=main';
const GITHUB_RAW = 'https://raw.githubusercontent.com/cvc5/cvc5/main/examples/api/';
/** The list, kept a day: GitHub answers 60 listings an hour to an address. */
const INDEX_KEY = 'cvc5.examples';
const INDEX_DAYS = 1;

/**
 * The examples of cvc5, read from its repository on GitHub (branch main):
 *
 *   await examples.load();
 *   examples.list();                         // [{ name: 'sets', path: 'smtlib/sets.smt2', ... }]
 *   await examples.file('smtlib/sets.smt2');  // '(set-logic QF_UFLIAFS) ...'
 */
@Injectable({ providedIn: 'root' })
export class Examples {
  readonly list = signal<Example[] | null>(null);
  readonly failed = signal(false);
  private loading: Promise<void> | null = null;

  load(): Promise<void> {
    this.loading ??= this.fetchIndex().finally(() => (this.loading = null));
    return this.loading;
  }

  async file(path: string): Promise<string> {
    const response = await fetch(GITHUB_RAW + path);
    if (!response.ok) {
      throw new Error(`The example ${path} could not be loaded.`);
    }
    return response.text();
  }

  /** The example at a path, even before the list is loaded; undefined if it is not one. */
  find(path: string): Example | undefined {
    return buildIndex([path])[0];
  }

  private async fetchIndex(): Promise<void> {
    this.failed.set(false);
    const stored = readStored<{ time: number; paths: string[] }>(INDEX_KEY);
    if (stored && Date.now() - stored.time < INDEX_DAYS * 86_400_000) {
      this.list.set(buildIndex(stored.paths));
      return;
    }
    try {
      const response = await fetch(GITHUB_API);
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      const entries = (await response.json()) as { type: string; path: string }[];
      const paths = entries
        .filter((entry) => entry.type === 'file')
        .map((entry) => entry.path.replace('examples/api/', ''));
      writeStored(INDEX_KEY, { time: Date.now(), paths });
      this.list.set(buildIndex(paths));
    } catch {
      // An older list is better than none.
      if (stored) {
        this.list.set(buildIndex(stored.paths));
      } else {
        this.failed.set(true);
      }
    }
  }
}
