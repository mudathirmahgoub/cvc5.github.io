import {
  BROWSER_CHECKERS,
  cleanOutput,
  desugarDefineConst,
  noProofReason,
  splitProof,
  verdict,
} from './proofs';

const checker = (name: string) => BROWSER_CHECKERS.find((c) => c.name === name)!;

describe('splitProof', () => {
  it('takes the proof out of the output', () => {
    expect(splitProof('unsat\n(\n(assume @p1 false)\n(step @p2 false)\n)\n')).toEqual({
      result: 'unsat',
      proof: '(assume @p1 false)\n(step @p2 false)',
      output: 'unsat\n',
    });
  });

  it('keeps an error that cvc5 prints instead of a proof', () => {
    const output =
      'unsat\n(\n(error "Proof unsupported by Alethe: contains operator set.inter"))\n';
    expect(splitProof(output)).toEqual({ result: 'unsat', proof: null, output });
  });

  it('has no proof for sat', () => {
    expect(splitProof('sat\n')).toEqual({ result: 'sat', proof: null, output: 'sat\n' });
  });

  it('takes the first proof, and answers unsat when there is one', () => {
    const split = splitProof('sat\nunsat\n(\n(assume a false)\n)\nunsat\n(\n(assume b false)\n)\n');
    expect(split.result).toBe('unsat');
    expect(split.proof).toBe('(assume a false)');
  });
});

describe('desugarDefineConst', () => {
  it('writes define-const as define-fun', () => {
    expect(desugarDefineConst('(define-const ab String "ab")')).toBe(
      '(define-fun ab () String "ab")',
    );
    expect(desugarDefineConst('( define-const |a b| Int 1)')).toBe('(define-fun |a b| () Int 1)');
    expect(desugarDefineConst('(define-fun f () Int 1)')).toBe('(define-fun f () Int 1)');
  });
});

describe('noProofReason', () => {
  it('explains why there is no proof', () => {
    expect(
      noProofReason(
        '(error "Proof unsupported by Alethe: contains operator set.inter")',
        'unsat',
        false,
      ),
    ).toBe('cvc5 cannot give this proof in Alethe: it contains operator set.inter.');
    expect(noProofReason('', null, true)).toBe(
      'cvc5 reached its time limit before printing a proof.',
    );
    expect(noProofReason('sat', 'sat', false)).toContain('satisfiable');
    expect(noProofReason('unknown', 'unknown', false)).toContain('unknown');
  });
});

describe('verdict', () => {
  it('reads the last line of each checker', () => {
    expect(verdict(checker('ethos'), 'correct', 0, false)).toBe('valid');
    expect(verdict(checker('ethos'), 'incomplete', 0, false)).toBe('incomplete');
    expect(verdict(checker('carcara'), 'holey', 0, false)).toBe('incomplete');
    expect(verdict(checker('carcara'), '[ERROR] checking failed\ninvalid', 1, false)).toBe(
      'invalid',
    );
    expect(verdict(checker('logos'), 'incorrect', 1, false)).toBe('invalid');
    expect(verdict(checker('kairos'), 'correct', 0, false)).toBe('valid');
  });

  it('reads a proof with holes, whatever the exit code: Logos and Kairos exit with 2', () => {
    expect(verdict(checker('logos'), 'incomplete', 2, false)).toBe('incomplete');
    expect(verdict(checker('kairos'), 'incomplete', 2, false)).toBe('incomplete');
  });

  it('tells apart a proof the checker does not know', () => {
    expect(
      verdict(
        checker('logos'),
        'Error: failed to parse command (declare-const A (Bag Int))',
        1,
        false,
      ),
    ).toBe('unsupported');
  });

  it('needs exit code 0 for a valid proof', () => {
    expect(verdict(checker('ethos'), 'correct', 134, false)).toBe('invalid');
  });

  it('tells a checker out of the stack of the browser from a rejected proof', () => {
    const output =
      'Maximum call stack size exceeded\nThe proof is too deep to check in your browser: check it on the server.';
    expect(verdict(checker('kairos'), output, 134, false)).toBe('error');
    expect(verdict(checker('logos'), 'too much recursion', 134, false)).toBe('error');
  });

  it('reports a time out first', () => {
    expect(verdict(checker('ethos'), '', -1, true)).toBe('timeout');
  });
});

describe('cleanOutput', () => {
  it('drops terminal colors and C++ locations', () => {
    expect(
      cleanOutput(
        '\x1b[1;31m[ERROR]\x1b[0m step failed\nFatal failure within void ethos::Lexer::parseError at lexer.cpp:88\nError: rule cong\n',
      ),
    ).toBe('[ERROR] step failed\nError: rule cong');
  });
});
