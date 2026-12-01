import { Injectable, computed, effect, inject, signal } from '@angular/core';

import { Cvc5Api, OptionInfo } from './api';
import { isLogic } from './logic';
import type { Engine } from './solver';
import { readStored, writeStored } from './storage';

/** Options set by name: `{ 'produce-models': 'true', simplification: 'none' }`. */
export type OptionValues = Record<string, string>;

/**
 * What the app sets unless the user changes it. On the command line cvc5
 * refuses a second (check-sat) or a (get-model) without them, which problems
 * written for the online app expect.
 */
export const APP_DEFAULTS: OptionValues = { incremental: 'true', 'produce-models': 'true' };

/** Set by the app itself: the language from the problem, the time limit from its own field. */
export const HIDDEN = new Set(['lang', 'tlimit']);

const VALUES_KEY = 'cvc5.options';
const TIME_LIMIT_KEY = 'cvc5.timeLimit';
export const DEFAULT_TIME_LIMIT = 30;

/**
 * Options that stop cvc5 in WebAssembly, with the value that does, and not on the server:
 * cvc5 1.4.2 fails a check of its proofs.
 */
export const BROWSER_FAILS: OptionValues = { 'proof-log': 'true' };

/**
 * The arguments of cvc5 for options, as the web service makes them:
 *
 *   toArgs({ 'produce-models': 'true', incremental: 'false', seed: '5' })
 *   // ['--produce-models', '--no-incremental', '--seed=5']
 *   toArgs({ output: 'inst,sygus' })    // an option cvc5 takes several times
 *   // ['--output=inst', '--output=sygus']
 */
export function toArgs(values: OptionValues, catalog: Record<string, OptionInfo> | null): string[] {
  return Object.entries(values).flatMap(([name, value]) => {
    const type = catalog?.[name]?.type ?? (value === 'true' || value === 'false' ? 'bool' : 'text');
    if (type === 'bool') {
      if (value === 'true' || value === '') {
        return [`--${name}`];
      }
      return catalog?.[name]?.alternate === false ? [] : [`--no-${name}`];
    }
    if (catalog?.[name]?.multiple) {
      return items(value).map((item) => `--${name}=${item}`);
    }
    return [`--${name}=${value}`];
  });
}

/** The values of an option that cvc5 takes several times: `items('inst,sygus')` is `['inst', 'sygus']`. */
export function items(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/**
 * Why cvc5 would not take a value of a text option, or null if it would:
 *
 *   refusal('force-logic', info, 'QF_LIA')         // null
 *   refusal('force-logic', info, 'QF_FOO')         // 'cvc5 has no logic QF_FOO.'
 *   refusal('rweight', info, 'RewriteStep=3')      // null
 *   refusal('rweight', info, 'NoSuchStep=3')       // 'cvc5 has nothing named NoSuchStep to weigh.'
 */
export function refusal(name: string, info: OptionInfo, value: string): string | null {
  if (name === 'force-logic' && !isLogic(value)) {
    return `cvc5 has no logic ${value}.`;
  }
  if (info.names) {
    const [weighed, weight] = value.split('=');
    if (!info.names.includes(weighed)) {
      return `cvc5 has nothing named ${weighed} to weigh.`;
    }
    if (!/^[0-9]{1,18}$/.test(weight ?? '')) {
      return 'A weight is a whole number, 0 or more.';
    }
  }
  return null;
}

/** Whether a value is what cvc5 does anyway: a bool set to false, an int set to its default. */
export function isDefault(info: OptionInfo, value: string): boolean {
  return (
    value === info.defaultValue ||
    (info.type === 'bool' && value === 'false' && info.defaultValue === 'false')
  );
}

/**
 * The options of cvc5 the user sets, kept in the browser. The list of options
 * comes from the copy in the app (cvc5/options.json), or from the web service
 * when cvc5 runs there:
 *
 *   await options.load('browser');   // cvc5/options.json, no request to the web service
 *   await options.load('server');    // GET /arguments; the copy if the service is out of reach
 */
@Injectable({ providedIn: 'root' })
export class Options {
  private readonly api = inject(Cvc5Api);

  readonly catalog = signal<Record<string, OptionInfo> | null>(null);
  readonly loading = signal(false);
  /** The web service was asked for its list: once. */
  private askedServer = false;
  readonly values = signal<OptionValues>(
    readStored<OptionValues>(VALUES_KEY) ?? { ...APP_DEFAULTS },
  );
  /** Seconds; cvc5 on the server is stopped at its own limit too. */
  readonly timeLimit = signal<number>(readStored<number>(TIME_LIMIT_KEY) ?? DEFAULT_TIME_LIMIT);

  /** Options that differ from what the app sets by default. */
  readonly changed = computed(() => {
    const values = this.values();
    const names = new Set([...Object.keys(values), ...Object.keys(APP_DEFAULTS)]);
    return [...names].filter((name) => values[name] !== APP_DEFAULTS[name]).length;
  });

  constructor() {
    effect(() => writeStored(VALUES_KEY, this.values()));
    effect(() => writeStored(TIME_LIMIT_KEY, this.timeLimit()));
  }

  /** Loads the list of options for where cvc5 runs: the copy in the app, or the web service's. */
  async load(engine: Engine): Promise<void> {
    const askServer = engine === 'server' && !this.askedServer;
    if (this.loading() || (this.catalog() && !askServer)) {
      return;
    }
    this.loading.set(true);
    try {
      if (!askServer) {
        throw new Error('cvc5 runs in the browser');
      }
      this.askedServer = true;
      this.catalog.set(await this.api.options());
    } catch {
      if (!this.catalog()) {
        const response = await fetch('cvc5/options.json').catch(() => null);
        this.catalog.set(response?.ok ? await response.json() : {});
      }
    } finally {
      this.loading.set(false);
    }
    // Options this version of cvc5 does not have are dropped.
    const catalog = this.catalog()!;
    if (Object.keys(catalog).length > 0) {
      const values = this.values();
      const kept = Object.fromEntries(Object.entries(values).filter(([name]) => name in catalog));
      if (Object.keys(kept).length !== Object.keys(values).length) {
        this.values.set(kept);
      }
    }
  }

  set(name: string, value: string | null): void {
    this.values.update((values) => {
      const next = { ...values };
      if (value === null) {
        delete next[name];
      } else {
        next[name] = value;
      }
      return next;
    });
  }

  reset(): void {
    this.values.set({ ...APP_DEFAULTS });
    this.timeLimit.set(DEFAULT_TIME_LIMIT);
  }

  /** The options of a run, for the web service: the language of the problem is added unless set. */
  forRun(language: 'smt2' | 'sygus2'): OptionValues {
    const values = { ...this.values() };
    if (!values['lang'] || values['lang'] === 'auto') {
      values['lang'] = language;
    }
    values['tlimit'] = String(Math.round(this.timeLimit() * 1000));
    return values;
  }

  /**
   * The arguments of cvc5 in the browser. The name of the file tells cvc5 the language,
   * and cvc5 in WebAssembly ignores --tlimit: the worker is stopped instead.
   */
  async browserArgs(language: 'smt2' | 'sygus2'): Promise<string[]> {
    await this.load('browser');
    const values = this.forRun(language);
    delete values['tlimit'];
    if (values['lang'] === 'smt2' || values['lang'] === 'sygus2') {
      delete values['lang'];
    }
    return toArgs(values, this.catalog());
  }
}
