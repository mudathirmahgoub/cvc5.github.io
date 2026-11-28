import { buildIndex } from './examples';

describe('buildIndex', () => {
  const paths = [
    'smtlib/bitvectors.smt2',
    'smtlib/bitvectors_and_arrays.smt2',
    'smtlib/floating_point_arith.smt2',
    'smtlib/sygus-fun.sy',
    'cpp/bitvectors.cpp',
    'cpp/sygus-fun.cpp',
    'java/BitVectors.java',
    'python/pythonic/bitvectors.py',
    'python/floating_point.py',
    'python/utils.py',
    'smtlib/README.md',
  ];
  const index = buildIndex(paths);
  const byName = Object.fromEntries(index.map((example) => [example.name, example]));

  it('lists the SMT-LIB and SyGuS examples', () => {
    expect(index.map((e) => `${e.language}:${e.name}`)).toEqual([
      'smtlib:bitvectors',
      'smtlib:bitvectors_and_arrays',
      'smtlib:floating_point_arith',
      'sygus:sygus-fun',
    ]);
  });

  it('finds their versions in the APIs', () => {
    expect(byName['bitvectors'].variants).toEqual({
      cpp: 'cpp/bitvectors.cpp',
      java: 'java/BitVectors.java',
      pythonic: 'python/pythonic/bitvectors.py',
    });
    expect(byName['sygus-fun'].variants).toEqual({ cpp: 'cpp/sygus-fun.cpp' });
  });

  it('finds versions with shorter names, unless another example has that name', () => {
    expect(byName['floating_point_arith'].variants).toEqual({ python: 'python/floating_point.py' });
    expect(byName['bitvectors_and_arrays'].variants).toEqual({});
  });
});
