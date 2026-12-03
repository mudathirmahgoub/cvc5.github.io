import { InjectionToken } from '@angular/core';

/** Runtime configuration, read from `public/environment.js`. */
export interface Cvc5Environment {
  /** Base URL of the cvc5 web service, e.g. `https://kind.cs.uiowa.edu/cvc5services/`. */
  apiUrl: string;
  /** Folder of cvc5.js and cvc5.wasm, as a full URL ending with `/`. */
  wasmUrl: string;
}

declare global {
  interface Window {
    cvc5Environment?: Partial<Cvc5Environment>;
  }
}

export const DEFAULT_API_URL = 'https://kind.cs.uiowa.edu/cvc5services/';
/** The copy of cvc5 in the app (scripts/fetch-wasm.sh). */
export const DEFAULT_WASM_URL = 'cvc5/';

export function normalizeApiUrl(url: string | undefined | null): string {
  const value = (url ?? '').trim() || DEFAULT_API_URL;
  return value.endsWith('/') ? value : value + '/';
}

/**
 * The folder of cvc5, as a full URL:
 *
 *   wasmFolder(undefined, 'https://you.github.io/app/')     // 'https://you.github.io/app/cvc5/'
 *   wasmFolder('https://buildbot/wasm', 'https://...')      // 'https://buildbot/wasm/'
 */
export function wasmFolder(url: string | undefined | null, base: string): string {
  const value = (url ?? '').trim() || DEFAULT_WASM_URL;
  return new URL(value.endsWith('/') ? value : value + '/', base).href;
}

/**
 * `?api=http://localhost:8090/cvc5services/` points the page at a local web
 * service, and `?wasm=http://localhost:8000/` at a local build of cvc5, for
 * testing. Only local addresses: a link must not send the problems of its
 * readers to another server, nor run another server's code in this page.
 *
 *   localOverride('?wasm=http://localhost:8000/', 'wasm')    // 'http://localhost:8000/'
 *   localOverride('?wasm=https://example.com/', 'wasm')      // null
 */
export function localOverride(search: string, name: 'api' | 'wasm'): string | null {
  const value = new URLSearchParams(search).get(name);
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

export const CVC5_ENVIRONMENT = new InjectionToken<Cvc5Environment>('CVC5_ENVIRONMENT', {
  providedIn: 'root',
  factory: () => ({
    apiUrl: normalizeApiUrl(
      localOverride(location.search, 'api') ?? window.cvc5Environment?.apiUrl,
    ),
    wasmUrl: wasmFolder(
      localOverride(location.search, 'wasm') ?? window.cvc5Environment?.wasmUrl,
      document.baseURI,
    ),
  }),
});
