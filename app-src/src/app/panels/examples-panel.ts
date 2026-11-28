import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';

import { Example } from '../core/api';
import { Examples } from '../core/examples';
import { Workspace } from '../core/workspace';

/** `bitvectors_and_arrays` reads `Bitvectors and arrays`. */
export function title(name: string): string {
  const words = name.replace(/[_-]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

@Component({
  selector: 'app-examples-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <h2>Examples</h2>
      <div class="search">
        <i class="codicon codicon-search" aria-hidden="true"></i>
        <input
          class="input"
          type="search"
          placeholder="Search"
          aria-label="Search the examples"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
        />
      </div>
    </div>

    <div class="list">
      @if (examples.list() === null && !examples.failed()) {
        <div class="empty"><span class="spinner"></span></div>
      } @else if (examples.failed()) {
        <div class="notice notice-warning">
          <span>The examples could not be loaded.</span>
          <button type="button" class="link" (click)="examples.load()">Retry</button>
        </div>
      }
      @for (group of groups(); track group.label) {
        <h3>{{ group.label }}</h3>
        <ul>
          @for (example of group.examples; track example.path) {
            <li>
              <button
                type="button"
                class="item"
                [class.current]="ws.example()?.path === example.path"
                [attr.aria-current]="ws.example()?.path === example.path ? 'true' : null"
                [title]="example.path"
                (click)="open(example)"
              >
                <span class="name">{{ title(example.name) }}</span>
                <span class="apis">{{ apis(example) }}</span>
              </button>
            </li>
          }
        </ul>
      } @empty {
        @if (examples.list()?.length) {
          <p class="none">No example matches “{{ query() }}”.</p>
        }
      }
    </div>

    <p class="source">
      From
      <a
        [href]="'https://github.com/cvc5/cvc5/tree/' + examples.commit() + '/examples/api'"
        target="_blank"
        rel="noopener"
        >cvc5/examples/api</a
      >
      @if (examples.source() === 'github') {
        (GitHub)
      }
    </p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-width: 220px;
    }
    .head {
      padding: 12px 12px 8px;
    }
    h2 {
      margin: 0 0 8px;
      font-size: 12px;
      font-weight: 650;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-muted);
    }
    .search {
      position: relative;
    }
    .search .codicon {
      position: absolute;
      top: 50%;
      left: 9px;
      translate: 0 -50%;
      color: var(--text-faint);
      pointer-events: none;
    }
    .search .input {
      width: 100%;
      padding-left: 30px;
    }
    .list {
      flex: 1;
      overflow-y: auto;
      padding: 0 6px 8px;
    }
    h3 {
      margin: 12px 8px 4px;
      font-size: 11.5px;
      font-weight: 650;
      color: var(--text-faint);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      width: 100%;
      padding: 6px 8px;
      border: 0;
      border-radius: var(--radius);
      background: none;
      text-align: left;
    }
    .item:hover {
      background: var(--surface-2);
    }
    .item.current {
      background: var(--accent-soft);
    }
    .item.current .name {
      color: var(--accent);
    }
    .name {
      font-weight: 550;
    }
    .apis {
      color: var(--text-faint);
      font-size: 11.5px;
    }
    .none {
      padding: 0 8px;
      color: var(--text-muted);
    }
    .source {
      margin: 0;
      padding: 8px 14px;
      border-top: 1px solid var(--border);
      color: var(--text-faint);
      font-size: 12px;
    }
    .source a {
      color: var(--text-muted);
    }
  `,
})
export class ExamplesPanel {
  protected readonly examples = inject(Examples);
  protected readonly ws = inject(Workspace);
  readonly picked = output<void>();

  protected readonly query = signal('');
  protected readonly title = title;

  protected readonly groups = computed(() => {
    const query = this.query().trim().toLowerCase();
    const matches = (this.examples.list() ?? []).filter(
      (example) =>
        !query || title(example.name).toLowerCase().includes(query) || example.path.includes(query),
    );
    return [
      { label: 'SMT-LIB', examples: matches.filter((e) => e.language === 'smtlib') },
      { label: 'SyGuS', examples: matches.filter((e) => e.language === 'sygus') },
    ].filter((group) => group.examples.length > 0);
  });

  constructor() {
    // An example opened by a link may be far down the list.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterRenderEffect(() => {
      if (this.ws.example() && this.groups().length) {
        host.querySelector('.item.current')?.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  protected apis(example: Example): string {
    const labels: Record<string, string> = { cpp: 'C++', python: 'Python', java: 'Java', c: 'C' };
    const names = Object.keys(labels).filter((key) => example.variants[key]);
    return [
      example.language === 'sygus' ? 'SyGuS' : 'SMT-LIB',
      ...names.map((key) => labels[key]),
    ].join(' · ');
  }

  protected open(example: Example): void {
    void this.ws.openExample(example);
    this.picked.emit();
  }
}
