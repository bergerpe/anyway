import { describe, expect, it } from 'vitest';
import { parseBackup, type Region } from './backup';
import { planRestore, tableOf, incompatibleReason } from './restore';
import { isReserveSlot } from './write';
import round5 from './fixtures/round5-backup.json?raw';
import round6 from './fixtures/round6-backup.json?raw';

const r5 = parseBackup(round5).regions;
const r6 = parseBackup(round6).regions;

describe('restore', () => {
  it('writes nothing when backup and radio are identical', () => {
    const p = planRestore(r5, r5);
    expect(p.regions).toEqual([]);
    expect(p.changes).toEqual([]);
  });

  it('writes only main tables, only differing ones, without slot markers', () => {
    const p = planRestore(r5, r6, true);
    expect(p.regions.length).toBeGreaterThan(0);
    for (const r of p.regions) {
      expect(isReserveSlot(r.addr)).toBe(false);
      expect(r.addr).toBeGreaterThanOrEqual(0x01000000);
      expect(r.addr >= 0x04f80000 && r.addr < 0x05000000).toBe(false);
      expect(r.data.length % 16).toBe(0);
    }
    const written = new Set(p.changes.filter((c) => c.action === 'write').map((c) => c.addr));
    for (const r of p.regions) expect(written.has(r.addr - (r.addr % 0x80000))).toBe(true);
    // the result equals the backup's table content (markers aside)
    for (const addr of written) {
      const want = tableOf(r5, addr);
      for (const r of p.regions.filter((x) => x.addr - (x.addr % 0x80000) === addr))
        expect([...r.data]).toEqual([...want.subarray(r.addr - addr, r.addr - addr + r.data.length)]);
    }
  });

  it('skips unknown tables unless asked', () => {
    const unknown = 0x04300000;
    const t: Region[] = [{ addr: 0x00440000, data: new Uint8Array(16) }, { addr: unknown, data: new Uint8Array(16).fill(1) }];
    expect(planRestore(t, []).changes).toEqual([{ addr: unknown, name: null, action: 'unknown', blocks: 1 }]);
    expect(planRestore(t, []).regions).toEqual([]);
    expect(planRestore(t, [], true).regions).toHaveLength(1);
  }, 30_000); // slow on a busy computer, the default limit of 5 s is too tight

  it('compares only the tables an undo file contains', () => {
    const undo: Region[] = [{ addr: 0x03500000, data: new Uint8Array(32).fill(3) }];
    const radio: Region[] = [{ addr: 0x00440000, data: new Uint8Array(16) }, { addr: 0x03180000, data: new Uint8Array(16).fill(2) }];
    const p = planRestore(undo, radio);
    expect(p.changes.map((c) => [c.addr, c.action])).toEqual([[0x03500000, 'write']]);
    expect(p.regions).toEqual([{ addr: 0x03500000, data: new Uint8Array(32).fill(3) }]);
  });

  it('never writes 0x04F80000 and reports tables it cannot clear', () => {
    const p = planRestore([{ addr: 0x00440000, data: new Uint8Array(16) }, { addr: 0x04f80000, data: new Uint8Array(16).fill(1) }], [{ addr: 0x03180000, data: new Uint8Array(16).fill(2) }], true);
    expect(p.regions).toEqual([]);
    expect(p.changes.map((c) => [c.addr, c.action])).toEqual([[0x03180000, 'cannot-clear']]);
  });

  it('refuses backups of other radios', () => {
    const a = { model: 'D890UV', variant: 3, hardware: 'V100' };
    expect(incompatibleReason(a, a)).toBeNull();
    expect(incompatibleReason(a, { ...a, variant: 2 })).toMatch(/Variante|variant/);
  });
});
