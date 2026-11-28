import { OptionInfo } from './api';
import { toArgs } from './options';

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
