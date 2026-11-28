import { decode, encode, route } from './share';

describe('route', () => {
  it('reads the links of this app', () => {
    expect(route('#example=smtlib/sets.smt2')).toEqual({
      kind: 'example',
      path: 'smtlib/sets.smt2',
    });
    expect(route('#code=abc')).toEqual({ kind: 'shared', data: 'abc' });
    expect(route('')).toEqual({ kind: 'none' });
  });

  it('reads the links of the previous app', () => {
    expect(route('#examples%2Fsmt-lib%2Fsequences')).toEqual({
      kind: 'example',
      path: 'smtlib/sequences.smt2',
    });
    expect(route('#examples/sygus2/sygus-fun')).toEqual({
      kind: 'example',
      path: 'smtlib/sygus-fun.sy',
    });
    expect(route('#temp_1b2c-3d')).toEqual({ kind: 'job', id: 'temp_1b2c-3d' });
  });

  it('ignores anything else', () => {
    expect(route('#../../etc/passwd')).toEqual({ kind: 'none' });
    expect(route('#examples/smt-lib/../x')).toEqual({ kind: 'none' });
  });
});

describe('links with a problem', () => {
  it('keep the problem and its options', async () => {
    const shared = {
      code: '(set-logic QF_LIA)\n(check-sat) ; ∀ é',
      options: { 'produce-models': 'true' },
    };
    const data = await encode(shared);
    expect(data).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decode(data)).toEqual({ ...shared, name: undefined });
  });

  it('keep only plain options', async () => {
    const data = await encode({
      code: 'x',
      options: { 'bad name': 'v', ok: 'yes', n: 3 } as never,
    });
    expect((await decode(data)).options).toEqual({ ok: 'yes' });
  });

  it('refuse other data', async () => {
    await expect(decode('not-a-link')).rejects.toThrow();
  });
});
