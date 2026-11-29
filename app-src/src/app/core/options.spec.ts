import { TestBed } from '@angular/core/testing';

import { Cvc5Api, OptionInfo } from './api';
import { Options, toArgs } from './options';

const catalog: Record<string, OptionInfo> = {
  'produce-models': {
    category: 'common',
    type: 'bool',
    description: '',
    defaultValue: 'false',
    alternate: true,
  },
  'strings-exp': {
    category: 'common',
    type: 'bool',
    description: '',
    defaultValue: 'false',
    alternate: false,
  },
  seed: { category: 'common', type: 'int', description: '', defaultValue: '0' },
  simplification: { category: 'regular', type: 'mode', description: '', defaultValue: 'batch' },
};

describe('toArgs', () => {
  it('makes the arguments of cvc5, as the web service does', () => {
    expect(
      toArgs({ 'produce-models': 'true', seed: '5', simplification: 'none' }, catalog),
    ).toEqual(['--produce-models', '--seed=5', '--simplification=none']);
  });

  it('turns a flag off with --no-, when cvc5 has it', () => {
    expect(toArgs({ 'produce-models': 'false', 'strings-exp': 'false' }, catalog)).toEqual([
      '--no-produce-models',
    ]);
  });

  it('guesses flags before the list of options is loaded', () => {
    expect(toArgs({ incremental: 'true', lang: 'sygus2' }, null)).toEqual([
      '--incremental',
      '--lang=sygus2',
    ]);
  });
});

describe('Options.load', () => {
  const local = { seed: { category: 'common', type: 'int', description: '', defaultValue: '0' } };
  const server = { ...local, 'produce-models': catalog['produce-models'] };
  let api: { options: ReturnType<typeof vi.fn> };
  let options: Options;

  beforeEach(() => {
    localStorage.clear();
    api = { options: vi.fn(() => Promise.resolve(server)) };
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(local)))),
    );
    TestBed.configureTestingModule({ providers: [{ provide: Cvc5Api, useValue: api }] });
    options = TestBed.inject(Options);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads the copy in the app when cvc5 runs in the browser, never the web service', async () => {
    await options.load('browser');
    await options.browserArgs('smt2');
    expect(api.options).not.toHaveBeenCalled();
    expect(Object.keys(options.catalog()!)).toEqual(['seed']);
  });

  it('asks the web service once when cvc5 runs there', async () => {
    await options.load('browser');
    await options.load('server');
    await options.load('server');
    expect(api.options).toHaveBeenCalledTimes(1);
    expect(Object.keys(options.catalog()!)).toEqual(['seed', 'produce-models']);
  });

  it('keeps the copy when the web service is out of reach', async () => {
    api.options.mockImplementation(() => Promise.reject(new Error('unreachable')));
    await options.load('server');
    expect(Object.keys(options.catalog()!)).toEqual(['seed']);
  });
});
