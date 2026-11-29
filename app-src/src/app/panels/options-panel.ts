import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { OptionInfo } from '../core/api';
import { APP_DEFAULTS, HIDDEN, Options } from '../core/options';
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

  protected setText(name: string, text: string): void {
    this.options.set(name, text.trim() === '' ? null : text.trim());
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
    return row.info.modes?.find((mode) => mode.name === this.effective(row))?.help ?? '';
  }

  protected modes(row: Row): string[] {
    return row.info.modes?.map((mode) => mode.name) ?? row.info.allowedValues ?? [];
  }
}
