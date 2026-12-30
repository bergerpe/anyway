/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import type { Channel, RadioConfig } from '../model/config';
import { MemoryImage, parseBackup } from './backup';
import { ADDR, channelAddr, decodeChannel, decodeCodeplug } from './codeplug';
import { SLOT, applyConfig, aprsIntervalIndex, encodeChannel, fixFields, encodeScanList, planRegions, tablesFor, usedRegions } from './configwrite';
import { checkRegions } from './write';
import { decodeAprs } from './aprs';
import { decodeSettings } from './settings';
import round5 from './fixtures/round5-backup.json?raw';

const hex = (s: string) => new Uint8Array(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));

const fm: Channel = {
  id: 'a', name: 'OE2XZR 2m', mode: 'fm', rxMHz: 145.6875, txMHz: 145.0875, bandwidthKHz: 25, power: 'mid',
  txTone: { kind: 'ctcss', hz: 88.5 }, rxTone: null, scan: true,
};
const dmr: Channel = {
  id: 'b', name: 'OE2XZR DMR1', mode: 'dmr', rxMHz: 438.6, txMHz: 431.0, bandwidthKHz: 12.5, power: 'high',
  dmr: { colorCode: 1, timeslot: 1, talkgroup: 232 }, scan: true,
};
const pmr: Channel = { id: 'c', name: 'PMR 1', mode: 'fm', rxMHz: 446.00625, txMHz: null, bandwidthKHz: 12.5, power: 'low', scan: true };

const config = (channels: Channel[], zones = [{ id: 'z1', name: 'Repeater', channelIds: channels.map((c) => c.id) }]): RadioConfig => ({
  version: 1, createdAt: '2026-11-24T00:00:00Z', owner: { callsign: 'OE2XXX' }, region: 'AUT', channels, zones,
  talkgroups: [{ id: 9, name: 'Lokal', kind: 'group' }, { id: 232, name: 'Österreich', kind: 'group' }],
  notes: [],
});

const empty = (cfg: RadioConfig) => new Map(tablesFor(cfg).map((a) => [a, new Uint8Array(SLOT).fill(0xff)]));
const image = (tables: Map<number, Uint8Array>) => new MemoryImage([...tables].map(([addr, data]) => ({ addr, data })));

describe('Kanal kodieren', () => {
  it('trifft die Bytes, die die Original-Software für einen importierten FM-Repeater schreibt (Kanal 10)', () => {
    const r = encodeChannel(fm);
    // Channel 10 from round 9, but without CTCSS decode (the wizard only sets the transmit tone) and power Mid
    expect([...r.subarray(0, 0x12)]).toEqual([...hex('14 56 87 50 00 06 00 00 94 04 09 00 00 00 00 00 cf 09')]);
    expect([r[0x1b], r[0x1c], r[0x20], r[0x43]]).toEqual([0xff, 0xff, 1, 1]);
    const back = decodeChannel(r, 1)!;
    expect([back.rxMHz, back.txMHz, back.type, back.power, back.bandwidthKHz, back.toneEncode, back.toneDecode, back.name])
      .toEqual([145.6875, 145.0875, 'Analog', 'Mid', 25, '88.5', null, 'OE2XZR 2m']);
  });

  it('kodiert DMR mit Sprechgruppe, Color Code und Zeitschlitz', () => {
    const back = decodeChannel(encodeChannel({ ...dmr, dmr: { colorCode: 3, timeslot: 2, talkgroup: 232 } }, 5), 1)!;
    expect([back.type, back.rxMHz, back.txMHz, back.colorCode, back.txColorCode, back.timeslot, back.talkgroupIndex, back.dmrMode, back.bandwidthKHz])
      .toEqual(['Digital', 438.6, 431.0, 3, 3, 2, 5, 'Repeater', 12.5]);
    expect(decodeChannel(encodeChannel({ ...dmr, txMHz: 433.45, rxMHz: 433.45 }), 1)!.dmrMode).toBe('Simplex');
  });

  it('sperrt das Senden bei reinen Empfangskanälen', () => {
    const back = decodeChannel(encodeChannel(pmr), 1)!;
    expect([back.pttProhibit, back.txMHz, back.bandwidthKHz]).toEqual([true, 446.00625, 12.5]);
  });

  it('kodiert DCS als Oktalziffern', () => {
    const r = encodeChannel({ ...fm, txTone: { kind: 'dcs', code: 754, inverted: true } });
    expect(decodeChannel(r, 1)!.toneEncode).toBe('D754I');
    expect(() => encodeChannel({ ...fm, txTone: { kind: 'ctcss', hz: 99.9 } })).toThrow(/CTCSS/);
  });
});

describe('Konfiguration einsetzen', () => {
  it('liest nur die nötigen Tabellen', () => {
    expect(tablesFor(config([fm])).map((a) => a.toString(16))).toEqual(['1000000', '1f80000', '2000000', '2100000', '3480000', '3500000', '3600000', '3900000', '3a00000', '3f00000']);
    const many = Array.from({ length: 200 }, (_, i) => ({ ...fm, id: `c${i}` }));
    expect(tablesFor(config(many))).toContain(0x01080000); // channel 129 is in the second bank
  });

  it('schreibt Kanäle, Zonen und Sprechgruppen so, dass der Leser sie wiederfindet', () => {
    const cfg = config([fm, dmr, pmr]);
    const plan = applyConfig(empty(cfg), cfg);
    const cp = decodeCodeplug(image(plan.tables));
    expect(cp.channels.map((c) => [c.number, c.name])).toEqual([[1, 'OE2XZR 2m'], [2, 'OE2XZR DMR1'], [3, 'PMR 1']]);
    expect(cp.talkgroups.map((t) => [t.id, t.name])).toEqual([[9, 'Lokal'], [232, 'Österreich']]);
    expect(cp.channels[1].talkgroupIndex).toBe(1);
    expect(cp.zones.map((z) => [z.name, z.members, z.channelA, z.channelB])).toEqual([['Repeater', [1, 2, 3], 1, 2]]);
  });

  it('behält vorhandene Sprechgruppen und hängt fehlende an', () => {
    const cfg = config([dmr]);
    const old = empty(cfg);
    const tg = old.get(0x03a00000)!;
    tg.set(hex('01 00 00 00 02 32 41 00 75 00 74 00'), 0); // 232 "Aut" already present
    tg.fill(0, 12, 208); // like the original software: last block padded with 00 (8 bytes into the next position)
    const cp = decodeCodeplug(image(applyConfig(old, cfg).tables));
    expect(cp.talkgroups.map((t) => [t.index, t.id])).toEqual([[0, 232], [1, 9]]);
    expect(cp.channels[0].talkgroupIndex).toBe(0);
  });

  it('ersetzt die Sprechgruppen in der gewählten Reihenfolge und legt die RX-Gruppenliste an', () => {
    const cfg: RadioConfig = { ...config([fm, dmr]), talkgroupsReplace: true,
      talkgroups: [{ id: 232, name: 'Österreich', kind: 'group' }, { id: 2322, name: 'Salzburg', kind: 'group' }, { id: 9990, name: 'Echo-Test', kind: 'private' }],
      rxGroup: { name: 'Anyway', talkgroups: [232, 2322] } };
    const old = empty(cfg);
    const tg = old.get(0x03a00000)!;
    tg.set(hex('01 00 00 00 00 09'), 0); tg.set(hex('01 00 00 00 00 91'), 200); tg.set(hex('01 00 00 00 02 62'), 400); tg.set(hex('01 00 00 00 00 08'), 600);
    old.get(0x03900000)!.set(hex('00 00 00 00 01 00 00 00 02 00 00 00 03 00 00 00 ff ff ff ff'), 0);
    const plan = applyConfig(old, cfg);
    const cp = decodeCodeplug(image(plan.tables));
    expect(cp.talkgroups.map((t) => [t.index, t.id, t.name])).toEqual([[0, 232, 'Österreich'], [1, 2322, 'Salzburg'], [2, 9990, 'Echo-Test']]);
    // order list as in the original software: 0 … n−1, then ff
    expect([...plan.tables.get(0x03900000)!.subarray(0, 16)]).toEqual([...hex('00 00 00 00 01 00 00 00 02 00 00 00 ff ff ff ff')]);
    // lookup index sorted by key (as in round 12: 2322 → 00004645): 232 group, 2322 group, 9990 private
    expect([...plan.tables.get(0x03f00000)!.subarray(0, 32)]).toEqual([...hex(
      '65 04 00 00 00 00 00 00 45 46 00 00 01 00 00 00 20 33 01 00 02 00 00 00 ff ff ff ff ff ff ff ff')]);
    expect(cp.rxGroupLists).toEqual([{ index: 0, name: 'Anyway', talkgroups: [0, 1] }]);
    expect(cp.channels.map((c) => [c.name, c.rxGroupList, c.talkgroupIndex])).toEqual([['OE2XZR 2m', null, 0], ['OE2XZR DMR1', 0, 0]]);
  });

  it('löscht überzählige alte Kanäle und Zonen aus der Belegung, VFO bleibt', () => {
    const cfg = config([fm]);
    const old = empty(cfg);
    const bm = old.get(0x03480000)!;
    bm.set([0xff, 0x7f], 0x2a00); // 15 channels
    bm[0x2a00 + 500] = 0x03; // 4001/4002 (VFO) come after channel 4000
    bm[0x2c00] = 0x07; // 3 zones
    bm[0x2c40] = 0x03; // 2 radio IDs – must stay (round 11: deleted → "Program Error")
    bm[0x2c60] = 0x03; // 2 scan lists
    const plan = applyConfig(old, cfg);
    const t = plan.tables.get(0x03480000)!;
    // scan lists: the two old ones replaced by one for the single zone
    expect([t[0x2a00], t[0x2a01], t[0x2a00 + 500], t[0x2c00], t[0x2c40], t[0x2c60]]).toEqual([0x01, 0x00, 0x03, 0x01, 0x03, 0x01]);
  });

  it('ändert die alten Tabellen nicht (Rückgängig-Datei)', () => {
    const cfg = config([fm]);
    const old = empty(cfg);
    applyConfig(old, cfg);
    expect([...old.values()].every((d) => d.every((b) => b === 0xff))).toBe(true);
  });

  it('schreibt die Platz-Markierungen des Funkgeräts nicht mit', () => {
    const d = new Uint8Array(SLOT).fill(0xff);
    d.set([0x22, 0x33, 0x44, 0x55], 0x3fbf4);
    d.set([0x55, 0x55, 0xaa, 0xaa], 0x3fffc);
    d.fill(0, 0, 16);
    expect(usedRegions(0x01000000, d).map((r) => r.addr)).toEqual([0x01000000]);
    d[0x3fbf0] = 0;
    expect(() => usedRegions(0x01000000, d)).toThrow(/Markierung/);
  });

  it('schreibt nur belegte Blöcke, jeden Bereich an einer erlaubten Adresse', () => {
    const d = new Uint8Array(SLOT).fill(0xff);
    d.fill(0, 0x10, 0x30);
    d.fill(1, 0x100, 0x110);
    expect(usedRegions(0x02000000, d).map((r) => [r.addr.toString(16), r.data.length])).toEqual([['2000010', 0x20], ['2000100', 0x10]]);
    const cfg = config([fm, dmr]);
    const regions = planRegions(applyConfig(empty(cfg), cfg).tables);
    expect(() => checkRegions(regions)).not.toThrow();
    expect(regions[0].addr).toBe(channelAddr(1));
  });
});

// Cross-check with the real state of the radio (available locally only)
const backupPath = '../d890/runde-9/nachher.json';
describe.skipIf(!existsSync(backupPath))('mit dem Stand aus dem Funkgerät', () => {
  it('lässt alles außer Kanälen, Zonen und Scanlisten-Belegung unverändert', () => {
    const mem = new MemoryImage(parseBackup(readFileSync(backupPath, 'utf8')).regions);
    const cfg = config([fm, dmr]);
    const old = new Map(tablesFor(cfg).map((a) => {
      const d = new Uint8Array(SLOT).fill(0xff);
      for (let o = 0; o < SLOT; o += 0x1000) { const r = mem.read(a + o, 0x1000); if (r) d.set(r, o); }
      return [a, d];
    }));
    const before = decodeCodeplug(mem);
    const after = decodeCodeplug(image(applyConfig(old, cfg).tables));
    expect(after.channels.map((c) => c.name)).toEqual(['OE2XZR 2m', 'OE2XZR DMR1']);
    expect(after.talkgroups.slice(0, before.talkgroups.length)).toEqual(before.talkgroups);
    expect(after.talkgroups.map((t) => t.id)).toContain(9);
    expect(after.zones.map((z) => z.name)).toEqual(['Repeater']);
    // Settings table: only the zone positions of sides A/B, the selected zones and GPS roaming may change
    const s0 = old.get(0x03500000)!, s1 = applyConfig(old, cfg).tables.get(0x03500000)!;
    const changed = [...s0.keys()].filter((i) => s0[i] !== s1[i]);
    expect(changed.every((i) => (i >= 0x400 && i < 0x400 + 500) || (i >= 0x600 && i < 0x600 + 500)
      || i === 0x1f || i === 0x20 || i === 0x114 || (i >= 0x2000 && i < 0x2200))).toBe(true);
    void ADDR;
  });
});

describe('Feste Kanalplätze', () => {
  it('schreibt Kanäle auf ihre Nummer, Bitmap und Zone verweisen darauf', () => {
    const cfg = config([{ ...fm, number: 207 }, { ...dmr, number: 261 }, { ...pmr, number: 81 }]);
    expect(tablesFor(cfg)).toContain(channelAddr(207) - (channelAddr(207) % 0x40000));
    const cp = decodeCodeplug(image(applyConfig(empty(cfg), cfg).tables));
    expect(cp.channels.map((c) => [c.number, c.name])).toEqual([[81, 'PMR 1'], [207, 'OE2XZR 2m'], [261, 'OE2XZR DMR1']]);
    expect(cp.zones[0].members).toEqual([207, 261, 81]);
  });

  it('weist doppelte oder unmögliche Nummern zurück', () => {
    expect(() => applyConfig(empty(config([fm])), config([{ ...fm, number: 5 }, { ...dmr, number: 5 }]))).toThrow(/doppelt/);
    expect(() => tablesFor(config([{ ...fm, number: 4001 }]))).toThrow(/gibt es nicht/);
  });

  it('ohne Nummern (ältere Konfiguration) der Reihe nach ab 1', () => {
    const cfg = config([fm, dmr]);
    const cp = decodeCodeplug(image(applyConfig(empty(cfg), cfg).tables));
    expect(cp.channels.map((c) => c.number)).toEqual([1, 2]);
  });
});

describe('eigene DMR-ID', () => {
  it('setzt Eintrag 0 und seine Kopie, behält weitere IDs', () => {
    const cfg = { ...config([dmr]), owner: { callsign: 'OE2PDR', dmrId: 2320086 } };
    const old = empty(cfg);
    expect(tablesFor(cfg)).toContain(0x03680000);
    const ids = old.get(0x03680000)!;
    ids.set(hex('12 34 56 78 4d 00 79 00'), 0); // "My" (factory setting)
    ids.fill(0, 8, 0x40);
    ids.set(hex('02 32 99 99 5a 00 57 00'), 0x40); // second ID
    ids.fill(0, 0x48, 0x80);
    old.get(0x03480000)!.fill(0, 0x2c40, 0x2c80);
    old.get(0x03480000)![0x2c40] = 0x03;
    const plan = applyConfig(old, cfg);
    const t = plan.tables.get(0x03680000)!;
    expect([...t.subarray(0, 0x12)]).toEqual([...hex('02 32 00 86 4f 00 45 00 32 00 50 00 44 00 52 00 00 00')]);
    expect([...t.subarray(0x4000, 0x4040)]).toEqual([...t.subarray(0, 0x40)]);
    const cp = decodeCodeplug(image(plan.tables));
    expect(cp.radioIds.map((r) => [r.id, r.name])).toEqual([[2320086, 'OE2PDR'], [2329999, 'ZW']]);
  });

  it('legt je Zone eine Scanliste an, wie die Original-Software sie speichert', () => {
    const simplex: Channel = { ...fm, id: 's', name: 'S20', txMHz: 145.5, rxMHz: 145.5, scan: false };
    const cfg = config([fm, dmr, simplex, pmr], [
      { id: 'z1', name: 'Repeater', channelIds: ['a', 'b'] },
      { id: 'z2', name: 'Simplex', channelIds: ['s'] },
      { id: 'z3', name: 'PMR', channelIds: ['c', 'a'] },
    ]);
    const cp = decodeCodeplug(image(applyConfig(empty(cfg), cfg).tables));
    expect(cp.scanLists.map((s) => [s.index, s.name, s.members, s.lookBackA, s.lookBackB, s.dropoutDelay, s.dwellTime, s.priorityChannel1]))
      .toEqual([[0, 'Repeater', [1, 2], 2, 3, 3.1, 3.1, null], [1, 'PMR', [4, 1], 2, 3, 3.1, 3.1, null]]);
    expect(cp.channels.map((c) => [c.name, c.scanList])).toEqual([['OE2XZR 2m', 0], ['OE2XZR DMR1', 0], ['S20', null], ['PMR 1', 1]]);
    // Bytes as in scan list 1 of the original software (round 9), except for times, name and members
    const r = encodeScanList('SCAN ZWEI', [10, 11]);
    expect([...r.subarray(0, 6)]).toEqual([0, 0, 0xff, 0xff, 0xff, 0xff]);
    expect([...r.subarray(0x0e, 0x34)]).toEqual([...hex('53 00 43 00 41 00 4e 00 20 00 5a 00 57 00 45 00 49 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 09 00 0a 00')]);
    expect([r[0x34], r[0x35], r[0x36], r[0xf7], r[0xf8], r[0x1ff]]).toEqual([0xff, 0xff, 0xff, 0xff, 0, 0]);
  });

  it('behält am Gerät gewählte Zonenkanäle, solange es sie gibt', () => {
    const cfg = config([fm, dmr, pmr]);
    const old = empty(cfg);
    old.get(0x03500000)!.set([2, 0], 0x400); // zone 1, A channel: position 2
    old.get(0x03500000)!.set([9, 0], 0x600); // B channel: position 9 no longer exists
    const z = decodeCodeplug(image(applyConfig(old, cfg).tables)).zones[0];
    expect([z.channelA, z.channelB]).toEqual([3, 2]);
  });

  it('schreibt nur Tabellen, die sich ändern', () => {
    const cfg = config([fm]);
    const once = applyConfig(empty(cfg), cfg).tables;
    expect(planRegions(applyConfig(once, cfg).tables, once)).toEqual([]);
  });

  it('lässt die Liste ohne DMR-ID unverändert', () => {
    expect(tablesFor(config([fm]))).not.toContain(0x03680000);
  });
});

describe('APRS', () => {
  // Initial state: settings and APRS from round 5 (OE2PDR-9, symbol />, 120 s, beacon FIX 1, text "ANYWAY TEST")
  const r5 = new MemoryImage(parseBackup(round5).regions);
  const withRound5 = (cfg: RadioConfig) => {
    const old = empty(cfg);
    const s = old.get(0x03500000)!;
    s.set(r5.read(0x03500000, 0x160)!, 0);
    s.set(r5.read(0x03501000, 0x280)!, 0x1000);
    return old;
  };
  const aprsCfg = (): RadioConfig => ({
    ...config([fm, dmr, pmr]),
    channels: [fm, dmr, pmr, aprsCh],
    aprs: { enabled: true, callsign: 'oe2xxx', ssid: 7, frequencyMHz: 144.8, beaconIntervalS: 600, symbol: '/[', path: 'WIDE1-1', beacon: 'gps', fixes: [] },
  });
  const aprsCh: Channel = { id: 'x', name: 'APRS', mode: 'fm', rxMHz: 144.8, txMHz: 144.8, bandwidthKHz: 25, power: 'high', scan: false, aprs: true };

  it('Intervall: 45 + 15·n Sekunden (Runde 5: 120 s → 5)', () => {
    expect(aprsIntervalIndex(120)).toBe(5);
    expect(aprsIntervalIndex(600)).toBe(37);
  });

  it('setzt Rufzeichen, SSID, Symbol, Pfad, Frequenz, Intervall und Bake aus GPS; der Rest bleibt', () => {
    const cfg = aprsCfg();
    const img = image(applyConfig(withRound5(cfg), cfg).tables);
    const before = decodeAprs(r5)!, a = decodeAprs(img)!;
    expect(a).toEqual({
      ...before, txPowerIndex: 2, callsign: 'OE2XXX', ssid: 7, symbolTable: '/', symbol: '[', path: 'WIDE1-1', autoTxIntervalIndex: 37,
      frequencies: [144.8, ...before.frequencies.slice(1)],
    });
    expect(decodeSettings(img)!.raw.SateLocalKind).toBe(0);
    expect(img.read(0x0350100d, 1)![0]).toBe(0); // Upload Beacon: GPS
    expect(img.read(0x0350100c, 1)![0]).toBe(1); // APRS TX Tone on, otherwise no beacon (round 35)
    expect(a.txPowerIndex).toBe(2); // Hi
    const ch = (n: number) => img.read(channelAddr(n), 0x80)!;
    // only the APRS channel transmits (Report Type) and receives (APRS RX) APRS
    expect([1, 2, 3, 4].map((n) => [ch(n)[0x35], ch(n)[0x21] & 0x20])).toEqual([[0, 0], [0, 0], [0, 0], [1, 0x20]]);
  });

  it('APRS-Kanal wie Kanal 14 „APRS“ der Original-Software (Runde 1), bis auf Report Type', () => {
    const r = encodeChannel(aprsCh);
    expect([r[0x08], r[0x09], r[0x21], r[0x35], r[0x3b]]).toEqual([0x18, 0, 0x20, 1, 0x08]);
  });

  it('Bake von anderen Kanälen: nur Upload Type (Runde 33), kein APRS RX', () => {
    const r = encodeChannel({ ...aprsCh, aprs: undefined, aprsBeacon: true, rxMHz: 145.6, txMHz: 145, name: 'OE2XXX' });
    expect([r[0x21] & 0x20, r[0x35], r[0x3b] & 0x08]).toEqual([0, 1, 0]);
  });

  it('legt Seite B auf den APRS-Kanal und macht A zur Hauptseite', () => {
    const cfg = { ...aprsCfg(), zones: [
      { id: 'z1', name: 'Repeater', channelIds: ['a', 'b'] },
      { id: 'z2', name: 'PMR', channelIds: ['c'] },
      { id: 'z3', name: 'APRS', channelIds: ['x'] },
    ] };
    const old = withRound5(cfg);
    const s0 = old.get(0x03500000)!;
    s0[0x1f] = 2; s0[0x20] = 1; s0[0x2c] = 1; s0[0x604] = 5; s0[0x1000] = 0; // A was on what later becomes the APRS zone
    const s = applyConfig(old, cfg).tables.get(0x03500000)!;
    expect([s[0x1f], s[0x20], s[0x2c], s[0x604], s[0x605], s[0x1000]]).toEqual([0, 2, 0, 0, 0, 1]);
    expect(s.subarray(0x10, 0x15)).toEqual(s0.subarray(0x10, 0x15)); // the keys are set by the page "Settings"
    const z = decodeCodeplug(image(applyConfig(old, cfg).tables)).zones[2];
    expect(z.channelB).toBe(4);
  });

  it('setzt VFO A/B auf Hi und lässt sonst alles', () => {
    const cfg = config([fm]);
    const old = empty(cfg);
    const bank = old.get(0x01f80000)!;
    bank.set(encodeChannel({ ...dmr, power: 'low' }), 0x1000); // 4001
    bank.set(encodeChannel({ ...fm, power: 'turbo' }), 0x1080); // 4002
    const t = applyConfig(old, cfg).tables.get(0x01f80000)!;
    expect([t[0x1008], t[0x1088]]).toEqual([0x01 | 0x08 | 0x80, 0x10 | 0x08 | 0x80]); // negative offset stays
    expect(t.subarray(0x1009, 0x1080)).toEqual(bank.subarray(0x1009, 0x1080));
  });

  it('PMR446 immer Low und 12,5 kHz, Senden optional', () => {
    const tx = encodeChannel({ ...pmr, txMHz: 446.00625, power: 'high', bandwidthKHz: 25 });
    expect([tx[0x08], tx[0x09] & 0x20]).toEqual([0x00, 0]); // Low, 12.5 kHz
    expect(encodeChannel(pmr)[0x09] & 0x20).toBe(0x20);
  });

  it('Positionsunschärfe schneidet Stellen ab', () => {
    expect(fixFields(47.802)).toEqual([47, 48, 12, 0]);
    expect(fixFields(47.802, 1)).toEqual([47, 48, 10, 0]);
    expect(fixFields(47.802, 2)).toEqual([47, 48, 0, 0]);
    expect(fixFields(47.802, 3)).toEqual([47, 40, 0, 0]);
    expect(fixFields(-13.039)).toEqual([13, 2, 34, 1]);
    expect(fixFields(12.99999)).toEqual([13, 0, 0, 0]);
  });

  it('schreibt feste Positionen nach FIX 1–8 und wählt die Bake', () => {
    const cfg = aprsCfg();
    cfg.aprs!.fixes = [
      { name: 'Haus', lat: 47.802, lon: 13.039, ambiguity: 2 },
      { name: 'Gipfel', lat: 47.8047, lon: 13.1131, ambiguity: 0 },
    ];
    cfg.aprs!.beacon = 1;
    const img = image(applyConfig(withRound5(cfg), cfg).tables);
    const a = decodeAprs(img)!;
    expect(a.fixedPosition.lat).toBeCloseTo(47 + 48 / 60, 6);
    expect(a.fixedPosition.lon).toBeCloseTo(13 + 2 / 60, 6);
    expect(a.fixedPositions[0].lat).toBeCloseTo(47 + 48.28 / 60, 6);
    expect(a.fixedPositions[0].lon).toBeCloseTo(13 + 6.79 / 60, 6);
    expect(a.fixedPositions[1]).toEqual(decodeAprs(r5)!.fixedPositions[1]); // FIX 3 stays
    expect(decodeSettings(img)!.raw.SateLocalKind).toBe(2);
    expect(img.read(0x0350100d, 1)![0]).toBe(1); // Upload Beacon: fixed position
  });

  it('Bakentext wie die Original-Software (Runde 5: „ANYWAY TEST“, 0x60 Bytes mit 00 aufgefüllt)', () => {
    const cfg = aprsCfg();
    cfg.aprs!.text = 'ANYWAY TEST';
    const old = withRound5(cfg);
    const t = applyConfig(old, cfg).tables.get(0x03500000)!;
    expect(t.subarray(0x1200, 0x1260)).toEqual(r5.read(0x03501200, 0x60)!);
    expect(decodeAprs(image(applyConfig(old, cfg).tables))!.text).toBe('ANYWAY TEST');
    cfg.aprs!.text = 'QRV';
    const u = applyConfig(old, cfg).tables.get(0x03500000)!;
    expect([...u.subarray(0x1200, 0x1208)]).toEqual([0x51, 0, 0x52, 0, 0x56, 0, 0, 0]);
    expect(u.subarray(0x1208, 0x1260).every((b) => b === 0)).toBe(true);
    expect(u.subarray(0x1260, 0x1280)).toEqual(old.get(0x03500000)!.subarray(0x1260, 0x1280));
    cfg.aprs!.text = 'Grüße';
    expect(() => applyConfig(old, cfg)).toThrow(/Umlaute/);
  });

  it('lässt keine weiten Pfade zu', () => {
    const cfg = aprsCfg();
    (cfg.aprs as { path: string }).path = 'WIDE3-3';
    expect(() => applyConfig(withRound5(cfg), cfg)).toThrow(/nicht erlaubt/);
  });

  it('kurzes Rufzeichen wird mit Nullbytes aufgefüllt', () => {
    const cfg = aprsCfg();
    cfg.aprs!.callsign = 'OE2AB';
    const t = applyConfig(withRound5(cfg), cfg).tables.get(0x03500000)!;
    expect([...t.subarray(0x101d, 0x1024)]).toEqual([...'OE2AB'].map((c) => c.charCodeAt(0)).concat([0, 7]));
  });

  it('ohne APRS bleibt alles wie es war', () => {
    const cfg = config([fm, dmr, pmr]);
    const old = withRound5(cfg);
    const s = applyConfig(old, cfg).tables.get(0x03500000)!;
    expect(s.subarray(0x1000, 0x1280)).toEqual(old.get(0x03500000)!.subarray(0x1000, 0x1280));
    expect(s[0x14e]).toBe(old.get(0x03500000)![0x14e]);
  });
});

describe('DMR-Roaming (Runde 22/23)', () => {
  const rep = (id: string, name: string, rx: number, tx: number, cc: number): Channel => ({
    id, name, mode: 'dmr', rxMHz: rx, txMHz: tx, bandwidthKHz: 12.5, power: 'high', dmr: { colorCode: cc, timeslot: 1, talkgroup: 232 }, scan: true,
  });
  const cfg = (): RadioConfig => ({
    ...config([rep('r1', 'Roaming CH 1', 410.2125, 418.2125, 16 as never), rep('r2', 'OE2XZR', 438.6, 431.0, 1), rep('r3', 'OE2XZR TS2', 438.6, 431.0, 1),
      { ...rep('s', 'DMR S1', 433.45, 433.45, 1) }]),
    roaming: { enabled: true },
  });

  it('Roaming-Kanal byte-gleich mit der Original-Software, doppelte Repeater nur einmal, Zone aktiv', () => {
    const c = cfg();
    const old = empty(c);
    const { tables } = applyConfig(old, c);
    const t = tables.get(0x02080000)!;
    expect([...t.subarray(0, 0x20)]).toEqual([...hex('41 02 12 50 41 82 12 50 10 02 52 00 6f 00 61 00 6d 00 69 00 6e 00 67 00 20 00 43 00 48 00 20 00')]);
    expect([...t.subarray(0x20, 0x40)]).toEqual([0x31, 0, ...Array(30).fill(0)]);
    expect([t[0x48], t[0x49]]).toEqual([1, 2]); // OE2XZR: CC 1, time slot from the channel
    expect(t[0x80]).toBe(0xff); // the second channel on the same frequency is not added again
    expect([t[0x4000], t[0x4080]]).toEqual([0x03, 0x01]);
    expect([...t.subarray(0x5000, 0x5003)]).toEqual([0, 1, 0xff]);
    expect(String.fromCharCode(...t.subarray(0x5040, 0x5058).filter((_, i) => i % 2 === 0))).toBe('DMR Repeater');
    expect(t[0x5080]).toBe(0xff);
    const st = tables.get(0x03500000)!;
    expect([st[0xdb], st[0xdc], st[0xe6]]).toEqual([0, 0, 0]); // automatic roaming off by default
    const a = cfg();
    a.roaming = { enabled: true, auto: true };
    const st2 = applyConfig(empty(a), a).tables.get(0x03500000)!;
    expect([st2[0xdc], st2[0xdf], st2[0xe6]]).toEqual([1, 1, 1]);
  });

  it('DMR-Simplex ist vom Roaming ausgenommen', () => {
    const r = encodeChannel(cfg().channels[3]);
    expect(r[0x34]).toBe(0x06);
  });
});

describe('GPS-Roaming', () => {
  it('Eintrag wie Runde 6 (an, Zone, 47°48.12′ N 13°2.34′ E, 5000 m), Rest 00', () => {
    const c: RadioConfig = { ...config([fm, dmr]), gpsRoaming: { entries: [{ zoneId: 'z1', lat: 47.802, lon: 13.039, radiusKm: 5 }] } };
    const t = applyConfig(empty(c), c).tables.get(0x03500000)!;
    expect([...t.subarray(0x2000, 0x2010)]).toEqual([...hex('01 00 2f 30 0c 00 0d 02 22 00 00 00 88 13 00 00')]);
    expect(t.subarray(0x2010, 0x2200).every((b) => b === 0)).toBe(true);
    expect(t[0x114]).toBe(0); // main switch off by default
    const on: RadioConfig = { ...c, gpsRoaming: { ...c.gpsRoaming!, on: true } };
    expect(applyConfig(empty(on), on).tables.get(0x03500000)![0x114]).toBe(1);
  });
  it('clears an old list and invalid work zones when the configuration has no GPS roaming', () => {
    const on: RadioConfig = { ...config([fm, dmr]), gpsRoaming: { on: true, entries: [{ zoneId: 'z1', lat: 47.802, lon: 13.039, radiusKm: 5 }] } };
    const old = applyConfig(empty(on), on).tables;
    old.get(0x03500000)![0x1f] = 15;
    old.get(0x03500000)![0x20] = 16;
    const c = config([fm, dmr]);
    expect(tablesFor(c)).toContain(0x03500000);
    const t = applyConfig(old, c).tables.get(0x03500000)!;
    expect(t[0x114]).toBe(0);
    expect(t.subarray(0x2000, 0x2200).every((b) => b === 0)).toBe(true);
    expect([t[0x1f], t[0x20]]).toEqual([0, 0]);
  });
});
