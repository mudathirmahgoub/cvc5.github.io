/**
 * S-expressions of SMT-LIB and SyGuS: the problems, and the output of cvc5.
 *
 *   parse('(assert (> x 0)) ; a comment')
 *   // [{ type: 'list', items: [assert, (> x 0)], line: 1, column: 1, ... }]
 *
 * Lines and columns start at 1, as in the messages of cvc5 ("code.txt:3.14").
 */

export interface Atom {
  type: 'atom';
  /** As written: `x`, `|a b|`, `"it said ""hi"""`, `#b101`. */
  text: string;
  line: number;
  column: number;
}

export interface List {
  type: 'list';
  items: SExpr[];
  line: number;
  column: number;
  endLine: number;
  /** Offsets of `(` and after `)` in the text, to take the list as written. */
  start: number;
  end: number;
}

export type SExpr = Atom | List;

interface Token {
  kind: '(' | ')' | 'atom';
  text: string;
  offset: number;
  line: number;
  column: number;
}

function* tokens(text: string): Generator<Token> {
  let line = 1;
  let lineStart = 0;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '\n') {
      line++;
      lineStart = ++i;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    const start = i;
    const column = i - lineStart + 1;
    if (c === ';') {
      while (i < n && text[i] !== '\n') {
        i++;
      }
      continue;
    }
    if (c === '(' || c === ')') {
      i++;
      yield { kind: c, text: c, offset: start, line, column };
      continue;
    }
    const startLine = line;
    if (c === '"' || c === '|') {
      // A string ends at a quote not followed by another ("" is a quote);
      // a quoted symbol ends at the next bar. Both may span lines.
      i++;
      while (i < n) {
        if (text[i] === '\n') {
          line++;
          lineStart = i + 1;
        } else if (text[i] === c) {
          if (c === '"' && text[i + 1] === '"') {
            i++;
          } else {
            break;
          }
        }
        i++;
      }
      i = Math.min(i + 1, n);
    } else {
      while (i < n && !' \t\r\n();"|'.includes(text[i])) {
        i++;
      }
    }
    yield { kind: 'atom', text: text.slice(start, i), offset: start, line: startLine, column };
  }
}

/** The s-expressions of a text. It never fails: a `)` too many is skipped, open lists end at the end. */
export function parse(text: string): SExpr[] {
  const top: SExpr[] = [];
  const open: List[] = [];
  let last: Token | null = null;
  for (const token of tokens(text)) {
    last = token;
    if (token.kind === '(') {
      const list: List = {
        type: 'list',
        items: [],
        line: token.line,
        column: token.column,
        endLine: token.line,
        start: token.offset,
        end: text.length,
      };
      (open.length ? open[open.length - 1].items : top).push(list);
      open.push(list);
    } else if (token.kind === ')') {
      const list = open.pop();
      if (list) {
        list.endLine = token.line;
        list.end = token.offset + 1;
      }
    } else {
      const atom: Atom = { type: 'atom', text: token.text, line: token.line, column: token.column };
      (open.length ? open[open.length - 1].items : top).push(atom);
    }
  }
  for (const list of open) {
    list.endLine = last?.line ?? list.line;
  }
  return top;
}

/** The symbol at the head of a list: `assert` for `(assert ...)`. */
export function head(expr: SExpr): string | null {
  return expr.type === 'list' && expr.items[0]?.type === 'atom' ? expr.items[0].text : null;
}

/** The value of a string literal: `"say ""hi"""` gives `say "hi"`. */
export function unquote(text: string): string {
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/""/g, '"');
  }
  if (text.length >= 2 && text.startsWith('|') && text.endsWith('|')) {
    return text.slice(1, -1);
  }
  return text;
}

/** An s-expression on one line: `(define-fun x () Int 1)`. */
export function print(expr: SExpr): string {
  return expr.type === 'atom' ? expr.text : `(${expr.items.map(print).join(' ')})`;
}

/**
 * An s-expression on several lines when it is wider than `width`, its
 * arguments indented under it:
 *
 *   (ite (<= x y)
 *     y
 *     x)
 */
export function pretty(expr: SExpr, width = 72, indent = 0): string {
  const flat = print(expr);
  if (expr.type === 'atom' || flat.length + indent <= width || expr.items.length < 2) {
    return flat;
  }
  // The head and its first argument share the first line: (define-fun max
  const pad = ' '.repeat(indent + 2);
  const [first, second, ...rest] = expr.items;
  const start = `(${print(first)} `;
  return (
    start +
    pretty(second, width, indent + start.length) +
    rest.map((item) => `\n${pad}${pretty(item, width, indent + 2)}`).join('') +
    ')'
  );
}

/** A command of a problem: `(check-sat)` on line 12. */
export interface Command {
  name: string;
  line: number;
  column: number;
  endLine: number;
  args: SExpr[];
}

export function commands(text: string): Command[] {
  return parse(text).flatMap((expr) => {
    const name = head(expr);
    return name && expr.type === 'list'
      ? [
          {
            name,
            line: expr.line,
            column: expr.column,
            endLine: expr.endLine,
            args: expr.items.slice(1),
          },
        ]
      : [];
  });
}

/** Commands that cvc5 answers with sat, unsat or unknown, or with a SyGuS solution. */
export const QUERIES = new Set([
  'check-sat',
  'check-sat-assuming',
  'check-synth',
  'check-synth-next',
]);

/** SyGuS has commands SMT-LIB does not have. */
const SYGUS_COMMANDS = new Set([
  'synth-fun',
  'synth-inv',
  'check-synth',
  'check-synth-next',
  'constraint',
  'assume',
  'inv-constraint',
  'declare-var',
  'chc-constraint',
]);

export function isSygus(text: string): boolean {
  return commands(text).some((command) => SYGUS_COMMANDS.has(command.name));
}

/** The logic of `(set-logic QF_LIA)`, or null. */
export function logicOf(text: string): string | null {
  const command = commands(text).find((c) => c.name === 'set-logic');
  const logic = command?.args[0];
  return logic?.type === 'atom' ? logic.text : null;
}

export interface Declaration {
  name: string;
  /** declare-const, define-fun, a constructor of declare-datatype, ... */
  kind: string;
  line: number;
}

/** The names a problem declares, for completion: constants, functions, sorts, datatypes. */
export function declarations(text: string): Declaration[] {
  const result: Declaration[] = [];
  const add = (expr: SExpr | undefined, kind: string) => {
    if (expr?.type === 'atom') {
      result.push({ name: expr.text, kind, line: expr.line });
    }
  };
  for (const command of commands(text)) {
    const [first, second] = command.args;
    switch (command.name) {
      case 'declare-const':
      case 'declare-fun':
      case 'define-fun':
      case 'define-fun-rec':
      case 'define-const':
      case 'declare-sort':
      case 'define-sort':
      case 'synth-fun':
      case 'synth-inv':
      case 'declare-var':
        add(first, command.name);
        break;
      case 'define-funs-rec':
        if (first?.type === 'list') {
          first.items.forEach(
            (item) => item.type === 'list' && add(item.items[0], 'define-funs-rec'),
          );
        }
        break;
      case 'declare-datatype':
        add(first, 'datatype');
        addConstructors(second, result);
        break;
      case 'declare-datatypes':
        if (first?.type === 'list') {
          first.items.forEach((sort) => sort.type === 'list' && add(sort.items[0], 'datatype'));
        }
        if (second?.type === 'list') {
          second.items.forEach((body) => addConstructors(body, result));
        }
        break;
    }
  }
  return result;
}

/** `((nil) (cons (head Int) (tail List)))`, perhaps under `(par (T) ...)`. */
function addConstructors(body: SExpr | undefined, result: Declaration[]): void {
  if (body?.type !== 'list') {
    return;
  }
  const constructors = head(body) === 'par' ? body.items[2] : body;
  if (constructors?.type !== 'list') {
    return;
  }
  for (const constructor of constructors.items) {
    if (constructor.type !== 'list' || constructor.items[0]?.type !== 'atom') {
      continue;
    }
    const name = constructor.items[0];
    result.push({ name: name.text, kind: 'constructor', line: name.line });
    for (const selector of constructor.items.slice(1)) {
      if (selector.type === 'list' && selector.items[0]?.type === 'atom') {
        result.push({
          name: selector.items[0].text,
          kind: 'selector',
          line: selector.items[0].line,
        });
      }
    }
  }
}
