import { describe, expect, it } from 'vitest';
import { assignNumbers, repeaterNumber, standardNumber } from './channelplan';
import type { RepeaterEntry } from './data/repeaters';

const e = (o: Partial<RepeaterEntry>): RepeaterEntry => ({ rx: 145.5, tx: 145.5, ...o });

describe('Feste Kanalplätze', () => {
  it('Standardkanäle: 80 + PMR-Kanal, V-Kanal, 50 + SU-Nummer', () => {
    expect(standardNumber(e({ band: 'pmr', name: 'Ch05' }))).toBe(85);
    expect(standardNumber(e({ band: '2m', name: 'V40 (S20)' }))).toBe(40);
    expect(standardNumber(e({ band: '70cm', name: 'U280 (SU20)' }))).toBe(70);
    expect(standardNumber(e({ band: '70cm', name: 'U001' }))).toBeUndefined();
  });

  it('Repeater: Block · 100, FM ab +0, DMR ab +60', () => {
    const r = e({ slot: { fm: 7, dmr: 1 } });
    expect(repeaterNumber(2, r, 'fm')).toBe(207);
    expect(repeaterNumber(2, r, 'dmr')).toBe(261);
    expect(repeaterNumber(undefined, r, 'fm')).toBeUndefined();
    expect(repeaterNumber(2, e({}), 'fm')).toBeUndefined();
  });

  it('Kanäle ohne festen Platz und Doppelte bekommen freie Plätze von 3999 abwärts', () => {
    const list = [{ number: 207 }, { number: 207 }, {}, { number: 3999 }];
    expect(assignNumbers(list)).toBe(2);
    expect(list.map((c) => c.number)).toEqual([207, 3998, 3997, 3999]);
  });
});
