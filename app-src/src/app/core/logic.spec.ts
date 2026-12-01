import options from '../../../public/cvc5/options.json';
import { isLogic } from './logic';

describe('isLogic', () => {
  it('reads the logics cvc5 reads', () => {
    for (const logic of [
      'ALL',
      'QF_ALL',
      'HO_ALL',
      'HORN',
      'QF_LIA',
      'QF_AUFBV',
      'QF_SLIA',
      'AX',
    ]) {
      expect(isLogic(logic), logic).toBe(true);
    }
    // Transcendentals, finite fields, sets, separation logic
    for (const logic of ['QF_NRAT', 'QF_FF', 'QF_UFLIAFS', 'QF_SEP_LIA', 'HO_QF_UFLIA']) {
      expect(isLogic(logic), logic).toBe(true);
    }
  });

  it('refuses the logics that stop cvc5', () => {
    for (const logic of [
      'QF_FOO',
      'qf_lia',
      'Binary',
      'QF_LIALRA', // two arithmetics
      'QF_BVBV', // a theory twice
      'QF_SEP_UFLIA', // SEP_ comes with UF
      'QF_AXBV', // AX alone
    ]) {
      expect(isLogic(logic), logic).toBe(false);
    }
  });

  it('reads every logic the app suggests', () => {
    const suggestions = options['force-logic'].suggestions;
    expect(suggestions).toContain('QF_BV');
    expect(suggestions.filter((logic) => !isLogic(logic))).toEqual([]);
  });
});
