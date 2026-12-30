import { describe, expect, it } from 'vitest';
import { distanceKm, latLonToLocator, locatorToLatLon } from './geo';
import { selectRegional, coverCircles, buildConfig, defaultAnswers, mergeAnswers, pickSimplex, selectRepeaters, uniqueName, type WizardAnswers } from './planner';
import { guessRegion } from './model/regions';
import { suggestTalkgroups, tgName } from './talkgroups';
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
  rpt({ call: 'OE2XMIX', name: 'Sonnblick', rx: 439.0, tx: 431.4, dmr: true, lat: 47.05, lon: 12.95 }), // ~85 km, no CC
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
    expect(sel).toEqual(['OE2XNEAR', 'OE2XDMR', 'OE2XMIX']); // no 6 m, nothing beyond 100 km
    expect(selectRepeaters(answers({ radiusKm: 20 }), data).map((c) => c.entry.call)).toEqual(['OE2XNEAR', 'OE2XDMR']);
    expect(selectRepeaters(answers({ modes: { fm: false, dmr: true, nxdn: false } }), data).map((c) => c.entry.call))
      .toEqual(['OE2XDMR', 'OE2XMIX']);
  });

  it('baut Kanäle und Zonen', () => {
    const a = answers({ features: { aprs: true, simplex: true, pmr: true } });
    const cfg = buildConfig(a, selectRepeaters(a, data), common, new Date('2026-11-20T12:00:00Z'));

    expect(cfg.owner.callsign).toBe('OE2PDR');
    expect(cfg.zones.map((z) => z.name)).toEqual(['FM Repeater', 'DMR Repeater', 'APRS', 'PMR446 (RX)', 'Simplex']);
    expect(cfg.roaming).toEqual({ enabled: true, auto: false });

    const byName = Object.fromEntries(cfg.channels.map((c) => [c.name, c]));
    expect(byName['OE2XNEAR 2A Gais']).toMatchObject({ mode: 'fm', txTone: { kind: 'ctcss', hz: 88.5 } });
    expect(byName['OE2XMIX TS1 Sonn']).toMatchObject({ mode: 'dmr', dmr: { colorCode: 1, timeslot: 1, talkgroup: 232 } });
    expect(byName['PMR 1']).toMatchObject({ txMHz: null, power: 'low' }); // PMR receive only
    // beacon from every amateur channel (Upload Type), not from PMR and not twice in the APRS channel
    expect(byName['OE2XNEAR 2A Gais'].aprsBeacon).toBe(true);
    expect(byName['OE2XMIX TS1 Sonn'].aprsBeacon).toBe(true);
    expect(byName['PMR 1'].aprsBeacon).toBeUndefined();
    expect(byName['APRS']).toMatchObject({ aprs: true });
    expect(byName['APRS'].aprsBeacon).toBeUndefined();
    const tx = buildConfig(answers({ features: { aprs: false, simplex: false, pmr: true, pmrTx: true } }), [], common);
    expect(tx.zones.map((z) => z.name)).toEqual(['PMR446']);
    expect(tx.channels[0]).toMatchObject({ txMHz: 446.00625, power: 'low' });
    expect(cfg.channels.filter((c) => c.name.startsWith('S')).map((c) => c.rxMHz)).toEqual([145.5, 433.5]);
    expect(cfg.channels.every((c) => c.name.length <= 16)).toBe(true);

    expect(cfg.aprs).toMatchObject({ callsign: 'OE2PDR', frequencyMHz: 144.8, path: 'WIDE1-1', beaconIntervalS: 300, beacon: 'gps' });
    const z = cfg.zones.find((z) => z.name === 'APRS')!;
    expect(z.name).toBe('APRS');
    expect(cfg.channels.filter((c) => c.aprs).map((c) => [c.name, c.rxMHz, c.txMHz])).toEqual([['APRS', 144.8, 144.8]]);
    expect(z.channelIds).toEqual([cfg.channels.find((c) => c.aprs)!.id]);
    expect(cfg.notes.join('\n')).toMatch(/Kein Color Code.*OE2XMIX/);
    expect(cfg.notes.join('\n')).toMatch(/DMR-ID/);
  });

  it('Zonen weglassen und umordnen; APRS bleibt immer, Kanäle weggelassener Zonen fallen weg', () => {
    const a = answers({ features: { aprs: true, simplex: true, pmr: true }, zonesOff: ['simplex', 'aprs'], zoneOrder: ['pmr', 'dmr'] });
    const cfg = buildConfig(a, selectRepeaters(a, data), common, new Date('2026-11-20T12:00:00Z'));
    expect(cfg.zones.map((z) => z.key)).toEqual(['pmr', 'dmr', 'fm', 'aprs']);
    expect(cfg.channels.some((c) => c.name.startsWith('S20'))).toBe(false);
    expect(new Set(cfg.zones.flatMap((z) => z.channelIds))).toEqual(new Set(cfg.channels.map((c) => c.id)));
  });

  it('feste Kanalplätze: APRS 1, Simplex = V-Kanal / 50 + SU, PMR = 80 + Kanal', () => {
    const a = answers({ features: { aprs: true, simplex: true, pmr: true } });
    const cfg = buildConfig(a, [], common, new Date('2026-11-20T12:00:00Z'));
    const num = Object.fromEntries(cfg.channels.map((c) => [c.name, c.number]));
    expect(num['PMR 1']).toBe(81);
    expect(num['APRS']).toBe(1);
    expect(cfg.channels.find((c) => c.rxMHz === 145.5)?.number).toBe(40);
    expect(cfg.channels.find((c) => c.rxMHz === 433.5)?.number).toBe(70);
  });

  it('kennzeichnet Repeater mit mehreren Bändern', () => {
    const a = answers();
    const two = [rpt({ call: 'OE2XZR', name: 'Gaisberg' }), rpt({ call: 'OE2XZR', name: 'Gaisberg', rx: 438.6, tx: 431.0, dmr: true, cc: 1 })];
    const names = buildConfig(a, selectRepeaters(a, two), []).channels.map((c) => c.name);
    expect(names).toEqual(['OE2XZR 2A Gaisbe', 'OE2XZR 7A Gaisbe', 'OE2XZR TS1 Gaisb', 'OE2XZR TS2 Gaisb']);
    const dmr = buildConfig(a, selectRepeaters(a, two), []).channels.filter((c) => c.mode === 'dmr');
    expect(dmr.map((c) => [c.dmr!.timeslot, c.dmr!.talkgroup, c.scan])).toEqual([[1, 232, true], [2, 2322, false]]);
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

describe('Gespeicherte Antworten', () => {
  it('ergänzt fehlende Felder, verwirft Kaputtes, setzt Bake ohne FIX auf GPS', () => {
    const m = mergeAnswers({ callsign: 'OE2PDR', region: 'XYZ', features: 'kaputt', aprs: { beacon: 2, fixes: null } });
    expect(m.callsign).toBe('OE2PDR');
    expect(m.region).toBe('AUT');
    expect(m.features).toEqual(defaultAnswers().features);
    expect(m.aprs.fixes).toEqual([]);
    expect(m.aprs.beacon).toBe('gps');
    expect(mergeAnswers([1, 2])).toEqual(defaultAnswers());
  });
});

describe('Regionen und GPS-Roaming', () => {
  const regions = {
    AT32: { name: 'OE2 Salzburg', country: 'AUT', lat: 47.4, lon: 13.1, radiusKm: 48, borders: ['DEU', 'ITA'], repeaters: 2 },
    AT31: { name: 'OE5 Oberösterr.', country: 'AUT', lat: 48.1, lon: 14.0, radiusKm: 61, borders: ['CZE', 'DEU'], repeaters: 1 },
    DE2: { name: 'Bayern', country: 'DEU', lat: 48.9, lon: 11.4, radiusKm: 149, borders: ['AUT', 'CHE', 'CZE'], repeaters: 1 },
    DE3: { name: 'Berlin', country: 'DEU', lat: 52.5, lon: 13.4, radiusKm: 20, borders: [], repeaters: 1 },
  };
  const rep = (call: string, nuts: string, lat: number, lon: number, rx: number): RepeaterEntry =>
    ({ call, name: call, nuts, lat, lon, rx, tx: rx - 0.6, fm: true });
  const data = [rep('OE2XZR', 'AT32', 47.8, 13.0, 145.6), rep('OE2XWR', 'AT32', 47.3, 13.2, 145.7),
    rep('OE5XLL', 'AT31', 48.3, 14.3, 145.65), rep('DB0ROS', 'DE2', 47.85, 12.1, 145.75), rep('DB0BLN', 'DE3', 52.5, 13.4, 145.775)];

  it('eigenes Land und angrenzende Regionen, je Region eine Zone, eigenes Land zuerst', () => {
    const a = answers({ zoning: 'regions', locator: 'JN67NT' });
    const cands = selectRegional(a, data, regions);
    expect(cands.map((c) => c.entry.call).sort()).toEqual(['DB0ROS', 'OE2XWR', 'OE2XZR', 'OE5XLL']); // Berlin does not border on it
    const cfg = buildConfig(a, cands, [], new Date('2026-11-27T00:00:00Z'), regions);
    expect(cfg.zones.map((z) => z.name).slice(0, 3)).toEqual(['OE2 Salzburg', 'OE5 Oberösterr.', 'Bayern']);
    expect(cfg.gpsRoaming!.entries.map((g) => g.zoneId)).toEqual(['z1', 'z2', 'z3']);
  });

  it('Regionen außerhalb nach Auswahl (Karte), ohne Auswahl die angrenzenden', () => {
    const pick = selectRegional(answers({ zoning: 'regions', locator: 'JN67NT', extraRegions: ['DE3'] }), data, regions);
    expect(pick.map((c) => c.entry.call).sort()).toEqual(['DB0BLN', 'OE2XWR', 'OE2XZR', 'OE5XLL']);
  });

  it('Kreise höchstens 65 km', () => {
    const c = coverCircles([{ lat: 47, lon: 13 }, { lat: 47.3, lon: 13 }, { lat: 49, lon: 13 }]);
    expect(c).toHaveLength(2);
    expect(c.every((x) => x.radiusKm <= 65)).toBe(true);
  });
});

describe('Subtöne aus den Daten', () => {
  it('1750 Hz ist Tonruf, 103.6 wird 103.5, Unbekanntes fällt weg', () => {
    const e = (call: string, ctcssTx: number, rx: number): RepeaterEntry => ({ call, name: call, rx, tx: rx - 0.6, fm: true, ctcssTx, lat: 47.8, lon: 13.0 });
    const cands = [e('HB9RW', 1750, 145.6), e('HB9TA', 103.6, 145.575), e('HB9BG', 73, 145.65)].map((entry) => ({ entry, distanceKm: 1 }));
    const cfg = buildConfig(answers(), cands, []);
    expect(cfg.channels.map((c) => c.txTone)).toEqual([null, { kind: 'ctcss', hz: 103.5 }, null]);
    expect(cfg.notes.join(' ')).toMatch(/Tonruf.*HB9RW \(1750 Hz\)/);
    expect(cfg.notes.join(' ')).toMatch(/Unbekannter Subton.*HB9BG \(73 Hz\)/);
  });
});

describe('Sprechgruppen und Hotspot', () => {
  it('schlägt für Österreich Lokal, OE, die Bundesländer, DACH, Nachbarn, Europa, Welt und Echo vor', () => {
    const ids = suggestTalkgroups('AUT', 232, ['bm', 'plus']);
    expect(ids.slice(0, 3)).toEqual([4000, 9, 232]);
    expect(ids).toEqual(expect.arrayContaining([2321, 2322, 2329, 920, 20, 262, 228, 92, 2, 91, 1, 9990]));
    expect(ids.indexOf(2322)).toBeLessThan(ids.indexOf(920));
    expect(ids.at(-1)).toBe(9990);
    // DMR+ only: no groups that exist only on BrandMeister
    const plus = suggestTalkgroups('AUT', 232, ['plus']);
    expect(plus).not.toContain(920);
    expect(plus).not.toContain(9990);
    expect(plus).toContain(20);
  });

  it('benennt Gruppen je Netz, höchstens 16 Zeichen', () => {
    expect(tgName(232, ['bm', 'plus'])).toBe('Österreich');
    expect(tgName(1, ['plus'])).toBe('Weltweit');
    expect(tgName(1, ['bm'])).toBe('Lokal (BM 1)');
    expect(tgName(2626, ['bm'])).toBe('Hessen');
    expect(tgName(123456, ['bm'], { 123456: 'Mein Netz' })).toBe('Mein Netz');
    expect(tgName(2620, ['bm']).length).toBeLessThanOrEqual(16);
  });

  it('übernimmt Auswahl und Reihenfolge, Kanäle senden auf der Landesgruppe, RX-Gruppenliste ohne private Rufe', () => {
    const cfg = buildConfig(answers({ talkgroups: [4000, 2322, 232, 9990] }), selectRepeaters(answers(), data), common);
    // TS2 channels (OE2 repeaters → 2322) need no addition; Disconnect and Echo not in the RX group list
    expect(cfg.talkgroups.map((t) => [t.id, t.kind])).toEqual([[4000, 'group'], [2322, 'group'], [232, 'group'], [9990, 'private']]);
    expect(cfg.talkgroupsReplace).toBe(true);
    expect(cfg.rxGroup).toEqual({ name: 'Anyway', talkgroups: [2322, 232] });
    const dmr = cfg.channels.filter((c) => c.mode === 'dmr');
    expect(dmr.filter((c) => c.dmr!.timeslot === 1).every((c) => c.dmr!.talkgroup === 232)).toBe(true);
    expect(dmr.filter((c) => c.dmr!.timeslot === 2).every((c) => c.dmr!.talkgroup === 2322)).toBe(true);
    // a missing TS2 group is appended
    const only = buildConfig(answers({ talkgroups: [232] }), selectRepeaters(answers(), data), common);
    expect(only.talkgroups.map((t) => t.id)).toEqual([232, 2322]);
    // without the national group: first group of the list
    const other = buildConfig(answers({ talkgroups: [2322] }), selectRepeaters(answers(), data), common);
    expect(other.channels.find((c) => c.mode === 'dmr')!.dmr!.talkgroup).toBe(2322);
  });

  it('sends on the chosen TS1/TS2 groups and leaves unticked groups out of the RX list', () => {
    const reps = selectRepeaters(answers(), data);
    const cfg = buildConfig(answers({ talkgroups: [4000, 232, 2322, 91, 9990], txGroups: { ts1: 91, ts2: 232 }, rxOff: [91] }), reps, common);
    const dmr = cfg.channels.filter((c) => c.mode === 'dmr');
    expect(dmr.filter((c) => c.dmr!.timeslot === 1).every((c) => c.dmr!.talkgroup === 91)).toBe(true);
    expect(dmr.filter((c) => c.dmr!.timeslot === 2).every((c) => c.dmr!.talkgroup === 232)).toBe(true);
    expect(cfg.rxGroup).toEqual({ name: 'Anyway', talkgroups: [232, 2322] });
    // groups not (or no longer) in the list fall back to the defaults; 'regional' = state of the repeater
    const fallback = buildConfig(answers({ talkgroups: [232, 2322], txGroups: { ts1: 4711, ts2: 'regional' } }), reps, common);
    expect(fallback.channels.filter((c) => c.mode === 'dmr').map((c) => c.dmr!.talkgroup)).toEqual(expect.arrayContaining([232, 2322]));
    expect(fallback.channels.filter((c) => c.mode === 'dmr' && c.dmr!.timeslot === 1).every((c) => c.dmr!.talkgroup === 232)).toBe(true);
    // hotspot follows the same choice
    const hs = buildConfig(answers({ callsign: 'oe2pdr', talkgroups: [232, 2322, 91], txGroups: { ts1: 91, ts2: 232 }, hotspot: { kind: 'duplex', rxMHz: 432.6, txMHz: 430.375, colorCode: 1 } }), [], common);
    expect(hs.channels.filter((c) => c.name.startsWith('Hotspot')).map((c) => c.dmr!.talkgroup)).toEqual([91, 232]);
    // nothing heard → no RX list
    expect(buildConfig(answers({ talkgroups: [232], rxOff: [232] }), [], common).rxGroup).toBeUndefined();
  });

  it('legt den Hotspot auf 0002 an: TS1 (wählbar TS2), Lo, Duplex mit Ablage in einem Kanal', () => {
    const s = buildConfig(answers({ hotspot: { kind: 'simplex', rxMHz: 432.6, txMHz: 999, colorCode: 1 } }), [], common);
    const h = s.channels.filter((c) => s.zones.find((z) => z.key === 'hotspot')!.channelIds.includes(c.id));
    expect(h.map((c) => [c.number, c.name, c.rxMHz, c.txMHz, c.power, c.dmr!.timeslot, c.hotspot])).toEqual([[2, 'Hotspot TS1', 432.6, 432.6, 'low', 1, true]]);
    // duplex: two channels, TS1 national group, TS2 local (OE2 → 2322 Salzburg)
    const d = buildConfig(answers({ callsign: 'oe2pdr', hotspot: { kind: 'duplex', rxMHz: 432.6, txMHz: 430.375, colorCode: 3 } }), [], common);
    const hd = d.channels.filter((c) => c.name.startsWith('Hotspot'));
    expect(hd.map((c) => [c.number, c.name, c.rxMHz, c.txMHz, c.dmr!.timeslot, c.dmr!.colorCode, c.dmr!.talkgroup]))
      .toEqual([[2, 'Hotspot TS1', 432.6, 430.375, 1, 3, 232], [3, 'Hotspot TS2', 432.6, 430.375, 2, 3, 2322]]);
    expect(d.talkgroups.some((t) => t.id === 2322)).toBe(true);
    expect(() => buildConfig(answers({ hotspot: { kind: 'simplex', rxMHz: 145.5, txMHz: 145.5, colorCode: 1 } }), [], common)).toThrow(/70-cm/);
    expect(() => buildConfig(answers({ hotspot: { kind: 'duplex', rxMHz: 432.6, txMHz: 432.6, colorCode: 1 } }), [], common)).toThrow(/unterscheiden/);
    // no hotspot without DMR
    const fmOnly = buildConfig(answers({ modes: { fm: true, dmr: false, nxdn: false }, hotspot: { kind: 'simplex', rxMHz: 432.6, txMHz: 432.6, colorCode: 1 } }), [], common);
    expect(fmOnly.channels.some((c) => c.name === 'Hotspot')).toBe(false);
  });

  it('warnt, wenn der Hotspot auf einem Repeater in der Nähe liegt', () => {
    const a = answers({ hotspot: { kind: 'duplex', rxMHz: 432.6, txMHz: 430.7, colorCode: 1 } }); // input of OE2XDMR
    const cfg = buildConfig(a, selectRepeaters(a, data), common);
    expect(cfg.notes.some((n) => n.includes('OE2XDMR') && n.startsWith('Hotspot'))).toBe(true);
  });
});
