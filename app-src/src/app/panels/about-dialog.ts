import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import { Cvc5Api, Versions } from '../core/api';
import { BrowserCvc5 } from '../core/wasm';

type Checker = 'ethos' | 'logos' | 'kairos' | 'carcara';

/**
 * Versions of cvc5 and of the checkers, and the keys of the app.
 *
 *   <app-about-dialog #about />  ...  about.open()
 */
@Component({
  selector: 'app-about-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="about-title" (click)="onBackdrop($event)">
      <header>
        <img src="logo.svg" width="72" height="30" alt="" />
        <h2 id="about-title">cvc5 online</h2>
        <span class="spacer"></span>
        <button type="button" class="icon-btn" aria-label="Close" (click)="close()">
          <i class="codicon codicon-close" aria-hidden="true"></i>
        </button>
      </header>
      <p>
        Solve SMT-LIB and SyGuS problems with
        <a href="https://cvc5.github.io" target="_blank" rel="noopener">cvc5</a>, and check its
        proofs.
      </p>

      <h3>Versions</h3>
      <table class="versions">
        <tr>
          <td></td>
          <th scope="col">On the server</th>
          <th scope="col">In your browser</th>
        </tr>
        <tr>
          <th scope="row">cvc5</th>
          <td>{{ versions()?.cvc5 ?? (failed() ? 'not reachable' : '…') }}</td>
          <td [title]="browser.bundled ? '' : 'From ' + browser.folder">
            {{ browser.version() ?? (browser.bundled ? local()?.cvc5 : 'not loaded yet') ?? '…' }}
          </td>
        </tr>
        @for (checker of checkers; track checker.name) {
          <tr>
            <th scope="row">
              <a [href]="checker.url" target="_blank" rel="noopener">{{ checker.label }}</a>
            </th>
            <td class="mono">{{ short(versions()?.[checker.name]) }}</td>
            <td class="mono">{{ inBrowser(checker.name) }}</td>
          </tr>
        }
      </table>

      <h3>Keys</h3>
      <table>
        <tr>
          <th>Run</th>
          <td>
            <kbd>{{ mod }}</kbd> + <kbd>Enter</kbd>
          </td>
        </tr>
        <tr>
          <th>Prove</th>
          <td>
            <kbd>{{ mod }}</kbd> + <kbd>Shift</kbd> + <kbd>Enter</kbd>
          </td>
        </tr>
        <tr>
          <th>Complete</th>
          <td><kbd>Ctrl</kbd> + <kbd>Space</kbd></td>
        </tr>
        <tr>
          <th>Comment a line</th>
          <td>
            <kbd>{{ mod }}</kbd> + <kbd>/</kbd>
          </td>
        </tr>
      </table>

      <h3>Learn more</h3>
      <ul class="links">
        <li>
          <a href="https://cvc5.github.io/docs/" target="_blank" rel="noopener">Documentation</a>
        </li>
        <li>
          <a href="https://cvc5.github.io/tutorials/beginners/" target="_blank" rel="noopener"
            >Tutorial</a
          >
        </li>
        <li>
          <a href="https://smt-lib.org/language.shtml" target="_blank" rel="noopener"
            >SMT-LIB language</a
          >
        </li>
        <li>
          <a href="https://github.com/cvc5/cvc5.github.io/issues" target="_blank" rel="noopener"
            >Report a problem with this app</a
          >
        </li>
      </ul>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(460px, calc(100vw - 32px));
      max-height: calc(100dvh - 48px);
      padding: 16px 20px 20px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface-raised);
      color: var(--text);
      box-shadow: var(--shadow);
    }
    dialog::backdrop {
      background: rgba(0, 0, 0, 0.4);
    }
    header {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    h2 {
      margin: 0;
      font-size: 17px;
    }
    .spacer {
      flex: 1;
    }
    p {
      color: var(--text-muted);
    }
    h3 {
      margin: 16px 0 6px;
      font-size: 12px;
      font-weight: 650;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--text-faint);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th {
      width: 50%;
      padding: 3px 0;
      font-weight: 500;
      text-align: left;
      color: var(--text-muted);
    }
    td {
      padding: 3px 0;
    }
    .versions th {
      width: auto;
      padding-right: 12px;
    }
    .versions th[scope='col'] {
      color: var(--text-faint);
      font-size: 12px;
    }
    a {
      color: var(--accent);
    }
    .links {
      margin: 0;
      padding-left: 18px;
      font-size: 13px;
      line-height: 1.8;
    }
  `,
})
export class AboutDialog {
  private readonly api = inject(Cvc5Api);
  protected readonly browser = inject(BrowserCvc5);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly versions = signal<Versions | null>(null);
  /** Of cvc5 and the checkers in WebAssembly: cvc5/checkers/versions.json. */
  protected readonly local = signal<Versions | null>(null);
  protected readonly failed = signal(false);
  protected readonly mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';
  protected readonly checkers: {
    name: Checker;
    label: string;
    url: string;
  }[] = [
    { name: 'ethos', label: 'Ethos', url: 'https://github.com/cvc5/ethos' },
    { name: 'logos', label: 'Logos', url: 'https://github.com/cvc5/logos' },
    { name: 'kairos', label: 'Kairos', url: 'https://github.com/ajreynol/kairos' },
    { name: 'carcara', label: 'Carcara', url: 'https://github.com/ufmg-smite/carcara' },
  ];

  open(): void {
    this.dialog().nativeElement.showModal();
    if (!this.local()) {
      fetch('cvc5/checkers/versions.json')
        .then((response) => (response.ok ? response.json() : null))
        .then((versions: Versions | null) => this.local.set(versions ?? {}))
        .catch(() => this.local.set({}));
    }
    if (!this.versions()) {
      this.api.version().then(
        (versions) => this.versions.set(versions),
        () => this.failed.set(true),
      );
    }
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) {
      this.close();
    }
  }

  /** The version of a checker in WebAssembly. */
  protected inBrowser(name: Checker): string {
    const local = this.local();
    return !local ? '…' : local[name] ? this.short(local[name]) : '—';
  }

  /** A commit as its first 7 characters. */
  protected short(version: string | undefined): string {
    if (!version) {
      return this.failed() ? '—' : '…';
    }
    return /^[0-9a-f]{40}$/.test(version) ? version.slice(0, 7) : version;
  }
}
