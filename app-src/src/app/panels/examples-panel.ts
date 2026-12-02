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

import { Example, Examples, TUTORIAL } from '../core/examples';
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
                <span class="name">{{ example.title ?? title(example.name) }}</span>
                @if (example.section) {
                  <span class="section">{{ example.section }}</span>
                }
              </button>
              @if (example.url) {
                <a
                  class="icon-btn read"
                  [href]="example.url"
                  target="_blank"
                  rel="noopener"
                  [title]="'Read about it in the tutorial: ' + example.section"
                  [attr.aria-label]="'Read about ' + example.title + ' in the tutorial'"
                >
                  <i class="codicon codicon-book" aria-hidden="true"></i>
                </a>
              }
            </li>
          }
        </ul>
      } @empty {
        <p class="none">No example matches “{{ query() }}”.</p>
      }
      <!-- Those of cvc5 come from GitHub, below those of the tutorial. -->
      @if (examples.list() === null && !examples.failed()) {
        <div class="empty"><span class="spinner"></span></div>
      } @else if (examples.failed()) {
        <div class="notice notice-warning">
          <span>The examples of cvc5 could not be loaded.</span>
          <button type="button" class="link" (click)="examples.load()">Retry</button>
        </div>
      }
    </div>

    <p class="source">
      From the
      <a href="https://cvc5.github.io/tutorials/beginners/" target="_blank" rel="noopener"
        >beginner’s tutorial</a
      >
      and
      <a
        href="https://github.com/cvc5/cvc5/tree/main/examples/api/smtlib"
        target="_blank"
        rel="noopener"
        >cvc5/examples/api/smtlib</a
      >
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
    li {
      display: flex;
      align-items: center;
      gap: 2px;
    }
    li .item {
      flex: 1;
      min-width: 0;
    }
    .section {
      color: var(--text-faint);
      font-size: 12px;
    }
    .item.current .section {
      color: var(--text-muted);
    }
    .read {
      flex: none;
      width: 26px;
      height: 26px;
      color: var(--text-faint);
      text-decoration: none;
    }
    .read:hover {
      color: var(--accent);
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

  /** The tutorial first, in its order; then the examples of cvc5. */
  protected readonly groups = computed(() => {
    const query = this.query().trim().toLowerCase();
    const matches = (examples: Example[]) =>
      examples.filter(
        (example) =>
          !query ||
          [example.title ?? title(example.name), example.section ?? '', example.path].some((text) =>
            text.toLowerCase().includes(query),
          ),
      );
    const cvc5 = matches(this.examples.list() ?? []);
    return [
      { label: 'Beginner’s tutorial', examples: matches(TUTORIAL) },
      { label: 'cvc5 · SMT-LIB', examples: cvc5.filter((e) => e.language === 'smtlib') },
      { label: 'cvc5 · SyGuS', examples: cvc5.filter((e) => e.language === 'sygus') },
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

  protected open(example: Example): void {
    void this.ws.openExample(example);
    this.picked.emit();
  }
}
