import { CheckStatus, CheckerInfo, ProofFormat } from './api';

/**
 * Proofs made and checked in the browser, as the web service makes and checks
 * them (ProofClient.java): the same options of cvc5, checkers and verdicts.
 */

/** Options of cvc5 for a format, before those of the user. */
export const PROOF_OPTIONS: Record<ProofFormat, string[]> = {
  // Ethos rejects the `let`s that cvc5 prints in definitions otherwise.
  cpc: ['--dag-thresh=0'],
  // Rewrite steps that Carcara checks with cvc5's rules, instead of holes.
  alethe: ['--proof-granularity=dsl-rewrite'],
  dot: [],
};

/** A checker built for WebAssembly by scripts/build-checkers.sh. */
export interface BrowserChecker extends CheckerInfo {
  /** Where the proof is written, in the checker's files. */
  file: string;
  /** Text put before the proof: the signature for Ethos. */
  prelude?: string;
  /** Carcara also reads the problem, at /problem.smt2. */
  problem?: boolean;
  args: string[];
  /** Last line printed for a correct proof. */
  valid: string;
  /** Last line printed for a correct proof with holes, whatever the exit code. */
  incomplete?: string;
  /** Found in the output when the checker does not know a part of the proof. */
  unsupported?: RegExp;
}

export const BROWSER_CHECKERS: BrowserChecker[] = [
  {
    name: 'ethos',
    format: 'cpc',
    description: 'Checks CPC proofs against the Eunoia signature of cvc5.',
    file: '/proof.eo',
    prelude: '(include "/cpc/Cpc.eo")\n(include "/cpc/expert/CpcExpert.eo")\n',
    args: ['--require-proof-of-false', '/proof.eo'],
    valid: 'correct',
    incomplete: 'incomplete',
  },
  {
    name: 'logos',
    format: 'cpc',
    description:
      'Checks CPC proofs; its rules are verified in Lean. It covers the core theories of cvc5.',
    file: '/proof.cpc',
    args: ['/proof.cpc'],
    valid: 'correct',
    incomplete: 'incomplete',
    unsupported: /failed to parse/,
  },
  {
    name: 'kairos',
    format: 'cpc',
    description:
      'Checks CPC proofs as Logos does, faster; proven in Lean to accept only what Logos accepts.',
    file: '/proof.cpc',
    args: ['/proof.cpc'],
    valid: 'correct',
    incomplete: 'incomplete',
    unsupported: /failed to parse/,
  },
  {
    name: 'carcara',
    format: 'alethe',
    description:
      'Checks Alethe proofs. Alethe proofs of bit-vectors, strings and datatypes are experimental in cvc5.',
    file: '/proof.alethe',
    problem: true,
    args: [
      'check',
      '--allow-int-real-subtyping',
      '--expand-let-bindings',
      '--ignore-unknown-rules',
      '--rare-file',
      '/rewrites.eo',
      '/proof.alethe',
      '/problem.smt2',
    ],
    valid: 'valid',
    incomplete: 'holey',
    unsupported: /parser error/,
  },
];

/**
 * The answer, the proof and the rest of what cvc5 printed with --dump-proofs:
 *
 *   splitProof('unsat\n(\n(assume @p1 false)\n)\n')
 *   // { result: 'unsat', proof: '(assume @p1 false)', output: 'unsat\n' }
 *
 * Instead of a proof, cvc5 may print an error in the parentheses:
 *
 *   unsat
 *   (
 *   (error "Proof unsupported by Alethe: contains operator set.inter"))
 */
export function splitProof(stdout: string): {
  result: string | null;
  proof: string | null;
  output: string;
} {
  const lines = stdout.split(/\r?\n/);
  let result: string | null = null;
  let proof: string | null = null;
  let output = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (result === null && (line === 'sat' || line === 'unsat' || line === 'unknown')) {
      result = line;
    }
    if (
      proof === null &&
      line === 'unsat' &&
      i + 2 < lines.length &&
      lines[i + 1].trim() === '(' &&
      !lines[i + 2].trim().startsWith('(error ')
    ) {
      let end = i + 2;
      while (end < lines.length && lines[end].trim() !== ')') {
        end++;
      }
      if (end < lines.length) {
        result = 'unsat';
        proof = lines.slice(i + 2, end).join('\n');
        output += lines[i] + '\n';
        i = end;
        continue;
      }
    }
    output += lines[i] + (i + 1 < lines.length ? '\n' : '');
  }
  return { result, proof, output };
}

/**
 * The problem for Carcara, which knows `define-fun` but not `define-const`:
 *
 *   desugarDefineConst('(define-const ab String "ab")')   // '(define-fun ab () String "ab")'
 */
export function desugarDefineConst(code: string): string {
  return code.replace(/\(\s*define-const\s+(\|[^|]*\||[^\s()|]+)\s/g, '(define-fun $1 () ');
}

/** Why the checkers have no proof to check. */
export function noProofReason(output: string, result: string | null, timedOut: boolean): string {
  // e.g. "Proof unsupported by Alethe: contains operator set.inter"
  const unsupported = /Proof unsupported by (\w+): ([^"\n]*)/.exec(output);
  if (unsupported) {
    return `cvc5 cannot give this proof in ${unsupported[1]}: it ${unsupported[2].trim()}.`;
  }
  if (timedOut || output.includes('interrupted by timeout')) {
    return 'cvc5 reached its time limit before printing a proof.';
  }
  if (result === 'sat') {
    return 'The problem is satisfiable: cvc5 gives proofs of unsatisfiability only.';
  }
  if (result === 'unknown') {
    return 'cvc5 answered unknown, so there is no proof.';
  }
  return 'cvc5 printed no proof. See its output.';
}

/** The output of a checker, without terminal colors or the C++ locations of its errors. */
export function cleanOutput(text: string): string {
  return text
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/^Fatal failure within .*\r?\n?/gm, '')
    .trim();
}

/**
 * The verdict of a checker on a proof:
 *
 *   verdict(ethos, 'correct', 0, false)                                 // 'valid'
 *   verdict(carcara, 'holey', 0, false)                                 // 'incomplete'
 *   verdict(kairos, 'incomplete', 2, false)                             // 'incomplete'
 *   verdict(logos, 'Error: failed to parse command ...', 1, false)      // 'unsupported'
 *   verdict(ethos, 'Error: A step of rule cong failed to check.', 134, false)   // 'invalid'
 *   verdict(kairos, 'Maximum call stack size exceeded', 134, false)     // 'error'
 */
export function verdict(
  checker: BrowserChecker,
  output: string,
  exitCode: number,
  timedOut: boolean,
): CheckStatus {
  const lines = output.trim().split(/\r?\n/);
  const last = lines[lines.length - 1]?.trim() ?? '';
  if (timedOut) {
    return 'timeout';
  }
  // Out of the stack of the browser (public/cvc5/checker.js): no verdict on the proof.
  if (/Maximum call stack size exceeded|too much recursion/.test(output)) {
    return 'error';
  }
  if (exitCode === 0 && last === checker.valid) {
    return 'valid';
  }
  // Ethos exits with 0 for a proof with holes, Logos and Kairos with 2.
  if (checker.incomplete && last === checker.incomplete) {
    return 'incomplete';
  }
  if (checker.unsupported?.test(output)) {
    return 'unsupported';
  }
  return 'invalid';
}
