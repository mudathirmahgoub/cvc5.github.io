import { Examples, TUTORIAL, buildIndex } from './examples';

describe('TUTORIAL', () => {
  it('lists the examples of the tutorial in its order, each with the section that explains it', () => {
    expect(TUTORIAL[0]).toEqual({
      name: 'Example1',
      language: 'smtlib',
      path: 'tutorial/Example1.smt2',
      title: 'Ages of Alice and Bob',
      section: 'Overview',
      url: 'https://cvc5.github.io/tutorials/beginners/overview.html#example-1',
    });
    expect(TUTORIAL.map((e) => e.name).at(-1)).toBe('sets');
    expect(new Set(TUTORIAL.map((e) => e.path)).size).toBe(TUTORIAL.length);
  });

  it('finds a tutorial example by its path, apart from the example of cvc5 of the same name', () => {
    const examples = new Examples();
    expect(examples.find('tutorial/sets.smt2')?.title).toBe('Distributivity of sets');
    expect(examples.find('smtlib/sets.smt2')?.title).toBeUndefined();
    expect(examples.find('tutorial/nothing.smt2')).toBeUndefined();
  });
});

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

describe('Examples', () => {
  /** GitHub's listing of examples/api/smtlib. */
  const listing = [
    { type: 'file', path: 'examples/api/smtlib/sets.smt2' },
    { type: 'file', path: 'examples/api/smtlib/CMakeLists.txt' },
  ];
  const answer = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  let fetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    fetch = vi.fn(() => answer(200, listing));
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lists the examples of cvc5 on GitHub, once a day', async () => {
    await new Examples().load();
    await new Examples().load();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toContain('api.github.com/repos/cvc5/cvc5/contents');
  });

  it('keeps the list of yesterday when GitHub refuses', async () => {
    localStorage.setItem(
      'cvc5.examples',
      JSON.stringify({ time: Date.now() - 2 * 86_400_000, paths: ['smtlib/sets.smt2'] }),
    );
    fetch.mockImplementation(() => answer(403, { message: 'API rate limit exceeded' }));
    const examples = new Examples();
    await examples.load();
    expect(examples.list()?.map((e) => e.name)).toEqual(['sets']);
    expect(examples.failed()).toBe(false);
  });

  it('fails without any list', async () => {
    fetch.mockImplementation(() => answer(403, {}));
    const examples = new Examples();
    await examples.load();
    expect(examples.failed()).toBe(true);
  });

  it('finds an example by its path alone, for a link', () => {
    expect(new Examples().find('smtlib/sets.smt2')?.name).toBe('sets');
    expect(new Examples().find('cpp/sets.cpp')).toBeUndefined();
    expect(new Examples().find('smtlib/../secret.smt2')).toBeUndefined();
  });

  it('reads an example of the tutorial from cvc5/tutorials', async () => {
    fetch.mockImplementation(() => Promise.resolve(new Response('(set-logic QF_FS)')));
    expect(await new Examples().file('tutorial/sets.smt2')).toBe('(set-logic QF_FS)');
    expect(String(fetch.mock.calls[0][0])).toBe(
      'https://raw.githubusercontent.com/cvc5/tutorials/main/beginners/examples/sets.smt2',
    );
  });
});
