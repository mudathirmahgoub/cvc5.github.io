import { Injectable, inject, signal } from '@angular/core';

import { Cvc5Api, Example } from './api';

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

const GITHUB_API = 'https://api.github.com/repos/cvc5/cvc5/contents/examples/api/';
const GITHUB_RAW = 'https://raw.githubusercontent.com/cvc5/cvc5/';

/**
 * The examples of cvc5, from the web service, or straight from GitHub when
 * the service is out of reach.
 */
@Injectable({ providedIn: 'root' })
export class Examples {
  private readonly api = inject(Cvc5Api);

  readonly list = signal<Example[] | null>(null);
  readonly source = signal<'server' | 'github' | null>(null);
  readonly failed = signal(false);
  /** The commit of cvc5 the examples are from, or `main`. */
  readonly commit = signal('main');
  private loading: Promise<void> | null = null;

  load(): Promise<void> {
    this.loading ??= this.fetchIndex().finally(() => (this.loading = null));
    return this.loading;
  }

  async file(path: string): Promise<string> {
    if (this.source() !== 'github') {
      try {
        return await this.api.exampleFile(path);
      } catch (error) {
        if (this.source() === 'server') {
          throw error;
        }
      }
    }
    const response = await fetch(GITHUB_RAW + this.commit() + '/examples/api/' + path);
    if (!response.ok) {
      throw new Error(`The example ${path} could not be loaded.`);
    }
    return response.text();
  }

  find(path: string): Example | undefined {
    return this.list()?.find((example) => example.path === path);
  }

  private async fetchIndex(): Promise<void> {
    this.failed.set(false);
    try {
      const [examples, versions] = await Promise.all([
        this.api.examples(),
        this.api.version().catch(() => null),
      ]);
      // The service may also list versions in the APIs of cvc5: the app shows the problems only.
      this.list.set(buildIndex(examples.map((example) => example.path)));
      this.source.set('server');
      if (versions?.examples && /^[0-9a-f]{7,40}$/.test(versions.examples)) {
        this.commit.set(versions.examples);
      }
      return;
    } catch {
      // On to GitHub.
    }
    try {
      const response = await fetch(GITHUB_API + 'smtlib?ref=main');
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      const entries = (await response.json()) as { type: string; path: string }[];
      this.list.set(
        buildIndex(
          entries
            .filter((entry) => entry.type === 'file')
            .map((entry) => entry.path.replace('examples/api/', '')),
        ),
      );
      this.source.set('github');
    } catch {
      this.failed.set(true);
    }
  }
}
