import { describe, expect, it } from 'vitest';
import { distanceKm, latLonToLocator, locatorToLatLon } from './geo';
import { buildConfig, defaultAnswers, pickSimplex, selectRepeaters, uniqueName, type WizardAnswers } from './planner';
import { guessRegion } from './model/regions';
import type { RepeaterEntry } from './data/repeaters';

describe('Geo', () => {
  it('Locator hin und zurück', () => {
    const p = locatorToLatLon('JN67NT')!;
    expect(latLonToLocator(p)).toBe('JN67nt');
    expect(locatorToLatLon('XX99')).toBeNull();
  });
  it('Entfernung Salzburg–Wien ≈ 250 km', () => {
    const d = distanceKm({ lat: 47.8, lon: 13.04 }, { lat: 48.21, lon: 16.37 });
    expect(d).toBeGreaterThan(240);
    expect(d).toBeLessThan(260);
  });
});

describe('Region', () => {
  it('erkennt das Land am Rufzeichen', () => {
    expect(guessRegion('OE2PDR')?.id).toBe('AUT');
    expect(guessRegion('DL1ABC')?.id).toBe('DEU');
    expect(guessRegion('HB9XYZ')?.id).toBe('CHE');
    expect(guessRegion('K1ABC')).toBeUndefined();
  });
});

const rpt = (o: Partial<RepeaterEntry>): RepeaterEntry => ({ rx: 145.6, tx: 145.0, fm: true, lat: 47.8, lon: 13.0, ...o });

const data: RepeaterEntry[] = [
  rpt({ call: 'OE2XNEAR', name: 'Gaisberg', ctcssTx: 88.5 }),
  rpt({ call: 'OE2XDMR', name: 'Untersberg', rx: 438.3, tx: 430.7, fm: false, dmr: true, cc: 1, lat: 47.72 }),
  rpt({ call: 'OE2XMIX', name: 'Sonnblick', rx: 439.0, tx: 431.4, dmr: true, lat: 47.05, lon: 12.95 }), // ~85 km, kein CC
  rpt({ call: 'OE7XFAR', name: 'Weit weg', lat: 47.0, lon: 11.0 }),
  rpt({ call: 'OE7X6M', name: '6 m', rx: 51.91, tx: 51.31 }),
];

const common: RepeaterEntry[] = [
  { name: 'V40 (S20)', band: '2m', rx: 145.5, tx: 145.5, fm: true },
  { name: 'V41', band: '2m', rx: 145.5125, tx: 145.5125, fm: true },
  { name: 'U280 (SU20)', band: '70cm', rx: 433.5, tx: 433.5, fm: true },
  { name: 'Ch01', band: 'pmr', rx: 446.00625, tx: 446.00625, fm: true },
];

const answers = (o: Partial<WizardAnswers> = {}): WizardAnswers => ({
  ...defaultAnswers(), callsign: 'oe2pdr', locator: 'JN67NT', radiusKm: 100, ...o,
});

describe('Planer', () => {
  it('wählt passende Repeater nach Entfernung', () => {
    const sel = selectRepeaters(answers(), data).map((c) => c.entry.call);
    expect(sel).toEqual(['OE2XNEAR', 'OE2XDMR', 'OE2XMIX']); // kein 6 m, nichts außerhalb von 100 km
    expect(selectRepeaters(answers({ radiusKm: 20 }), data).map((c) => c.entry.call)).toEqual(['OE2XNEAR', 'OE2XDMR']);
    expect(selectRepeaters(answers({ modes: { fm: false, dmr: true, nxdn: false } }), data).map((c) => c.entry.call))
      .toEqual(['OE2XDMR', 'OE2XMIX']);
  });

  it('baut Kanäle und Zonen', () => {
    const a = answers({ features: { aprs: true, gps: false, bluetooth: false, simplex: true, pmr: true } });
    const cfg = buildConfig(a, selectRepeaters(a, data), common, new Date('2026-11-20T12:00:00Z'));

    expect(cfg.owner.callsign).toBe('OE2PDR');
    expect(cfg.zones.map((z) => z.name)).toEqual(['FM Repeater', 'DMR Repeater', 'Simplex', 'PMR446 (RX)', 'APRS']);
    expect(cfg.roaming).toEqual({ enabled: true, auto: false });

    const byName = Object.fromEntries(cfg.channels.map((c) => [c.name, c]));
    expect(byName['OE2XNEAR Gaisber']).toMatchObject({ mode: 'fm', txTone: { kind: 'ctcss', hz: 88.5 } });
    expect(byName['OE2XMIX Sonnbl D']).toMatchObject({ mode: 'dmr', dmr: { colorCode: 1, timeslot: 1, talkgroup: 232 } });
    expect(byName['PMR 1']).toMatchObject({ txMHz: null, power: 'low' }); // PMR nur Empfang
    const tx = buildConfig(answers({ features: { aprs: false, gps: false, bluetooth: false, simplex: false, pmr: true, pmrTx: true } }), [], common);
    expect(tx.zones.map((z) => z.name)).toEqual(['PMR446']);
    expect(tx.channels[0]).toMatchObject({ txMHz: 446.00625, power: 'low' });
    expect(cfg.channels.filter((c) => c.name.startsWith('S')).map((c) => c.rxMHz)).toEqual([145.5, 433.5]);
    expect(cfg.channels.every((c) => c.name.length <= 16)).toBe(true);

    expect(cfg.aprs).toMatchObject({ callsign: 'OE2PDR', frequencyMHz: 144.8, path: 'WIDE1-1', beaconIntervalS: 600, beacon: 'gps' });
    const z = cfg.zones.at(-1)!;
    expect(z.name).toBe('APRS');
    expect(cfg.channels.filter((c) => c.aprs).map((c) => [c.name, c.rxMHz, c.txMHz])).toEqual([['APRS', 144.8, 144.8]]);
    expect(z.channelIds).toEqual([cfg.channels.find((c) => c.aprs)!.id]);
    expect(cfg.gps).toBe(true); // APRS braucht GPS
    expect(cfg.notes.join('\n')).toMatch(/OE2XMIX: kein Color Code/);
    expect(cfg.notes.join('\n')).toMatch(/DMR-ID/);
  });

  it('kennzeichnet Repeater mit mehreren Bändern', () => {
    const a = answers();
    const two = [rpt({ call: 'OE2XZR', name: 'Gaisberg' }), rpt({ call: 'OE2XZR', name: 'Gaisberg', rx: 438.6, tx: 431.0, dmr: true, cc: 1 })];
    const names = buildConfig(a, selectRepeaters(a, two), []).channels.map((c) => c.name);
    expect(names).toEqual(['OE2XZR Gaisbe 2m', 'OE2XZR Gaisbe 70', 'OE2XZR Gais 70 D']);
  });

  it('Simplex-Auswahl: klassische Kanäle um die Anruffrequenzen', () => {
    expect(pickSimplex(common).map((e) => e.rx)).toEqual([145.5, 433.5]);
  });

  it('macht Namen eindeutig und kurz', () => {
    const used = new Set<string>();
    expect(uniqueName('OE2XABC Gaisberg Salzburg', used)).toBe('OE2XABC Gaisberg');
    expect(uniqueName('OE2XABC Gaisberg Salzburg', used)).toBe('OE2XABC Gaisbe 2');
  });
});
