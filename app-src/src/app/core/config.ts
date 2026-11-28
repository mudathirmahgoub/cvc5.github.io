import { InjectionToken } from '@angular/core';

/** Runtime configuration, read from `public/environment.js`. */
export interface Cvc5Environment {
  /** Base URL of the cvc5 web service, e.g. `https://kind.cs.uiowa.edu/cvc5services/`. */
  apiUrl: string;
}

declare global {
  interface Window {
    cvc5Environment?: Partial<Cvc5Environment>;
  }
}

export const DEFAULT_API_URL = 'https://kind.cs.uiowa.edu/cvc5services/';

export function normalizeApiUrl(url: string | undefined | null): string {
  const value = (url ?? '').trim() || DEFAULT_API_URL;
  return value.endsWith('/') ? value : value + '/';
}

/**
 * `?api=http://localhost:8090/cvc5services/` points the page at a local web
 * service, for testing. Only local addresses: a link must not send the
 * problems of its readers to another server.
 */
export function apiOverride(search: string): string | null {
  const api = new URLSearchParams(search).get('api');
  if (!api) {
    return null;
  }
  try {
    const url = new URL(api);
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

export const CVC5_ENVIRONMENT = new InjectionToken<Cvc5Environment>('CVC5_ENVIRONMENT', {
  providedIn: 'root',
  factory: () => ({
    apiUrl: normalizeApiUrl(apiOverride(location.search) ?? window.cvc5Environment?.apiUrl),
  }),
});
