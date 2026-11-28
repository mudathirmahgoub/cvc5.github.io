import { Injectable, inject, signal } from '@angular/core';

import { Cvc5Api, Example } from './api';

/** The API versions of an example, in the order of the tabs. */
export const VARIANTS: { key: string; label: string; language: string }[] = [
  { key: 'cpp', label: 'C++', language: 'cpp' },
  { key: 'python', label: 'Python', language: 'python' },
  { key: 'pythonic', label: 'Pythonic', language: 'python' },
  { key: 'java', label: 'Java', language: 'java' },
  { key: 'c', label: 'C', language: 'c' },
];

const EXTENSIONS: Record<string, string> = { cpp: 'cpp', py: 'python', java: 'java', c: 'c' };
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const base = (file: string) => file.replace(/\.[^.]*$/, '');

/**
 * The examples in examples/api of cvc5, from the paths of its files, as the
 * web service makes them (ExampleCatalog.java):
 *
 *   buildIndex(['smtlib/sets.smt2', 'cpp/sets.cpp', 'java/Sets.java'])
 *   // [{ name: 'sets', language: 'smtlib', path: 'smtlib/sets.smt2',
 *   //    variants: { cpp: 'cpp/sets.cpp', java: 'java/Sets.java' } }]
 */
export function buildIndex(paths: string[]): Example[] {
  const variants = new Map<string, Record<string, string>>();
  for (const path of paths) {
    const parts = path.split('/');
    const file = parts[parts.length - 1];
    let language = EXTENSIONS[file.split('.').pop() ?? ''];
    if (!language || parts[0] !== language) {
      continue;
    }
    if (language === 'python' && parts.length === 3 && parts[1] === 'pythonic') {
      language = 'pythonic';
    } else if (parts.length !== 2) {
      continue;
    }
    const k = key(base(file));
    variants.set(k, { ...variants.get(k), [language]: path });
  }
  const examples: Example[] = paths
    .filter((path) => /^smtlib\/[^/]+\.(smt2|sy)$/.test(path))
    .map((path) => {
      const name = base(path.slice('smtlib/'.length));
      return {
        name,
        language: path.endsWith('.sy') ? 'sygus' : 'smtlib',
        path,
        variants: { ...variants.get(key(name)) },
      };
    });
  // A version may have a shorter name: python/floating_point.py is smtlib/floating_point_arith.smt2.
  const names = new Set(examples.map((example) => key(example.name)));
  for (const example of examples) {
    for (const [shorter, versions] of variants) {
      if (key(example.name).startsWith(shorter) && !names.has(shorter)) {
        example.variants = { ...versions, ...example.variants };
      }
    }
  }
  return examples.sort((a, b) => a.name.localeCompare(b.name));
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

  /** The page of a file on GitHub. */
  githubUrl(path: string): string {
    return `https://github.com/cvc5/cvc5/blob/${this.commit()}/examples/api/${path}`;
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
      this.list.set([...examples].sort((a, b) => a.name.localeCompare(b.name)));
      this.source.set('server');
      if (versions?.examples && /^[0-9a-f]{7,40}$/.test(versions.examples)) {
        this.commit.set(versions.examples);
      }
      return;
    } catch {
      // On to GitHub.
    }
    try {
      const folders = ['smtlib', 'cpp', 'java', 'python', 'python/pythonic', 'c'];
      const listings = await Promise.all(
        folders.map(async (folder) => {
          const response = await fetch(GITHUB_API + folder + '?ref=main');
          if (!response.ok) {
            throw new Error(String(response.status));
          }
          const entries = (await response.json()) as { type: string; path: string }[];
          return entries
            .filter((entry) => entry.type === 'file')
            .map((entry) => entry.path.replace('examples/api/', ''));
        }),
      );
      this.list.set(buildIndex(listings.flat()));
      this.source.set('github');
    } catch {
      this.failed.set(true);
    }
  }
}
