import { commands, declarations, isSygus, logicOf, parse, pretty, print, unquote } from './sexpr';

describe('parse', () => {
  it('reads lists, atoms and their positions', () => {
    const [expr] = parse('\n  (assert (> x 0))');
    expect(expr).toMatchObject({ type: 'list', line: 2, column: 3 });
    expect(print(expr)).toBe('(assert (> x 0))');
  });

  it('skips comments, and keeps strings and quoted symbols whole', () => {
    const exprs = parse('; (not code)\n(echo "a ; b (c) ""d""")\n(declare-const |x y| Int)');
    expect(exprs.map(print)).toEqual(['(echo "a ; b (c) ""d""")', '(declare-const |x y| Int)']);
    expect(exprs[1].line).toBe(3);
  });

  it('never fails on unbalanced parentheses', () => {
    expect(parse(') (a (b').map(print)).toEqual(['(a (b))']);
  });

  it('remembers where a list is in the text', () => {
    const text = 'sat\n(\n(define-fun x () Int 1)\n)\n';
    const [, model] = parse(text);
    expect(model.type === 'list' && text.slice(model.start, model.end)).toBe(
      '(\n(define-fun x () Int 1)\n)',
    );
  });
});

describe('problems', () => {
  const problem = `(set-logic QF_UFLIA)
(declare-const x Int)
(declare-fun f (Int) Int)
(define-fun g ((y Int)) Int (+ y 1))
(declare-datatype List ((nil) (cons (head Int) (tail List))))
(check-sat)
(check-sat-assuming ((> x 0)))`;

  it('lists the commands', () => {
    expect(commands(problem).map((c) => `${c.line}:${c.name}`)).toEqual([
      '1:set-logic',
      '2:declare-const',
      '3:declare-fun',
      '4:define-fun',
      '5:declare-datatype',
      '6:check-sat',
      '7:check-sat-assuming',
    ]);
  });

  it('finds the logic', () => {
    expect(logicOf(problem)).toBe('QF_UFLIA');
    expect(logicOf('(check-sat)')).toBeNull();
  });

  it('finds the declared names', () => {
    expect(declarations(problem).map((d) => d.name)).toEqual([
      'x',
      'f',
      'g',
      'List',
      'nil',
      'cons',
      'head',
      'tail',
    ]);
  });

  it('tells SyGuS from SMT-LIB', () => {
    expect(isSygus(problem)).toBe(false);
    expect(isSygus('(set-logic LIA)\n(synth-fun f ((x Int)) Int)\n(check-synth)')).toBe(true);
  });
});

describe('printing', () => {
  it('breaks wide expressions into lines', () => {
    const [expr] = parse('(define-fun max ((x Int) (y Int)) Int (ite (<= x y) y x))');
    expect(pretty(expr, 30)).toBe(
      '(define-fun max\n  ((x Int) (y Int))\n  Int\n  (ite (<= x y) y x))',
    );
  });

  it('reads string literals', () => {
    expect(unquote('"say ""hi"""')).toBe('say "hi"');
    expect(unquote('|a b|')).toBe('a b');
  });
});
