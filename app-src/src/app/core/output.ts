import { QUERIES, SExpr, commands, head, parse, print, unquote } from './sexpr';

/**
 * The output of cvc5, read as answers, models, values, errors and text.
 *
 *   interpret('sat\n(\n(define-fun x () Int 1)\n)', '(check-sat)\n(get-model)')
 *   // items: [{ kind: 'answer', answer: 'sat', line: 1 },
 *   //         { kind: 'model', entries: [{ name: 'x', params: '', sort: 'Int', value: '1' }] }]
 *
 * The answers are matched, in order, with the queries of the problem
 * (check-sat, check-sat-assuming, check-synth), to show each next to its line.
 */

export type Answer = 'sat' | 'unsat' | 'unknown' | 'infeasible' | 'fail' | 'solution';

export interface Definition {
  name: string;
  /** `(x Int) (y Int)`, or empty for a constant. */
  params: string;
  sort: string;
  value: string;
}

export type Item =
  | { kind: 'answer'; answer: Answer; line: number | null }
  | { kind: 'model'; entries: Definition[]; text: string }
  | { kind: 'solution'; entries: Definition[]; text: string; line: number | null }
  | { kind: 'values'; pairs: { term: string; value: string }[]; text: string }
  | { kind: 'error'; message: string; line: number | null; column: number | null }
  | { kind: 'timeout'; message: string }
  | { kind: 'sexpr'; text: string }
  | { kind: 'text'; text: string };

export interface Interpretation {
  items: Item[];
  /** The answer of each query, by line of the problem. */
  answers: { line: number; answer: Answer }[];
  errors: number;
}

/** Lines cvc5 in WebAssembly prints that say nothing about the problem. */
const NOISE = [
  /^warning: unsupported syscall/,
  /^program exited \(with status: \d+\), but keepRuntimeAlive\(\)/,
];

/** Whether cvc5 in WebAssembly printed a line that says nothing about the problem. */
export function isNoise(line: string): boolean {
  return NOISE.some((noise) => noise.test(line));
}

const ANSWERS = new Set(['sat', 'unsat', 'unknown', 'infeasible', 'fail']);

/**
 * `Parse Error: code.txt:3.14: Symbol 'y' not declared` is at line 3,
 * column 14; the file is code.txt on the server and /input.smt2 in the browser.
 */
const LOCATION =
  /^(?:(Parse Error): )?(?:[^\s:]*?(?:code\.txt|input\.smt2|input\.sy)):(\d+)\.(\d+):\s*/;

export function interpret(output: string, problem: string): Interpretation {
  const text = output
    .split('\n')
    .filter((line) => !isNoise(line))
    .join('\n');
  const queries = commands(problem).filter((command) => QUERIES.has(command.name));
  const items: Item[] = [];
  const answers: Interpretation['answers'] = [];
  let next = 0;
  const answered = (answer: Answer): number | null => {
    const query = queries[next++];
    if (query) {
      answers.push({ line: query.line, answer });
    }
    return query?.line ?? null;
  };

  // Words on one line are one text: "cvc5 interrupted by timeout."
  let wordsLine = -1;
  for (const expr of parse(text)) {
    const source = expr.type === 'list' ? text.slice(expr.start, expr.end) : expr.text;
    const last = items[items.length - 1];
    if (expr.type === 'atom' && !ANSWERS.has(expr.text) && !/^["|]/.test(expr.text)) {
      if (last?.kind === 'text' && wordsLine === expr.line) {
        last.text += ' ' + expr.text;
      } else {
        items.push({ kind: 'text', text: expr.text });
      }
      wordsLine = expr.line;
      continue;
    }
    wordsLine = -1;
    if (expr.type === 'atom') {
      if (ANSWERS.has(expr.text)) {
        const answer = expr.text as Answer;
        items.push({ kind: 'answer', answer, line: answered(answer) });
      } else {
        items.push({ kind: 'text', text: unquote(expr.text) });
      }
      continue;
    }
    const name = head(expr);
    if (name === 'error') {
      items.push(errorItem(expr.items[1]));
      continue;
    }
    const definitions = asDefinitions(expr.items);
    if (definitions && queries[next]?.name.startsWith('check-synth')) {
      items.push({
        kind: 'solution',
        entries: definitions,
        text: source,
        line: answered('solution'),
      });
    } else if (definitions) {
      items.push({ kind: 'model', entries: definitions, text: source });
    } else if (expr.items.length > 0 && expr.items.every(isPair)) {
      items.push({
        kind: 'values',
        pairs: expr.items.map((pair) => {
          const [term, value] = (pair as Extract<SExpr, { type: 'list' }>).items;
          return { term: print(term), value: print(value) };
        }),
        text: source,
      });
    } else {
      items.push({ kind: 'sexpr', text: source });
    }
  }
  const result = items.map(asTimeout);
  return {
    items: result,
    answers,
    errors: result.filter((item) => item.kind === 'error').length,
  };
}

/** cvc5 prints "cvc5 interrupted by timeout." when it reaches its time limit. */
function asTimeout(item: Item): Item {
  return item.kind === 'text' && /interrupted by (timeout|resource limit)/.test(item.text)
    ? { kind: 'timeout', message: item.text }
    : item;
}

function errorItem(message: SExpr | undefined): Item {
  const text = message ? unquote(print(message)) : 'cvc5 reported an error.';
  const location = LOCATION.exec(text);
  if (!location) {
    return { kind: 'error', message: text, line: null, column: null };
  }
  const rest = text.slice(location[0].length);
  return {
    kind: 'error',
    message: location[1] ? `${location[1]}: ${rest}` : rest,
    line: Number(location[2]),
    column: Number(location[3]),
  };
}

/** `(define-fun x () Int 1)` items, as in a model or a SyGuS solution; null if they are not all such. */
function asDefinitions(items: SExpr[]): Definition[] | null {
  if (items.length === 0) {
    return null;
  }
  const result: Definition[] = [];
  for (const item of items) {
    const name = head(item);
    if (item.type !== 'list' || !(name === 'define-fun' || name === 'define-fun-rec')) {
      return null;
    }
    const [, symbol, params, sort, ...body] = item.items;
    if (!symbol || !params || !sort || params.type !== 'list') {
      return null;
    }
    result.push({
      name: print(symbol),
      params: params.items.map(print).join(' '),
      sort: print(sort),
      value: body.map(print).join(' '),
    });
  }
  return result;
}

function isPair(expr: SExpr): boolean {
  return expr.type === 'list' && expr.items.length === 2;
}
