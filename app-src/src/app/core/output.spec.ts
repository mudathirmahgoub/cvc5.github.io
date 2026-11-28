import { interpret } from './output';

describe('interpret', () => {
  it('matches answers with the queries of the problem', () => {
    const problem =
      '(set-logic QF_LIA)\n(declare-const x Int)\n(check-sat)\n\n(check-sat-assuming (false))';
    const result = interpret('sat\nunsat\n', problem);
    expect(result.answers).toEqual([
      { line: 3, answer: 'sat' },
      { line: 5, answer: 'unsat' },
    ]);
  });

  it('reads models as tables', () => {
    const output = 'sat\n(\n(define-fun x () Int 1)\n(define-fun f ((y Int)) Int (+ y 1))\n)\n';
    const [, model] = interpret(output, '(check-sat)\n(get-model)').items;
    expect(model).toMatchObject({
      kind: 'model',
      entries: [
        { name: 'x', params: '', sort: 'Int', value: '1' },
        { name: 'f', params: '(y Int)', sort: 'Int', value: '(+ y 1)' },
      ],
    });
  });

  it('reads values', () => {
    const [, values] = interpret(
      'sat\n((x 2) ((+ x 1) 3))\n',
      '(check-sat)\n(get-value (x (+ x 1)))',
    ).items;
    expect(values).toMatchObject({
      kind: 'values',
      pairs: [
        { term: 'x', value: '2' },
        { term: '(+ x 1)', value: '3' },
      ],
    });
  });

  it('reads SyGuS solutions as answers of check-synth', () => {
    const output = '(\n(define-fun max ((x Int) (y Int)) Int (ite (<= x y) y x))\n)\n';
    const result = interpret(
      output,
      '(set-logic LIA)\n(synth-fun max ((x Int) (y Int)) Int)\n(check-synth)',
    );
    expect(result.items[0]).toMatchObject({
      kind: 'solution',
      line: 3,
      entries: [{ name: 'max' }],
    });
    expect(result.answers).toEqual([{ line: 3, answer: 'solution' }]);
  });

  it('finds where an error is, on the server and in the browser', () => {
    const server = interpret(
      `(error "Parse Error: code.txt:3.14: Symbol 'y' not declared as a variable")`,
      '',
    );
    expect(server.items[0]).toEqual({
      kind: 'error',
      message: "Parse Error: Symbol 'y' not declared as a variable",
      line: 3,
      column: 14,
    });
    const browser = interpret(`(error "Parse Error: /input.smt2:4.1: Expected a RPAREN_TOK")`, '');
    expect(browser.items[0]).toMatchObject({ line: 4, column: 1 });
    expect(browser.errors).toBe(1);
  });

  it('keeps errors without a place', () => {
    const result = interpret('(error "cannot get value unless model generation is enabled")', '');
    expect(result.items[0]).toMatchObject({ kind: 'error', line: null });
  });

  it('keeps echoed strings apart, and words of a line together', () => {
    const result = interpret('"Checking"\n"Unsat == ENTAILED"\ncvc5 interrupted by timeout.\n', '');
    expect(result.items).toEqual([
      { kind: 'text', text: 'Checking' },
      { kind: 'text', text: 'Unsat == ENTAILED' },
      { kind: 'timeout', message: 'cvc5 interrupted by timeout.' },
    ]);
  });

  it('drops the noise of cvc5 in WebAssembly', () => {
    const result = interpret(
      'warning: unsupported syscall: __syscall_prlimit64\nsat\n',
      '(check-sat)',
    );
    expect(result.items).toEqual([{ kind: 'answer', answer: 'sat', line: 1 }]);
  });
});
