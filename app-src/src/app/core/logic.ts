/**
 * Whether cvc5 reads a logic: the same steps as LogicInfo::setLogicString in
 * src/theory/logic_info.cpp of cvc5, which stops cvc5 on any other logic.
 *
 *   isLogic('QF_LIA')       // true
 *   isLogic('QF_AUFBV')     // true: arrays, functions, bit-vectors
 *   isLogic('HO_ALL')       // true
 *   isLogic('QF_LIALRA')    // false: two arithmetics
 *   isLogic('QF_BVBV')      // false: a theory twice
 *   isLogic('QF_SEP_UFLIA') // false: SEP_ comes with UF already
 *   isLogic('QF_FOO')       // false
 */
export function isLogic(logic: string): boolean {
  let rest = logic.startsWith('HO_') ? logic.slice(3) : logic;
  if (['', 'QF_SAT', 'SAT', 'QF_ALL', 'ALL', 'HORN'].includes(rest)) {
    return true;
  }
  if (rest.startsWith('QF_')) {
    rest = rest.slice(3);
  }
  const seen = new Set<string>();
  if (rest.startsWith('SEP_')) {
    // Separation logic comes with functions and sets
    seen.add('UF').add('FS');
    rest = rest.slice(4);
  }
  if (rest.startsWith('AX')) {
    // Arrays of integers to integers, and nothing after
    return rest === 'AX';
  }
  let arithmetic = false;
  while (rest) {
    // In the order cvc5 tries them: IDL before IRDL, LIA before LIRA
    const theory = THEORIES.find((t) => rest.startsWith(t));
    const arith = theory ? undefined : ARITHMETICS.find((a) => rest.startsWith(a));
    if (theory) {
      if (seen.has(theory)) {
        return false;
      }
      seen.add(theory);
      rest = rest.slice(theory.length);
    } else if (arith) {
      if (arithmetic) {
        return false;
      }
      arithmetic = true;
      rest = rest.slice(arith.length);
      if ((arith === 'NRA' || arith === 'NIRA') && rest.startsWith('T')) {
        // transcendentals
        rest = rest.slice(1);
      }
    } else if (rest.startsWith('FS')) {
      if (seen.has('FS')) {
        return false;
      }
      seen.add('FS');
      rest = rest.slice(2);
    } else {
      return false;
    }
  }
  return true;
}

/** Arrays, functions, cardinality, bit-vectors, finite fields, floating points, datatypes, strings. */
const THEORIES = ['A', 'UF', 'C', 'BV', 'FF', 'FP', 'DT', 'S'];
const ARITHMETICS = ['IDL', 'RDL', 'IRDL', 'LIA', 'LRA', 'LIRA', 'NIA', 'NRA', 'NIRA'];
