import { TestBed } from '@angular/core/testing';

import { Cvc5Api, OptionInfo } from './api';
import { Options, items, refusal, toArgs } from './options';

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
  output: {
    category: 'common',
    type: 'mode',
    description: '',
    defaultValue: 'none',
    multiple: true,
    allowedValues: ['none', 'inst', 'sygus'],
  },
  rweight: {
    category: 'expert',
    type: 'text',
    description: '',
    defaultValue: '',
    multiple: true,
    names: ['RewriteStep', 'ARITH_BLACK_BOX'],
  },
  'force-logic': { category: 'common', type: 'text', description: '', defaultValue: '' },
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

  it('gives each value of an option that cvc5 takes several times', () => {
    expect(toArgs({ output: 'inst,sygus', rweight: 'RewriteStep=3' }, catalog)).toEqual([
      '--output=inst',
      '--output=sygus',
      '--rweight=RewriteStep=3',
    ]);
    expect(items(' inst, ,sygus ')).toEqual(['inst', 'sygus']);
    expect(items(undefined)).toEqual([]);
  });
});

describe('refusal', () => {
  it('refuses the logics that stop cvc5', () => {
    expect(refusal('force-logic', catalog['force-logic'], 'QF_LIA')).toBeNull();
    expect(refusal('force-logic', catalog['force-logic'], 'QF_FOO')).toBe(
      'cvc5 has no logic QF_FOO.',
    );
  });

  it('refuses the weights that cvc5 would ignore', () => {
    const info = catalog['rweight'];
    expect(refusal('rweight', info, 'ARITH_BLACK_BOX=0')).toBeNull();
    expect(refusal('rweight', info, 'NoSuchStep=3')).toBe(
      'cvc5 has nothing named NoSuchStep to weigh.',
    );
    expect(refusal('rweight', info, 'RewriteStep=-1')).toBe(
      'A weight is a whole number, 0 or more.',
    );
    expect(refusal('rweight', info, 'RewriteStep')).toBe('A weight is a whole number, 0 or more.');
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
