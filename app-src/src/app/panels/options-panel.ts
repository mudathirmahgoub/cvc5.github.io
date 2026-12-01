import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { OptionInfo } from '../core/api';
import { APP_DEFAULTS, BROWSER_FAILS, HIDDEN, Options, items, refusal } from '../core/options';
import { Engine, Solver } from '../core/solver';
import { BrowserCvc5 } from '../core/wasm';

type Filter = 'common' | 'all' | 'changed';

interface Row {
  name: string;
  info: OptionInfo;
  value: string | undefined;
}

/** Where a name stands among the results of a search: the option itself first, then names, then descriptions. */
function rank(name: string, query: string): number {
  return name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3;
}

@Component({
  selector: 'app-options-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './options-panel.html',
  styleUrl: './options-panel.css',
})
export class OptionsPanel {
  protected readonly options = inject(Options);
  protected readonly solver = inject(Solver);
  protected readonly browser = inject(BrowserCvc5);
  protected readonly appDefaults = APP_DEFAULTS;

  protected readonly query = signal('');
  protected readonly filter = signal<Filter>('common');
  /** Why cvc5 would not take what was typed, by option: `{ 'force-logic': 'cvc5 has no logic QF_FOO.' }`. */
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly items = items;
  /** Rows shown at most, so that "All" stays fast; searching narrows them. */
  private readonly limit = 150;

  protected readonly engines: { id: Engine; label: string; help: string }[] = [
    {
      id: 'server',
      label: 'On the server',
      help: 'cvc5 and the proof checkers run on the cvc5 web service, with its time limit.',
    },
    {
      id: 'browser',
      label: 'In your browser',
      help: 'cvc5 and the proof checkers run on your computer, in WebAssembly, with no server. cvc5 downloads once (31 MB).',
    },
  ];

  protected readonly rows = computed<Row[]>(() => {
    const catalog = this.options.catalog() ?? {};
    const values = this.options.values();
    const query = this.query().trim().toLowerCase();
    const filter = this.filter();
    return Object.entries(catalog)
      .filter(([name, info]) => {
        if (HIDDEN.has(name)) {
          return false;
        }
        if (query) {
          return name.includes(query) || info.description.toLowerCase().includes(query);
        }
        if (filter === 'changed') {
          return name in values || name in APP_DEFAULTS;
        }
        return filter === 'all' || info.category === 'common' || name in values;
      })
      .map(([name, info]) => ({ name, info, value: values[name] }))
      .sort((a, b) =>
        query
          ? rank(a.name, query) - rank(b.name, query) || a.name.localeCompare(b.name)
          : (a.info.module ?? '').localeCompare(b.info.module ?? '') ||
            a.name.localeCompare(b.name),
      );
  });

  /** By module; the results of a search, best first. */
  protected readonly groups = computed(() => {
    const rows = this.rows().slice(0, this.limit);
    if (this.query().trim()) {
      return rows.length ? [{ module: 'Results', rows }] : [];
    }
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      const module = row.info.module ?? 'Other';
      groups.set(module, [...(groups.get(module) ?? []), row]);
    }
    return [...groups].map(([module, rows]) => ({ module, rows }));
  });

  protected readonly hiddenCount = computed(() => Math.max(this.rows().length - this.limit, 0));

  constructor() {
    void this.options.load(this.solver.engine());
  }

  protected effective(row: Row): string {
    return row.value ?? row.info.defaultValue;
  }

  protected setBool(name: string, checked: boolean): void {
    this.options.set(name, checked ? 'true' : 'false');
  }

  protected setNumber(row: Row, input: HTMLInputElement): void {
    const text = input.value.trim();
    if (text === '') {
      this.options.set(row.name, null);
      return;
    }
    const value = Number(text);
    const valid =
      Number.isFinite(value) &&
      (row.info.type !== 'int' || Number.isInteger(value)) &&
      (row.info.min === undefined || value >= row.info.min) &&
      (row.info.max === undefined || value <= row.info.max);
    if (valid) {
      this.options.set(row.name, text);
    } else {
      input.value = row.value ?? '';
    }
  }

  /** Sets a text, unless cvc5 would not take it: then the text stays, marked. */
  protected setText(row: Row, input: HTMLInputElement): void {
    const text = input.value.trim();
    const error = text === '' ? null : refusal(row.name, row.info, text);
    this.setError(row.name, error);
    if (!error) {
      this.options.set(row.name, text === '' ? null : text);
    }
  }

  /** For an option cvc5 takes several times: adds the value picked in its list. */
  protected addPicked(row: Row, select: HTMLSelectElement): void {
    const value = select.value;
    select.value = '';
    if (value) {
      this.options.set(row.name, [...items(row.value), value].join(','));
    }
  }

  protected remove(row: Row, item: string): void {
    const rest = items(row.value).filter((other) => other !== item);
    this.options.set(row.name, rest.length ? rest.join(',') : null);
  }

  /** For rweight: adds NAME=N, or changes the weight of NAME. */
  protected addWeight(row: Row, weighed: HTMLInputElement, weight: HTMLInputElement): void {
    const name = weighed.value.trim();
    const value = `${name}=${weight.value.trim() || '1'}`;
    const error = refusal(row.name, row.info, value);
    this.setError(row.name, error);
    if (error) {
      return;
    }
    const others = items(row.value).filter((item) => item.split('=')[0] !== name);
    this.options.set(row.name, [...others, value].join(','));
    weighed.value = '';
    weight.value = '';
    weighed.focus();
  }

  /** The values of a list that are not picked yet; never the default, `none` for output. */
  protected unpicked(row: Row): string[] {
    const picked = new Set(items(row.value));
    return this.modes(row).filter((mode) => mode !== row.info.defaultValue && !picked.has(mode));
  }

  protected help(row: Row, value: string): string {
    return row.info.modes?.find((mode) => mode.name === value)?.help ?? '';
  }

  protected failsInBrowser(row: Row): boolean {
    return (
      this.solver.engine() === 'browser' &&
      row.value !== undefined &&
      BROWSER_FAILS[row.name] === row.value
    );
  }

  protected clear(name: string): void {
    this.setError(name, null);
    this.options.set(name, null);
  }

  private setError(name: string, error: string | null): void {
    this.errors.update((errors) => {
      const rest = { ...errors };
      delete rest[name];
      return error ? { ...rest, [name]: error } : rest;
    });
  }

  protected setTimeLimit(input: HTMLInputElement): void {
    const value = Number(input.value);
    if (Number.isFinite(value) && value >= 1 && value <= 600) {
      this.options.timeLimit.set(Math.round(value));
    } else {
      input.value = String(this.options.timeLimit());
    }
  }

  protected modeHelp(row: Row): string {
    return this.help(row, this.effective(row));
  }

  protected modes(row: Row): string[] {
    return row.info.modes?.map((mode) => mode.name) ?? row.info.allowedValues ?? [];
  }
}
