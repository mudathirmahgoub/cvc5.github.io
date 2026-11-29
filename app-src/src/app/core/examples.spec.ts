import { buildIndex } from './examples';

describe('buildIndex', () => {
  it('lists the SMT-LIB and SyGuS problems, and nothing else', () => {
    const index = buildIndex([
      'smtlib/sygus-fun.sy',
      'smtlib/bitvectors.smt2',
      'smtlib/README.md',
      'cpp/bitvectors.cpp',
      'python/pythonic/bitvectors.py',
    ]);
    expect(index).toEqual([
      { name: 'bitvectors', language: 'smtlib', path: 'smtlib/bitvectors.smt2' },
      { name: 'sygus-fun', language: 'sygus', path: 'smtlib/sygus-fun.sy' },
    ]);
  });
});
