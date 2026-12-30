import { describe, expect, it } from 'vitest';
import { buildConfig, defaultAnswers, selectRepeaters, type WizardAnswers } from '../planner';
import { DEVICES, deviceOf } from '../devices';
import { exportIcom, ICOM_HEADER } from './icom';
import { chirpTone, CHIRP_HEADER, exportChirp } from './chirp';
import { ascii } from './common';
import type { NutsRegion, RepeaterEntry } from '../data/repeaters';
import { exportRepeaterList, keepFromIcomList, planRepeaterList, RPT_HEADER } from './icomrpt';
import { selectRegional, uniqueName } from '../planner';

const rpt = (o: Partial<RepeaterEntry>): RepeaterEntry => ({ rx: 145.6, tx: 145.0, fm: true, lat: 47.8, lon: 13.0, cc3: 'AUT', nuts: 'AT32', ...o });
const region = (name: string, country: string, lat: number, lon: number): NutsRegion =>
  ({ name, country, lat, lon, radiusKm: 50, borders: [], repeaters: 1 });
const regions: Record<string, NutsRegion> = {
  AT32: region('OE2 Salzburg', 'AUT', 47.5, 13.2), AT31: region('OE5 Oberoesterreich', 'AUT', 48.1, 14.0),
  DE21: region('Oberbayern', 'DEU', 48.0, 11.8),
};
const data: RepeaterEntry[] = [
  rpt({ call: 'OE2XZR', name: 'Gaisberg', rx: 145.6875, tx: 145.0875, ctcssTx: 88.5 }),
  rpt({ call: 'OE2XDMR', name: 'Untersberg', rx: 438.3, tx: 430.7, fm: false, dmr: true, cc: 1, lat: 47.72 }),
  rpt({ call: 'OE2XDS', name: 'Schöckl', rx: 438.5375, tx: 430.9375, fm: false, dstar: true, lat: 47.75 }),
  rpt({ call: 'OE2XGB', name: 'Gernkogel', rx: 145.6, tx: 145.0, ctcssTx: 162.2 }),
  rpt({ call: 'OE5XLL', name: 'Lichtenberg', rx: 145.6, tx: 145.0, nuts: 'AT31', lat: 48.37, lon: 14.25 }),
  rpt({ call: 'DB0WV', name: 'Wendelstein', rx: 439.1, tx: 431.5, cc3: 'DEU', nuts: 'DE21', lat: 47.7, lon: 12.0 }),
];
const common: RepeaterEntry[] = [
  { band: '2m', name: 'S20 (S20)', rx: 145.5, tx: 145.5, fm: true },
];
const now = new Date('2026-12-15T12:00:00Z');

function configFor(device: WizardAnswers['device'], extra: Partial<WizardAnswers> = {}) {
  const a: WizardAnswers = { ...defaultAnswers(), callsign: 'OE2PDR', locator: 'JN67NT', device, ...extra,
    modes: { fm: true, dmr: true, nxdn: false, dstar: true } };
  const regional = a.device === 'id52plus' || a.device === 'id50';
  return buildConfig(a, regional ? selectRegional(a, data, regions) : selectRepeaters(a, data), common, now, regional ? regions : {});
}

describe('Planner per device', () => {
  it('D890 gets FM and DMR but no D-STAR', () => {
    const c = configFor('d890');
    expect(c.channels.some((x) => x.mode === 'dmr')).toBe(true);
    expect(c.channels.some((x) => x.mode === 'dstar')).toBe(false);
  });
  it('ID-52 PLUS gets FM and D-STAR with RPT1/RPT2, no DMR, no APRS', () => {
    const c = configFor('id52plus', { features: { ...defaultAnswers().features, aprs: true } });
    expect(c.channels.some((x) => x.mode === 'dmr')).toBe(false);
    expect(c.aprs).toBeUndefined();
    const ds = c.channels.find((x) => x.mode === 'dstar')!;
    expect(ds.dstar).toEqual({ rpt1: 'OE2XDS B', rpt2: 'OE2XDS G' });
    expect(ds.name).toContain('7D');
  });
  it('Icom: memory channels only for the home region, plus DV simplex', () => {
    const c = configFor('id52plus');
    expect(c.channels.some((x) => x.source?.callsign === 'OE5XLL')).toBe(false);
    expect(c.zones.map((z) => z.name)).toEqual(['OE2 Salzburg', 'Simplex', 'DV Simplex']);
    const more = configFor('id52plus', { memoryRegions: ['AT32', 'AT31'] });
    expect(more.zones.map((z) => z.name).slice(0, 2)).toEqual(['OE2 Salzburg', 'OE5 Oberoesterreich']);
  });
  it('Icom: D-STAR hotspot with own call and module', () => {
    const c = configFor('id52plus', { hotspot: { kind: 'simplex', rxMHz: 438.8, txMHz: 438.8, colorCode: 1, dstarModule: 'B' } });
    const hs = c.channels.find((x) => x.hotspot)!;
    expect(hs).toMatchObject({ mode: 'dstar', rxMHz: 438.8, txMHz: 438.8, dstar: { rpt1: 'OE2PDR B', rpt2: 'OE2PDR G' } });
  });
  it('CHIRP names fit the 12 characters of the display, umlauts written out first', () => {
    const c = configFor('chirp', { naming: 'name' });
    expect(c.channels.map((x) => x.name)).toContain('Gaisberg 2A');
    expect(uniqueName('Hochkönig', new Set(), ' 7A', 12, true)).toBe('Hochkoeni 7A');
    expect(c.channels.every((x) => /^[\x20-\x7e]*$/.test(x.name))).toBe(true);
    expect(c.channels.every((x) => x.name.length <= 12)).toBe(true);
    expect(c.channels.every((x) => x.mode === 'fm')).toBe(true);
  });
});

describe('Icom CSV', () => {
  it('matches the radio export format', () => {
    const r = exportIcom(configFor('id52plus'), DEVICES.id52plus, now);
    const [file] = r.files;
    expect(file.name).toBe('Anyway_20261215.csv');
    expect(file.name.length).toBeLessThan(24);
    const lines = file.content.split('\r\n');
    expect(lines[0]).toBe(ICOM_HEADER.join(';'));
    expect(lines.at(-1)).toBe('');
    expect(lines.every((l) => /^[\x20-\x7e]*$/.test(l))).toBe(true);
    const rows = lines.slice(1, -1).map((l) => l.split(';'));
    expect(rows.every((r) => r.length === 20)).toBe(true);
    const gais = rows.find((r) => r[3].startsWith('OE2XZR'))!;
    expect(gais.slice(4, 13)).toEqual(['145,687500', 'DUP-', '0,600000', '12,5kHz', 'FM', 'OFF', 'TONE', '88,5Hz', '88,5Hz']);
    expect(gais[0]).toBe('00');
    const ds = rows.find((r) => r[8] === 'DV')!;
    // Tone columns stay empty for D-STAR, as in the export of an ID-50
    expect(ds.slice(10)).toEqual(['', '', '', '', '', 'OFF', '0', 'CQCQCQ', 'OE2XDS B', 'OE2XDS G']);
    const simplex = rows.find((r) => r[4] === '145,500000')!;
    expect(simplex.slice(5, 7)).toEqual(['OFF', '0,000000']);
    expect(r.groups.map((g) => g.name)).toEqual(['OE2 Salzburg', 'Simplex', 'DV Simplex']);
    const dvs = rows.find((r) => r[3] === 'DV 145.375')!;
    expect(dvs.slice(8, 9).concat(dvs.slice(-3))).toEqual(['DV', 'CQCQCQ', '', '']);
  });
  it('limits channels per group and in total', () => {
    const config = configFor('id52plus');
    const r = exportIcom(config, { ...DEVICES.id50, channels: 2, channelsPerGroup: 1 }, now);
    expect(r.channels).toBe(2);
    expect(r.notes.join(' ')).toMatch(/passen nicht|do not fit/);
  });
});

describe('Icom repeater list', () => {
  const plan = () => planRepeaterList({ country: 'AUT', position: { lat: 47.8, lon: 13.0 }, callsign: 'OE2PDR', data, regions,
    hotspot: { kind: 'simplex', rxMHz: 438.8, txMHz: 438.8, colorCode: 1 }, dvSimplex: true });
  it('groups the home country by region and other countries as one group, with positions', () => {
    const groups = plan();
    expect(groups.map((g) => g.name)).toEqual(['Hotspot', 'DV Simplex', 'OE2 Salzburg', 'OE5 Oberoesterreich', 'Deutschland']);
    const r = exportRepeaterList(groups, DEVICES.id52plus, now);
    expect(r.file.name).toBe('AnywayRpt_20261215.csv');
    const lines = r.file.content.split('\r\n');
    expect(lines[0]).toBe(RPT_HEADER.join(';'));
    const rows = lines.slice(1, -1).map((l) => l.split(';'));
    expect(rows.every((x) => x.length === 17)).toBe(true);
    expect(rows[0]).toEqual(['1', 'Hotspot', 'Hotspot', 'OE2PDR', 'OE2PDR B', 'OE2PDR G', '438,800000', 'OFF', '0,000000', 'DV', 'OFF', '88,5Hz', 'YES', 'None', '', '', '+1:00']);
    const dv = rows.find((x) => x[4] === 'OE2XDS B')!;
    expect(dv.slice(0, 10)).toEqual(['3', 'OE2 Salzburg', 'Schoeckl', 'OE2XDS', 'OE2XDS B', 'OE2XDS G', '438,537500', 'DUP-', '7,600000', 'DV']);
    expect(dv.slice(13, 15)).toEqual(['Exact', '47,750000']);
    const fm = rows.find((x) => x[3] === 'OE2XZR')!;
    expect(fm.slice(4, 12)).toEqual(['OE2XZR', '', '145,687500', 'DUP-', '0,600000', 'FM', 'TONE', '88,5Hz']);
  });
  it('respects the limits of the radio', () => {
    const r = exportRepeaterList(plan(), { ...DEVICES.id52plus, repeaterList: { entries: 4, groups: 50, nameLength: 16, subNameLength: 8 } }, now);
    expect(r.entries).toBe(4);
    expect(r.notes.join(' ')).toMatch(/passen nicht|no longer fit/);
  });
  it('keeps D-STAR from the Icom list where our data has none', () => {
    const icom = [RPT_HEADER.join(';'),
      '1;Deutschland;Bamberg;DB0ADB B;DB0ADB B;DB0ADB G;439,550000;DUP-;7,600000;DV;OFF;88,5Hz;YES;Exact;49,887333;10,859333;+1:00',
      '2;FM-Deutschland;Arber;DB0ARB;;;439,225000;DUP-;7,600000;FM;TONE;71,9Hz;NO;Approximate;49,104200;13,125000;+1:00',
      '3;Austria;Hochkogel;OE3XDA;OE3XDA C;OE3XDA G;145,575000;DUP-;0,600000;DV;OFF;88,5Hz;YES;Exact;48,034267;14,951167;+1:00',
      '4;Italia;Monte;IR3UB;IR3UB B;IR3UB G;438,000000;DUP-;7,600000;DV;OFF;88,5Hz;YES;Exact;46,0;12,0;+1:00'].join('\r\n');
    const r = keepFromIcomList(icom, data);
    expect(r.kept).toBe(2);
    expect(r.dropped).toBe(2);
    expect(r.groups.map((g) => g.name)).toEqual(['Deutschland DV', 'Italia DV']);
    expect(r.groups[0].entries[0]).toMatchObject({ call: 'DB0ADB B', rxMHz: 439.55, txMHz: 431.95, mode: 'DV', lat: 49.887333 });
    expect(() => keepFromIcomList('a;b\n1;2', data)).toThrow();
  });
});

describe('CHIRP CSV', () => {
  it('encodes tones like CHIRP', () => {
    const t = (hz: number) => ({ kind: 'ctcss' as const, hz });
    const d = (code: number, inverted = false) => ({ kind: 'dcs' as const, code, inverted });
    expect(chirpTone(null, null)).toEqual(['', '88.5', '88.5', '023', 'NN', '023', 'Tone->Tone']);
    expect(chirpTone(t(162.2), null)[0]).toBe('Tone');
    expect(chirpTone(t(77), t(77))[0]).toBe('TSQL');
    expect(chirpTone(t(77), t(88.5))).toEqual(['Cross', '77.0', '88.5', '023', 'NN', '023', 'Tone->Tone']);
    expect(chirpTone(null, t(77))).toEqual(['Cross', '77.0', '77.0', '023', 'NN', '023', '->Tone']);
    expect(chirpTone(d(25), d(25, true))).toEqual(['DTCS', '88.5', '88.5', '025', 'NR', '025', 'Tone->Tone']);
    expect(chirpTone(d(25), null)[6]).toBe('DTCS->');
  });
  it('writes one file with all channels and one per group with the same numbers', () => {
    const r = exportChirp(configFor('chirp'), DEVICES.chirp, now);
    const rows = r.files.map((f) => f.content.trim().split('\r\n').slice(1));
    expect(r.files[0].content.split('\r\n')[0]).toBe(CHIRP_HEADER.join(','));
    expect(rows[0]).toHaveLength(r.channels);
    expect(rows.slice(1).flat()).toEqual(rows[0]);
    expect(rows[0].every((l) => l.split(',').length === 21)).toBe(true);
    const gais = rows[0].find((l) => l.split(',')[1].startsWith('OE2XZR'))!.split(',');
    expect(gais.slice(2, 8)).toEqual(['145.687500', '-', '0.600000', 'Tone', '88.5', '88.5']);
    expect(gais.slice(12, 16)).toEqual(['FM', '12.50', '', '5.0W']);
  });
  it('marks receive-only channels and split frequencies', () => {
    const c = configFor('chirp');
    const [a, b] = c.channels; a.txMHz = null; b.txMHz = 430.5; b.rxMHz = 145.6;
    const text = exportChirp(c, DEVICES.chirp, now).files[0].content;
    expect(text).toMatch(/,off,0\.000000,/);
    expect(text).toMatch(/,145\.600000,split,430\.500000,/);
  });
  it('keeps the choice of answers saved for the former Spark export', () => expect(deviceOf('rt950spark').id).toBe('chirp'));
});

describe('ASCII', () => {
  it('transliterates umlauts', () => {
    expect(ascii('Niederösterreich', 16)).toBe('Niederoesterreic');
    expect(ascii('Gießhübel', 12)).toBe('Giesshuebel');
  });
});
