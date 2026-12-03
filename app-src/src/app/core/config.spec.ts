import { localOverride, wasmFolder } from './config';

describe('wasmFolder', () => {
  const base = 'https://you.github.io/app/';

  it('is the copy in the app by default', () => {
    expect(wasmFolder(undefined, base)).toBe('https://you.github.io/app/cvc5/');
    expect(wasmFolder('  ', base)).toBe('https://you.github.io/app/cvc5/');
  });

  it('takes a folder of another site, with or without its last slash', () => {
    expect(wasmFolder('https://buildbot-cvc5.stanford.edu/wasm', base)).toBe(
      'https://buildbot-cvc5.stanford.edu/wasm/',
    );
    expect(wasmFolder('https://buildbot-cvc5.stanford.edu/wasm/', base)).toBe(
      'https://buildbot-cvc5.stanford.edu/wasm/',
    );
  });

  it('reads a relative folder from the page', () => {
    expect(wasmFolder('../cvc5-1.4.1', base)).toBe('https://you.github.io/cvc5-1.4.1/');
  });
});

describe('localOverride', () => {
  it('takes local addresses only', () => {
    expect(localOverride('?wasm=http://localhost:8000/', 'wasm')).toBe('http://localhost:8000/');
    expect(localOverride('?wasm=http://127.0.0.1:8000/b/', 'wasm')).toBe(
      'http://127.0.0.1:8000/b/',
    );
    expect(localOverride('?wasm=https://example.com/', 'wasm')).toBeNull();
    expect(localOverride('?wasm=cvc5/', 'wasm')).toBeNull();
  });

  it('reads only the parameter asked for', () => {
    const search = '?api=http://localhost:8090/cvc5services/';
    expect(localOverride(search, 'api')).toBe('http://localhost:8090/cvc5services/');
    expect(localOverride(search, 'wasm')).toBeNull();
  });
});
