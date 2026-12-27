// Repeater list for the Icom ID-52 PLUS and ID-50 (DR mode, "Near Repeater"): all FM and D-STAR repeaters of the
// loaded countries with their positions. Import from the microSD card: MENU > SET > SD Card > Import/Export > Import >
// Repeater List – the import replaces the whole list in the radio.
// Format: docs/icom-format.md (taken from the radio's own export): 17 columns.

import type { DeviceProfile } from '../devices';
import type { NutsRegion, RepeaterEntry } from '../data/repeaters';
import { distanceKm, type LatLon } from '../geo';
import { inBands, regionById, guessRegion } from '../model/regions';
import { CTCSS } from '../d890/codeplug';
import { DV_CALLING_MHZ, dstarRoute, type Hotspot } from '../planner';
import { ascii, uniqueAscii, type ExportFile } from './common';
import { tr } from '../i18n.svelte';

export const RPT_HEADER = ['Group No', 'Group Name', 'Name', 'Sub Name', 'Repeater Call Sign', 'Gateway Call Sign', 'Frequency', 'Dup',
  'Offset', 'Mode', 'TONE', 'Repeater Tone', 'RPT1USE', 'Position', 'Latitude', 'Longitude', 'UTC Offset'];

export interface RptEntry {
  name: string; subName: string; call: string; gateway: string; rxMHz: number; txMHz: number; mode: 'FM' | 'DV';
  toneHz?: number; lat?: number; lon?: number;
}
export interface RptGroup { name: string; entries: RptEntry[] }

/** Country names as group names (ASCII, the radio has no umlauts) */
const COUNTRY: Record<string, [string, string]> = {
  AUT: ['Oesterreich', 'Austria'], DEU: ['Deutschland', 'Germany'], CHE: ['Schweiz', 'Switzerland'], SVN: ['Slowenien', 'Slovenia'],
  HRV: ['Kroatien', 'Croatia'], SVK: ['Slowakei', 'Slovakia'], HUN: ['Ungarn', 'Hungary'],
};
const countryName = (cc3: string) => (COUNTRY[cc3] ? tr(...COUNTRY[cc3]) : cc3);

/** Bands the Icom handhelds transmit on */
const BANDS = [{ name: '2m', fromMHz: 144, toMHz: 146 }, { name: '70cm', fromMHz: 430, toMHz: 440 }];

const std = (hz?: number) => (hz ? CTCSS.find((t) => Math.abs(t - hz) <= 0.15) : undefined);

function entriesOf(e: RepeaterEntry): RptEntry[] {
  if (!e.call || e.lat == null || e.lon == null || !inBands(e.rx, BANDS) || !inBands(e.tx, BANDS)) return [];
  const place = e.name ?? e.place ?? e.call;
  const base = { name: place, subName: e.call, rxMHz: e.rx, txMHz: e.tx, lat: e.lat, lon: e.lon };
  const out: RptEntry[] = [];
  if (e.dstar) { const r = dstarRoute(e.call, e.rx); out.push({ ...base, call: r.rpt1, gateway: r.rpt2, mode: 'DV' }); }
  if (e.fm) out.push({ ...base, call: e.call, gateway: '', mode: 'FM', toneHz: std(e.ctcssTx) });
  return out;
}

/**
 * Groups for the repeater list: the home country by region (state), every other country as one group, nearest first.
 * The own hotspot (D-STAR) and the DV calling frequencies come first, so they are easy to find.
 */
export function planRepeaterList(opts: { country: string; position: LatLon | null; callsign: string; data: RepeaterEntry[];
  regions: Record<string, NutsRegion>; hotspot?: Hotspot; dvSimplex?: boolean }): RptGroup[] {
  const groups: RptGroup[] = [];
  const call = opts.callsign.trim().toUpperCase();
  const hs = opts.hotspot && opts.hotspot.kind !== 'none' ? opts.hotspot : undefined;
  if (hs && call) {
    const module = /^[A-E]$/.test(hs.dstarModule ?? '') ? hs.dstarModule! : 'B';
    const c7 = call.slice(0, 7).padEnd(7);
    const tx = hs.kind === 'simplex' ? hs.rxMHz : hs.txMHz;
    groups.push({ name: 'Hotspot', entries: [{ name: 'Hotspot', subName: call, call: c7 + module, gateway: c7 + 'G', rxMHz: hs.rxMHz, txMHz: tx, mode: 'DV' }] });
  }
  if (opts.dvSimplex) {
    // DV simplex in the repeater list: no repeater call sign (manual: "DV Simplex")
    groups.push({ name: 'DV Simplex', entries: DV_CALLING_MHZ.map((f) => ({ name: `DV ${f.toFixed(3)}`, subName: '', call: '', gateway: '', rxMHz: f, txMHz: f, mode: 'DV' as const })) });
  }
  const pos = opts.position;
  const dist = (e: { lat?: number; lon?: number }) => (pos && e.lat != null && e.lon != null ? distanceKm(pos, { lat: e.lat, lon: e.lon }) : 0);
  const byKey = new Map<string, { name: string; home: boolean; km: number; entries: RptEntry[] }>();
  for (const e of opts.data) {
    const list = entriesOf(e);
    if (!list.length) continue;
    const cc3 = e.cc3 ?? '';
    const home = cc3 === opts.country;
    const key = home ? (e.nuts && opts.regions[e.nuts] ? e.nuts : cc3) : cc3;
    let g = byKey.get(key);
    if (!g) {
      const name = home && opts.regions[key] ? opts.regions[key].name : countryName(cc3);
      const centre = home && opts.regions[key] ? opts.regions[key] : regionById(cc3)?.center;
      g = { name, home, km: centre ? dist({ lat: centre.lat, lon: centre.lon }) : 0, entries: [] };
      byKey.set(key, g);
    }
    g.entries.push(...list);
  }
  const sorted = [...byKey.values()].sort((x, y) => Number(y.home) - Number(x.home) || x.km - y.km);
  for (const g of sorted) {
    g.entries.sort((x, y) => dist(x) - dist(y));
    groups.push({ name: g.name, entries: g.entries });
  }
  return groups;
}

/**
 * Entries of an existing Icom repeater list worth keeping: D-STAR repeaters of countries for which our data has none
 * (e.g. Germany: the DARC list does not mark D-STAR), and everything from countries we have no data for at all.
 */
export function keepFromIcomList(csv: string, data: RepeaterEntry[]): { groups: RptGroup[]; kept: number; dropped: number } {
  const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = lines.shift()?.split(';') ?? [];
  const col = (name: string) => head.indexOf(name);
  if (RPT_HEADER.some((h) => col(h) < 0)) throw new Error(tr('Das ist keine Icom-Repeaterliste (Spalten fehlen).', 'This is not an Icom repeater list (columns are missing).'));
  const covered = new Set(data.map((e) => e.cc3).filter(Boolean));
  const withDstar = new Set(data.filter((e) => e.dstar).map((e) => e.cc3));
  const groups = new Map<string, RptGroup>();
  let kept = 0, dropped = 0;
  const num = (v: string) => Number(v.replace(',', '.'));
  for (const line of lines) {
    const f = line.split(';');
    const get = (h: string) => f[col(h)] ?? '';
    const call = (get('Repeater Call Sign') || get('Sub Name')).trim();
    const cc3 = guessRegion(call)?.id;
    const dv = get('Mode') === 'DV';
    const keep = !cc3 || !covered.has(cc3) || (dv && !withDstar.has(cc3));
    if (!keep) { dropped++; continue; }
    kept++;
    const rx = num(get('Frequency'));
    const off = num(get('Offset')) || 0;
    const dup = get('Dup');
    const tone = get('TONE') !== 'OFF' ? num(get('Repeater Tone').replace('Hz', '')) : undefined;
    const lat = num(get('Latitude')), lon = num(get('Longitude'));
    const pos = get('Position') !== 'None' && Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon);
    const entry: RptEntry = {
      name: get('Name'), subName: get('Sub Name'), call: get('Repeater Call Sign'), gateway: get('Gateway Call Sign'),
      rxMHz: rx, txMHz: dup === 'DUP-' ? rx - off : dup === 'DUP+' ? rx + off : rx, mode: dv ? 'DV' : 'FM', toneHz: tone,
      ...(pos ? { lat, lon } : {}),
    };
    // Marked, so the group does not clash with a group of our own (e.g. "Deutschland" → "Deutschland DV")
    const name = `${get('Group Name') || 'Icom'}${dv && !/DV|D-?STAR/i.test(get('Group Name')) ? ' DV' : ''}`;
    if (!groups.has(name)) groups.set(name, { name, entries: [] });
    groups.get(name)!.entries.push(entry);
  }
  return { groups: [...groups.values()], kept, dropped };
}

const n6 = (v: number) => v.toFixed(6).replace('.', ',');
const hz = (v?: number) => `${(v ?? 88.5).toFixed(1).replace('.', ',')}Hz`;

/** File name: the radio does not list names with 24 or more characters */
export const rptFileName = (date: Date) => `AnywayRpt_${date.toISOString().slice(0, 10).replace(/-/g, '')}.csv`;

/** CSV for the radio; limited to its entries and groups (the rest is reported in the notes). UTC offset: Central Europe. */
export function exportRepeaterList(groups: RptGroup[], dev: DeviceProfile, now = new Date()): { file: ExportFile; groups: { number: number; name: string; channels: number }[]; entries: number; notes: string[] } {
  const lim = dev.repeaterList!;
  const lines = [RPT_HEADER];
  const out: { number: number; name: string; channels: number }[] = [];
  const usedGroups = new Set<string>();
  let missing = 0;
  for (const g of groups) {
    if (out.length >= lim.groups) { missing += g.entries.length; continue; }
    const room = lim.entries - (lines.length - 1);
    const take = g.entries.slice(0, Math.max(0, room));
    missing += g.entries.length - take.length;
    if (!take.length) continue;
    const number = out.length + 1;
    const name = uniqueAscii(g.name, dev.groupNameLength, usedGroups);
    for (const e of take) {
      const off = Math.abs(e.txMHz - e.rxMHz);
      const dup = off < 0.0000005 ? 'OFF' : e.txMHz < e.rxMHz ? 'DUP-' : 'DUP+';
      const pos = e.lat != null && e.lon != null;
      lines.push([String(number), name, ascii(e.name, lim.nameLength) || '-', ascii(e.subName, lim.subNameLength), e.call, e.gateway,
        n6(e.rxMHz), dup, n6(dup === 'OFF' ? 0 : off), e.mode, e.mode === 'FM' && e.toneHz ? 'TONE' : 'OFF', hz(e.toneHz), 'YES',
        pos ? 'Exact' : 'None', pos ? n6(e.lat!) : '', pos ? n6(e.lon!) : '', '+1:00']);
    }
    out.push({ number, name, channels: take.length });
  }
  const notes: string[] = [];
  if (missing) notes.push(tr(`Repeaterliste: ${missing} Einträge passen nicht mehr hinein (höchstens ${lim.entries} in ${lim.groups} Gruppen) – es fehlen die fernsten.`,
    `Repeater list: ${missing} entries no longer fit (at most ${lim.entries} in ${lim.groups} groups) – the most distant ones are missing.`));
  const content = lines.map((l) => l.join(';')).join('\r\n') + '\r\n';
  return { file: { name: rptFileName(now), mime: 'text/csv', content }, groups: out, entries: lines.length - 1, notes };
}
