// Aus den Antworten des Assistenten und den Repeater-Daten eine Konfiguration bauen.
// Reine Funktion ohne Ein-/Ausgabe, damit testbar.

import { APRS_TEXT_MAX, type AprsFix, type AprsPath, type AprsSettings, type Channel, type RadioConfig, type Squelch, type TalkGroup, type Zone } from './model/config';
import { distanceKm, locatorToLatLon, type LatLon } from './geo';
import { GPS_ROAMING_MAX, planGpsRoaming, type RoamingTarget } from './gpsroaming';
import { APRS_NUMBER, HOTSPOT_NUMBER, assignNumbers, repeaterNumber, standardNumber } from './channelplan';
import { inBands, regionById } from './model/regions';
import { CTCSS } from './d890/codeplug';
import { HOTSPOT_BAND, RX_GROUP_MAX, isControl, regionalTalkgroup, suggestTalkgroups, talkgroupList, type Net } from './talkgroups';
import type { NutsRegion, RepeaterEntry } from './data/repeaters';
import { tr } from './i18n.svelte';
import { deviceOf, type DeviceId } from './devices';
import { ascii } from './export/common';

/** Vorläufige Gerätegrenzen des AT-D890UV – nach dem Reverse Engineering bestätigen. */
export const LIMITS = { channels: 4000, zones: 250, channelsPerZone: 250, nameLength: 16 };

export interface WizardAnswers {
  /** Radio to program (devices.ts); without it the AT-D890UV */
  device?: DeviceId;
  callsign: string;
  dmrId?: number;
  region: string;
  /** Locator oder Koordinaten; ohne Standort wird die Landesmitte verwendet. */
  locator?: string;
  position?: LatLon;
  modes: { fm: boolean; dmr: boolean; nxdn: boolean; dstar?: boolean };
  features: { aprs: boolean; simplex: boolean; pmr: boolean; pmrTx?: boolean; roaming?: boolean; autoRoaming?: boolean; gpsRoamingOn?: boolean };
  radiusKm: number;
  maxRepeaters: number;
  /** Rufzeichen oder Standortname als Kanalname. */
  naming: 'call' | 'name' | 'call+name';
  /** Zonen nach Umkreis (FM/DMR getrennt) oder je Region (Land + Nachbarländer, mit GPS-Roaming) */
  zoning?: 'radius' | 'regions';
  /** Regionen außerhalb des eigenen Landes (NUTS-Codes); ohne Angabe: die angrenzenden */
  extraRegions?: string[];
  /** Zonen in dieser Reihenfolge (Schlüssel wie Zone.key); nicht genannte folgen in der üblichen Reihenfolge */
  zoneOrder?: string[];
  /** Radios with a repeater list (Icom): regions whose repeaters also go into the memory channels (NUTS codes);
   *  without it the home region. All other repeaters are only in the repeater list. */
  memoryRegions?: string[];
  /** Repeaters the user deselected (repeaterKey) */
  repeatersOff?: string[];
  /** Diese Zonen weglassen (samt ihren Kanälen); APRS bleibt immer */
  zonesOff?: string[];
  aprs: { ssid: number; path: AprsPath; intervalMin: number; beacon: 'gps' | number; fixes: AprsFix[]; text?: string };
  /** DMR-Netze, aus denen Sprechgruppen vorgeschlagen werden */
  nets?: Net[];
  /** Sprechgruppen in Gerätereihenfolge; ohne Angabe der Vorschlag für das Land */
  talkgroups?: number[];
  /** Eigene Namen für Sprechgruppen (z. B. von Hand eingegebene Nummern) */
  talkgroupNames?: Record<number, string>;
  /** Transmit group of the repeater/hotspot channels: TS1 default national group, TS2 default 'regional' (state of the repeater) */
  txGroups?: { ts1?: number; ts2?: number | 'regional' };
  /** Groups that stay out of the RX group list (not heard) */
  rxOff?: number[];
  /** Eigener DMR-Hotspot (70 cm): Frequenzen aus Sicht des Funkgeräts (rx = Sendefrequenz des Hotspots) */
  hotspot?: Hotspot;
}

export interface Hotspot { kind: 'none' | 'simplex' | 'duplex'; rxMHz: number; txMHz: number; colorCode: number; timeslot?: 1 | 2;
  /** D-STAR: module letter of the hotspot (Pi-Star "RPT1 Callsign", usually B) */
  dstarModule?: string }

/** D-STAR simplex calling frequencies (IARU Region 1) */
export const DV_CALLING_MHZ = [145.375, 438.625];

/** Region (NUTS) of the country nearest to a position: the one with the closest grid point or centre */
export function homeRegion(pos: LatLon | null, regions: Record<string, NutsRegion>, country: string): string | undefined {
  if (!pos) return undefined;
  let best: string | undefined, bestKm = Infinity;
  for (const [code, r] of Object.entries(regions)) {
    if (r.country !== country) continue;
    const pts = r.points?.length ? r.points.map(([lat, lon]) => ({ lat, lon })) : [{ lat: r.lat, lon: r.lon }];
    for (const p of pts) { const d = distanceKm(pos, p); if (d < bestKm) { bestKm = d; best = code; } }
  }
  return best;
}

export const APRS_MAX_FIXES = 8;

/** Gespeicherte Antworten mit den Vorgaben zusammenführen; fehlerhafte oder fehlende Teile kommen aus den Vorgaben. */
export function mergeAnswers(raw: unknown): WizardAnswers {
  const d = defaultAnswers();
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
  const s = obj(raw);
  const aprs = obj(s.aprs);
  const fixes = Array.isArray(aprs.fixes) ? aprs.fixes as AprsFix[] : [];
  const beacon = typeof aprs.beacon === 'number' && aprs.beacon < fixes.length ? aprs.beacon : 'gps';
  const out = { ...d, ...s, modes: { ...d.modes, ...obj(s.modes) }, features: { ...d.features, ...obj(s.features) },
    aprs: { ...d.aprs, ...aprs, fixes, beacon }, hotspot: { ...d.hotspot!, ...obj(s.hotspot) } } as WizardAnswers;
  if (!regionById(out.region)) out.region = d.region;
  out.modes.nxdn = false; // NXDN hidden in the wizard for now; ignore older stored answers
  return out;
}

/** Answers limited to what the chosen radio can do (modes and features it lacks are switched off). */
export function forDevice(a: WizardAnswers): WizardAnswers {
  const dev = deviceOf(a.device);
  return {
    ...a,
    modes: { fm: a.modes.fm && dev.modes.fm, dmr: a.modes.dmr && dev.modes.dmr, nxdn: false, dstar: !!a.modes.dstar && dev.modes.dstar },
    features: { ...a.features, aprs: a.features.aprs && dev.features.aprs, pmr: a.features.pmr && dev.features.pmr,
      roaming: a.features.roaming && dev.modes.dmr, gpsRoamingOn: a.features.gpsRoamingOn && dev.features.gpsRoaming },
    hotspot: dev.features.hotspot ? a.hotspot : undefined,
    // With a repeater list the memory channels hold only the chosen regions, one group each
    zoning: dev.repeaterList ? 'regions' : a.zoning,
  };
}

/** Repeater has a mode the answers ask for */
const wantedMode = (a: WizardAnswers, e: RepeaterEntry) => (a.modes.fm && e.fm) || (a.modes.dmr && e.dmr) || (!!a.modes.dstar && e.dstar);

/** D-STAR module by band: 23 cm A, 70 cm B, 2 m C; the gateway is G */
export function dstarRoute(call: string, rxMHz: number): { rpt1: string; rpt2: string } {
  const c = call.trim().toUpperCase().slice(0, 7).padEnd(7);
  return { rpt1: c + (rxMHz >= 1000 ? 'A' : rxMHz >= 300 ? 'B' : 'C'), rpt2: c + 'G' };
}

export const defaultAnswers = (): WizardAnswers => ({
  callsign: '',
  region: 'AUT',
  modes: { fm: true, dmr: true, nxdn: false },
  features: { aprs: false, simplex: true, pmr: false, roaming: true },
  radiusKm: 50,
  maxRepeaters: 60,
  naming: 'call+name',
  aprs: { ssid: 7, path: 'WIDE1-1', intervalMin: 5, beacon: 'gps', fixes: [], text: '' },
  nets: ['bm', 'plus'],
  hotspot: { kind: 'none', rxMHz: 432.6, txMHz: 432.6, colorCode: 1, timeslot: 1 },
});

/** RX-Gruppenliste: alle hörbaren Gruppen der Liste (ohne Trennen, private Rufe und abgewählte), höchstens 64. */
function rxGroupOf(talkgroups: TalkGroup[], off: number[] = []): RadioConfig['rxGroup'] {
  const ids = talkgroups.filter((t) => t.kind === 'group' && !isControl(t.id) && !off.includes(t.id)).map((t) => t.id);
  return ids.length ? { name: 'Anyway', talkgroups: ids.slice(0, RX_GROUP_MAX) } : undefined;
}

/** Sprechgruppen der Auswahl (oder der Vorschlag für das Land). */
export function chosenTalkgroups(a: WizardAnswers): number[] {
  const region = regionById(a.region);
  const nets = a.nets?.length ? a.nets : ['bm', 'plus'] as Net[];
  return a.talkgroups ?? (region ? suggestTalkgroups(region.id, region.dmrNationalTg, nets) : []);
}

export interface Candidate { entry: RepeaterEntry; distanceKm: number }

export function resolvePosition(a: WizardAnswers): LatLon | null {
  if (a.position) return a.position;
  if (a.locator) return locatorToLatLon(a.locator);
  return regionById(a.region)?.center ?? null;
}

/** Repeater, die zu Region, Betriebsarten und Umkreis passen – nächste zuerst. */
/** Stable key of a repeater for deselecting it: call sign and output frequency */
export const repeaterKey = (e: Pick<RepeaterEntry, 'call' | 'rx'>) => `${e.call}@${e.rx}`;

export function selectRepeaters(answers: WizardAnswers, data: RepeaterEntry[]): Candidate[] {
  const a = forDevice(answers);
  const region = regionById(a.region);
  const pos = resolvePosition(a);
  if (!region || !pos) return [];
  return data
    .filter((e) => e.lat != null && e.lon != null && e.rx && e.tx)
    .filter((e) => inBands(e.tx, region.txBands) && inBands(e.rx, region.txBands))
    .filter((e) => wantedMode(a, e))
    .map((entry) => ({ entry, distanceKm: distanceKm(pos, { lat: entry.lat!, lon: entry.lon! }) }))
    .filter((c) => c.distanceKm <= a.radiusKm)
    .sort((x, y) => x.distanceKm - y.distanceKm)
    .slice(0, a.maxRepeaters);
}

/** Regions for the memory channels of radios with a repeater list: the chosen ones or the home region */
export function memoryRegionsOf(a: WizardAnswers, regions: Record<string, NutsRegion>): string[] {
  if (a.memoryRegions) return a.memoryRegions.filter((c) => regions[c]);
  const home = homeRegion(resolvePosition(a), regions, a.region);
  return home ? [home] : [];
}

/** Vorauswahl außerhalb des eigenen Landes: Regionen, die an das Land grenzen */
export const defaultExtraRegions = (regions: Record<string, NutsRegion>, home: string) =>
  Object.keys(regions).filter((c) => regions[c].country !== home && regions[c].borders.includes(home));

/** Repeater aller Regionen des Landes und der angrenzenden Regionen der Nachbarländer – nächste zuerst. */
export function selectRegional(answers: WizardAnswers, data: RepeaterEntry[], regions: Record<string, NutsRegion>): Candidate[] {
  const a = forDevice(answers);
  const region = regionById(a.region);
  const pos = resolvePosition(a);
  if (!region || !pos) return [];
  const extra = new Set(a.extraRegions ?? defaultExtraRegions(regions, a.region));
  const memory = deviceOf(a.device).repeaterList ? new Set(memoryRegionsOf(a, regions)) : null;
  const wanted = (code?: string) => !!code && !!regions[code]
    && (memory ? memory.has(code) : regions[code].country === a.region || extra.has(code));
  return data
    .filter((e) => e.lat != null && e.lon != null && e.rx && e.tx && wanted(e.nuts))
    .filter((e) => inBands(e.tx, region.txBands) && inBands(e.rx, region.txBands))
    .filter((e) => wantedMode(a, e))
    .map((entry) => ({ entry, distanceKm: distanceKm(pos, { lat: entry.lat!, lon: entry.lon! }) }))
    .sort((x, y) => x.distanceKm - y.distanceKm);
}

/** GPS-Roaming: Kreise (Radius höchstens 65 km, Gerät speichert Meter als u16) um die Repeater einer Region. */
export { GPS_ROAMING_MAX };
const COVER_KM = 62;
/** Nachbarregionen: nur Repeater in Grenznähe bekommen GPS-Roaming-Kreise */
const BORDER_REACH_KM = 80;
export function coverCircles(points: LatLon[]): { lat: number; lon: number; radiusKm: number }[] {
  // Gierige Mengenüberdeckung: Mittelpunkt ist der Repeater, dessen Kreis die meisten noch offenen Repeater erfasst
  let left = [...points];
  const out: { lat: number; lon: number; radiusKm: number }[] = [];
  while (left.length) {
    let best = left[0], bestNear: LatLon[] = [];
    for (const c of left) {
      const near = left.filter((p) => distanceKm(c, p) <= COVER_KM);
      if (near.length > bestNear.length) { best = c; bestNear = near; }
    }
    const r = Math.max(...bestNear.map((p) => distanceKm(best, p)));
    out.push({ lat: best.lat, lon: best.lon, radiusKm: Math.min(65, Math.max(10, Math.ceil(r + 3))) });
    left = left.filter((p) => !bestNear.includes(p));
  }
  return out;
}

/**
 * Subton aus den Repeaterdaten prüfen: auf den nächsten Standardton (±0,15 Hz) runden; 1000–2200 Hz ist der Tonruf
 * (1750 Hz, am Gerät TBST) und kein Subton; Unbekanntes weglassen. `bad` sammelt die Fälle für einen Hinweis.
 */
function toneOf(hz: number | undefined, dcs: number | undefined, who: string, bad: { burst: Set<string>; odd: Set<string> }): Squelch {
  if (hz) {
    const std = CTCSS.find((t) => Math.abs(t - hz) <= 0.15);
    if (std != null) return { kind: 'ctcss', hz: std };
    (hz >= 1000 && hz <= 2200 ? bad.burst : bad.odd).add(`${who} (${hz} Hz)`);
    return null;
  }
  return dcs ? { kind: 'dcs', code: dcs } : null;
}

/** Kanalnamen kürzen und eindeutig machen; `tag` (z. B. " D") bleibt beim Kürzen erhalten. */
export function uniqueName(wanted: string, used: Set<string>, tag = '', max = LIMITS.nameLength, plain = false): string {
  // plain: radios without umlauts – transliterate before shortening, so the tag stays complete
  const clean = (plain ? ascii(wanted, 999) : wanted).replace(/\s+/g, ' ').trim();
  const fit = (extra: string) => clean.slice(0, max - extra.length).trim() + extra;
  let name = fit(tag);
  for (let i = 2; used.has(name); i++) name = fit(` ${i}${tag}`);
  used.add(name);
  return name;
}

/** Technik im Kanalnamen: FM mit Band (2A = 2 m analog, 7A = 70 cm analog), DMR mit Zeitschlitz (TS1, TS2). */
export function techTag(e: RepeaterEntry, ts?: 1 | 2, digital = false): string {
  return ts ? `TS${ts}` : `${e.rx < 300 ? 2 : e.rx < 500 ? 7 : 23}${digital ? 'D' : 'A'}`;
}

/** Kanalname „Kennung Technik Standort“, z. B. „OE2XZR 2A Gaisberg“, „OE2XZR TS1 Gaisberg“ (höchstens 16 Zeichen). */
function repeaterName(e: RepeaterEntry, naming: WizardAnswers['naming'], tech: string, used: Set<string>, max = LIMITS.nameLength, plain = false): string {
  const call = e.call ?? '';
  const place = e.name ?? e.place ?? '';
  if (naming === 'name' || !call) return uniqueName(place || call, used, ` ${tech}`, max, plain);
  if (naming === 'call' || !place) return uniqueName(`${call} ${tech}`, used, '', max, plain);
  return uniqueName(`${call} ${tech} ${place}`, used, '', max, plain);
}

/** Simplexkanäle für Einsteiger: die klassischen 25-kHz-Kanäle um die Anruffrequenzen. */
export function pickSimplex(common: RepeaterEntry[]): RepeaterEntry[] {
  return common.filter((e) =>
    (e.band === '2m' && /\(S\d+\)/.test(e.name ?? '')) ||
    (e.band === '70cm' && /\(SU\d+\)/.test(e.name ?? '') && e.rx >= 433.4 && e.rx <= 433.6));
}

export function buildConfig(answers: WizardAnswers, repeaters: Candidate[], common: RepeaterEntry[], now = new Date(),
  regions: Record<string, NutsRegion> = {}, opts: { planRoaming?: boolean } = {}): RadioConfig {
  const a = forDevice(answers);
  const dev = deviceOf(a.device);
  const nameMax = dev.nameLength;
  const plain = dev.id !== 'd890'; // the file formats take ASCII only
  const perZone = Math.min(LIMITS.channelsPerZone, dev.channelsPerGroup);
  const region = regionById(a.region);
  if (!region) throw new Error(tr(`Unbekannte Region ${a.region}`, `Unknown region ${a.region}`));
  const used = new Set<string>();
  const channels: Channel[] = [];
  const zones: Zone[] = [];
  const notes: string[] = [];
  let n = 0;
  const id = () => `ch${++n}`;

  // Sprechgruppen in der gewählten Reihenfolge; die Kanäle senden auf der Landesgruppe (oder der ersten Gruppe der Liste)
  const hotspot = (a.modes.dmr || a.modes.dstar) && a.hotspot && a.hotspot.kind !== 'none' ? a.hotspot : undefined;
  const nets = a.nets?.length ? a.nets : ['bm', 'plus'] as Net[];
  const talkgroups: TalkGroup[] = a.modes.dmr ? talkgroupList(chosenTalkgroups(a), nets, a.talkgroupNames) : [];
  const groups = talkgroups.filter((t) => !isControl(t.id));
  const chosenTs1 = a.txGroups?.ts1;
  const txTg = chosenTs1 != null && groups.some((t) => t.id === chosenTs1) ? chosenTs1
    : groups.some((t) => t.id === region.dmrNationalTg) ? region.dmrNationalTg : groups[0]?.id ?? region.dmrNationalTg;
  // TS2: chosen group from the list, otherwise the group of the repeater's state (or 9)
  const chosenTs2 = a.txGroups?.ts2;
  const ts2Fixed = typeof chosenTs2 === 'number' && groups.some((t) => t.id === chosenTs2) ? chosenTs2 : null;
  if (a.modes.dmr && !talkgroups.some((t) => t.id === txTg)) talkgroups.unshift(...talkgroupList([txTg], nets, a.talkgroupNames));

  const zone = (name: string, list: Channel[], key: string) => {
    if (!list.length) return;
    channels.push(...list);
    for (let i = 0; i < list.length; i += perZone) {
      const part = list.slice(i, i + perZone);
      const n = i / perZone + 1;
      zones.push({ id: `z${zones.length + 1}`, key: n > 1 ? `${key}#${n}` : key, name: n > 1 ? `${name} ${n}` : name, channelIds: part.map((c) => c.id) });
    }
  };

  // Repeater
  const fm: Channel[] = [];
  const dmr: Channel[] = [];
  const dstar: Channel[] = [];

  const entryOf = new Map<string, RepeaterEntry>(); // Kanal → Repeater (für Regionen)
  const ts2Groups = new Set<number>();
  const noCc = new Set<string>();
  const badTone = { burst: new Set<string>(), odd: new Set<string>() };
  const blockOf = (e: RepeaterEntry) => (e.nuts ? regions[e.nuts]?.blocks?.[a.region] : undefined);
  for (const { entry: e, distanceKm } of repeaters) {
    const label = e.call ?? e.name ?? e.place ?? '?';
    const source = { callsign: e.call, provider: e.src, distanceKm: Math.round(distanceKm) };
    if (a.modes.fm && e.fm) {
      fm.push({
        id: id(), number: repeaterNumber(blockOf(e), e, 'fm'), name: repeaterName(e, a.naming, techTag(e), used, nameMax, plain), mode: 'fm', rxMHz: e.rx, txMHz: e.tx,
        bandwidthKHz: e.bw === 12.5 ? 12.5 : 25, power: 'high',
        txTone: toneOf(e.ctcssTx, e.dcsTx, e.call ?? label, badTone), rxTone: null, source, scan: true,
      });
      entryOf.set(fm.at(-1)!.id, e);
    }
    if (a.modes.dmr && e.dmr) {
      // Je Repeater zwei Kanäle: TS1 mit der Landesgruppe, TS2 mit der regionalen Gruppe (Bundesland) bzw. 9
      for (const ts of [1, 2] as const) {
        const tg = ts === 1 ? txTg : ts2Fixed ?? regionalTalkgroup(e);
        ts2Groups.add(tg);
        dmr.push({
          id: id(), number: repeaterNumber(blockOf(e), e, 'dmr', ts), name: repeaterName(e, a.naming, techTag(e, ts), used, nameMax, plain), mode: 'dmr',
          rxMHz: e.rx, txMHz: e.tx, bandwidthKHz: 12.5, power: 'high',
          dmr: { colorCode: e.cc ?? 1, timeslot: ts, talkgroup: tg },
          source, scan: ts === 1,
        });
        entryOf.set(dmr.at(-1)!.id, e);
      }
      if (e.cc == null) noCc.add(e.call ?? label);
    }
    if (a.modes.dstar && e.dstar && e.call) {
      dstar.push({
        id: id(), name: repeaterName(e, a.naming, techTag(e, undefined, true), used, nameMax, plain), mode: 'dstar', rxMHz: e.rx, txMHz: e.tx,
        bandwidthKHz: 12.5, power: 'high', dstar: dstarRoute(e.call, e.rx), source, scan: true,
      });
      entryOf.set(dstar.at(-1)!.id, e);
    }
  }
  if (badTone.burst.size) notes.push(tr(`Tonruf statt Subton in den Daten, ohne Subton angelegt (1750 Hz sendet das Gerät als Tonruf): ${[...badTone.burst].join(', ')}.`, `Tone burst instead of subtone in the data, created without subtone (the radio sends 1750 Hz as a tone burst): ${[...badTone.burst].join(', ')}.`));
  if (badTone.odd.size) notes.push(tr(`Unbekannter Subton in den Daten, weggelassen – bitte prüfen: ${[...badTone.odd].join(', ')}.`, `Unknown subtone in the data, omitted – please check: ${[...badTone.odd].join(', ')}.`));
  if (noCc.size) notes.push(tr(`Kein Color Code in den Daten, 1 angenommen: ${[...noCc].join(', ')}.`, `No colour code in the data, 1 assumed: ${[...noCc].join(', ')}.`));
  // Gruppen der TS2-Kanäle, die nicht in der Auswahl stehen, hinten anhängen (jeder Kanal braucht seine Gruppe in der Liste)
  const missing = [...ts2Groups].filter((tg) => !talkgroups.some((t) => t.id === tg));
  talkgroups.push(...talkgroupList(missing, nets, a.talkgroupNames));
  const gpsRoaming: NonNullable<RadioConfig['gpsRoaming']>['entries'] = [];
  const targets: RoamingTarget[] = [];
  const legacy: typeof gpsRoaming = [];
  let withZone = 0;
  if (a.zoning === 'regions') {
    // Je Region eine Zone mit FM und DMR (Kanäle in Entfernungsreihenfolge); eigenes Land zuerst, dann nach Entfernung
    const pos = resolvePosition(a);
    const all = [...fm, ...dmr, ...dstar];
    const codes = [...new Set(repeaters.map((r) => r.entry.nuts).filter((c): c is string => !!c && !!regions[c]))];
    const dist = (c: string) => (pos ? distanceKm(pos, regions[c]) : 0);
    codes.sort((x, y) => Number(regions[y].country === a.region) - Number(regions[x].country === a.region) || dist(x) - dist(y));
    const home = repeaters.filter((r) => r.entry.nuts && regions[r.entry.nuts]?.country === a.region && r.entry.lat != null)
      .map((r) => ({ lat: r.entry.lat!, lon: r.entry.lon! }));
    for (const code of codes) {
      const list = all.filter((c) => entryOf.get(c.id)?.nuts === code)
        .sort((x, y) => (x.source?.distanceKm ?? 0) - (y.source?.distanceKm ?? 0));
      const first = zones.length;
      zone(regions[code].name, list, code);
      if (zones.length === first) continue;
      withZone++;
      const own = regions[code].country === a.region;
      const points = regions[code].points;
      if (points?.length) targets.push({ zoneId: zones[first].id, points, home: own });
      // Ältere Daten ohne Rasterpunkte: Kreise über die Fläche bzw. um die Repeater-Standorte
      let circles = regions[code].circles
        ?? coverCircles(list.map((c) => entryOf.get(c.id)!).filter((e) => e.lat != null).map((e) => ({ lat: e.lat!, lon: e.lon! })));
      if (!own) circles = circles.filter((c) => home.some((h) => distanceKm(c, h) <= BORDER_REACH_KM));
      for (const circle of circles) legacy.push({ zoneId: zones[first].id, ...circle });
    }
  } else {
    zone('FM Repeater', fm, 'fm');
    zone('DMR Repeater', dmr, 'dmr');
    zone('D-STAR Repeater', dstar, 'dstar');
  }

  if (hotspot) {
    // Eigener Hotspot. Duplex: zwei Kanäle wie bei einem Repeater – TS1 mit der Landesgruppe (Weltweit, Europa, DACH,
    // Land über die RX-Liste), TS2 lokal mit der Gruppe des eigenen Bundeslands. Simplex: ein Kanal (ein Zeitschlitz).
    // Mit Ablage hört der Hotspot auch, während er sendet (z. B. ein „Trennen“).
    const { rxMHz: rx, txMHz: tx0 } = hotspot;
    const tx = hotspot.kind === 'simplex' ? rx : tx0;
    const ok = (f: number) => Number.isFinite(f) && f >= HOTSPOT_BAND.fromMHz && f <= HOTSPOT_BAND.toMHz && inBands(f, region.txBands);
    if (!ok(rx) || !ok(tx)) throw new RangeError(tr('Hotspot: Frequenzen bitte im 70-cm-Band (430–440 MHz) angeben.', 'Hotspot: please enter frequencies in the 70 cm band (430–440 MHz).'));
    if (hotspot.kind === 'duplex' && rx === tx) throw new RangeError(tr('Hotspot Duplex: Sende- und Empfangsfrequenz müssen sich unterscheiden.', 'Duplex hotspot: transmit and receive frequency must differ.'));
    const cc = Number.isInteger(hotspot.colorCode) && hotspot.colorCode >= 0 && hotspot.colorCode <= 15 ? hotspot.colorCode : 1;
    // Eigene Region: in OE aus dem Rufzeichenbezirk, sonst aus dem nächsten Repeater
    const call = a.callsign.trim().toUpperCase();
    const localTg = /^OE[1-9]/.test(call) ? regionalTalkgroup({ call }) : regionalTalkgroup({ nuts: repeaters[0]?.entry.nuts });
    const slots: (1 | 2)[] = hotspot.kind === 'duplex' ? [1, 2] : [hotspot.timeslot === 2 ? 2 : 1];
    const module = /^[A-E]$/.test(hotspot.dstarModule ?? '') ? hotspot.dstarModule! : 'B';
    const list: Channel[] = !a.modes.dmr ? [{
      // D-STAR hotspot (MMDVM): RPT1 = own call with the hotspot module, RPT2 = own gateway
      id: id(), name: uniqueName('Hotspot DV', used, '', nameMax, plain), mode: 'dstar', rxMHz: rx, txMHz: tx, bandwidthKHz: 12.5, power: 'low',
      dstar: { rpt1: call.slice(0, 7).padEnd(7) + module, rpt2: call.slice(0, 7).padEnd(7) + 'G' }, scan: false, hotspot: true,
    }] : slots.map((ts, k) => ({
      id: id(), number: HOTSPOT_NUMBER + k, name: uniqueName(`Hotspot TS${ts}`, used, '', nameMax, plain),
      mode: 'dmr', rxMHz: rx, txMHz: tx, bandwidthKHz: 12.5, power: 'low',
      dmr: { colorCode: cc, timeslot: ts, talkgroup: ts === 2 && slots.length === 2 ? ts2Fixed ?? localTg : txTg }, scan: false, hotspot: true,
    }));
    for (const c of list) if (c.dmr && !talkgroups.some((t) => t.id === c.dmr!.talkgroup)) talkgroups.push(...talkgroupList([c.dmr!.talkgroup], nets, a.talkgroupNames));
    zone('Hotspot', list, 'hotspot');
    // Sendet der Hotspot-Kanal auf dem Eingang eines Repeaters in der Nähe (oder hört auf seinem Ausgang)?
    const near = (f: number, g: number) => Math.abs(f - g) < 0.00625;
    const clash = repeaters.filter(({ entry: e }) => near(e.tx, tx) || near(e.rx, rx)).map(({ entry: e }) => e.call ?? e.name ?? '?');
    if (clash.length) notes.push(tr(`Hotspot: ${[...new Set(clash)].join(', ')} nutzt dieselbe Frequenz – Hotspot besser auf eine andere legen.`, `Hotspot: ${[...new Set(clash)].join(', ')} uses the same frequency – better move the hotspot to another one.`));
  }

  if (a.features.simplex) {
    zone('Simplex', pickSimplex(common).map((e) => ({
      id: id(), number: standardNumber(e), name: uniqueName(`${e.name?.match(/\((S\w+)\)/)?.[1] ?? e.name} ${e.rx.toFixed(3)}`, used, '', nameMax, plain),
      mode: 'fm' as const, rxMHz: e.rx, txMHz: e.rx, bandwidthKHz: 25 as const, power: 'high' as const,
      source: { provider: e.src }, scan: false,
    })), 'simplex');
  }

  if (a.features.simplex && a.modes.dstar) {
    // D-STAR simplex: the calling frequencies, without repeater route (UR CQCQCQ)
    zone('DV Simplex', DV_CALLING_MHZ.filter((f) => inBands(f, region.txBands)).map((f) => ({
      id: id(), name: uniqueName(`DV ${f.toFixed(3)}`, used, '', nameMax, plain), mode: 'dstar' as const, rxMHz: f, txMHz: f,
      bandwidthKHz: 12.5 as const, power: 'high' as const, dstar: { rpt1: '', rpt2: '' }, scan: false,
    })), 'dvsimplex');
  }

  if (a.features.pmr) {
    // Standard nur Empfang (PTT gesperrt, am Gerät aufhebbar); auf Wunsch mit Senden. Immer Leistung Low, 12,5 kHz.
    const tx = !!a.features.pmrTx;
    zone(tx ? 'PMR446' : 'PMR446 (RX)', common.filter((e) => e.band === 'pmr').map((e) => ({
      id: id(), number: standardNumber(e), name: uniqueName(`PMR ${e.name?.replace(/^Ch0?/, '') ?? ''}`, used, '', nameMax, plain),
      mode: 'fm' as const, rxMHz: e.rx, txMHz: tx ? e.rx : null, bandwidthKHz: 12.5 as const, power: 'low' as const,
      source: { provider: e.src }, scan: true,
    })), 'pmr');
    notes.push(tx
      ? tr('PMR446 mit Senden angelegt (Leistung Low). Das D890UV ist kein zugelassenes PMR-Gerät – Senden auf eigene Verantwortung. '
        + 'Am Gerät vorher die erweiterten Frequenzen freischalten: ausschalten, PTT und „1“ halten, einschalten bis „TEST MODE“, '
        + 'mit dem Drehknopf „00000“ wählen, ausschalten. Achtung: In diesem Modus fehlen VFO und „Chan Set“, und der '
        + 'Moduswechsel setzt die Einstellungen zurück (danach Einstellungen und Kanäle neu schreiben; zurück mit „00003“).',
        'PMR446 created with transmit (power Low). The D890UV is not an approved PMR radio – transmitting is at your own risk. '
        + 'Unlock the extended frequencies on the radio first: switch off, hold PTT and "1", switch on until "TEST MODE", '
        + 'select "00000" with the knob, switch off. Caution: in this mode VFO and "Chan Set" are missing, and changing the '
        + 'mode resets the settings (then write settings and channels again; back with "00003").')
      : tr('PMR446-Kanäle sind nur zum Empfang angelegt (PTT gesperrt, am Gerät im Menü aufhebbar).',
        'PMR446 channels are created for receive only (PTT inhibited, can be lifted in the radio menu).'));
  }

  if (a.features.aprs) {
    // Eigene Zone mit einem Kanal: Seite B bleibt darauf und empfängt APRS durchgehend, gesprochen wird auf A.
    zone('APRS', [{
      id: id(), number: APRS_NUMBER, name: uniqueName('APRS', used, '', nameMax, plain), mode: 'fm', rxMHz: region.aprsMHz, txMHz: region.aprsMHz,
      bandwidthKHz: 25, power: 'high', scan: false, aprs: true,
    }], 'aprs');
  }

  // Auswahl und Reihenfolge der Zonen (Assistent, Schritt „Zonen“); APRS bleibt immer, weil Seite B darauf steht
  const off = new Set(a.zonesOff ?? []);
  const order = a.zoneOrder ?? [];
  const base = (z: Zone) => (z.key ?? '').split('#')[0];
  // Default without a chosen order: repeater zones first, then APRS, PMR446, hotspot and simplex at the very end
  const TAIL = ['aprs', 'pmr', 'hotspot', 'simplex', 'dvsimplex'];
  const rank = (z: Zone) => {
    const i = order.indexOf(base(z));
    if (i >= 0) return i;
    const t = TAIL.indexOf(base(z));
    return t < 0 ? 1e6 : 1e6 + 1 + t;
  };
  const kept = zones.filter((z) => base(z) === 'aprs' || !off.has(base(z)))
    .map((z, i) => ({ z, i })).sort((x, y) => rank(x.z) - rank(y.z) || x.i - y.i).map((x) => x.z);
  zones.splice(0, zones.length, ...kept);
  const inZone = new Set(zones.flatMap((z) => z.channelIds));
  channels.splice(0, channels.length, ...channels.filter((c) => inZone.has(c.id)));

  // Das Gerät sendet die Bake nur, wenn der Kanal der Hauptseite „Upload Type“ Sel A APRS hat (Runde 33) –
  // daher auf allen Amateurfunkkanälen mit Senden; PMR446 bleibt ohne.
  if (a.features.aprs) {
    const pmr = new Set(zones.filter((z) => base(z) === 'pmr').flatMap((z) => z.channelIds));
    for (const c of channels) if (!c.aprs && c.txMHz != null && !pmr.has(c.id)) c.aprsBeacon = true;
  }

  // GPS-Roaming über die verbliebenen Regionszonen
  const keptIds = new Set(zones.map((z) => z.id));
  const liveTargets = targets.filter((t) => keptIds.has(t.zoneId));
  if (opts.planRoaming === false || !dev.features.gpsRoaming) {
    // nur Vorschau (Schritt „Zonen“): die Planung kostet Rechenzeit
  } else if (liveTargets.length && targets.length === withZone) {
    // Das Gerät nimmt den ersten passenden Eintrag – Reihenfolge zählt (src/lib/gpsroaming.ts)
    const plan = planGpsRoaming(liveTargets);
    gpsRoaming.push(...plan.entries);
    notes.push(tr(`GPS-Roaming: ${plan.entries.length} Bereiche, im eigenen Land wählt das Gerät an etwa ${Math.round(plan.homeShare * 100)} % der Orte die richtige Zone; an den übrigen, meist an Grenzen, bleibt die bisherige.`, `GPS roaming: ${plan.entries.length} areas; in your own country the radio picks the right zone at about ${Math.round(plan.homeShare * 100)} % of places; elsewhere, mostly near borders, the previous zone stays.`));
  } else {
    gpsRoaming.push(...legacy.filter((g) => keptIds.has(g.zoneId)));
    if (gpsRoaming.length > GPS_ROAMING_MAX) {
      notes.push(tr(`GPS-Roaming: ${GPS_ROAMING_MAX} von ${gpsRoaming.length} Bereichen (das Gerät kennt höchstens ${GPS_ROAMING_MAX}); die fernsten fehlen.`, `GPS roaming: ${GPS_ROAMING_MAX} of ${gpsRoaming.length} areas (the radio supports at most ${GPS_ROAMING_MAX}); the most distant ones are missing.`));
      gpsRoaming.length = GPS_ROAMING_MAX;
    }
  }

  if (a.modes.nxdn) notes.push(tr('NXDN: Die Repeater-Daten enthalten noch keine NXDN-Repeater; Kanäle bitte im Editor ergänzen.', 'NXDN: the repeater data does not contain NXDN repeaters yet; please add channels in the editor.'));
  if (a.modes.dmr && !a.dmrId) notes.push(tr('Für DMR wird eine eigene DMR-ID benötigt (kostenlos bei radioid.net).', 'DMR requires your own DMR ID (free at radioid.net).'));

  if (channels.length > dev.channels) {
    notes.push(tr(`Mehr als ${dev.channels} Kanäle – bitte Umkreis verkleinern.`, `More than ${dev.channels} channels – please reduce the radius.`));
  } else if (dev.id === 'd890') {
    // Feste Kanalplätze (Kurzwahl), siehe src/lib/channelplan.ts
    const loose = assignNumbers(channels);
    if (loose) notes.push(tr(`${loose} Kanäle ohne festen Platz (Region ohne eigenen Nummernblock) – sie liegen auf freien Plätzen ab 3999 abwärts und können sich bei Änderungen verschieben.`, `${loose} channels without a fixed number (region without its own number block) – they use free numbers from 3999 downwards and may move when things change.`));
  }

  return {
    version: 1,
    createdAt: now.toISOString(),
    owner: { callsign: a.callsign.trim().toUpperCase(), dmrId: a.dmrId },
    region: a.region,
    channels,
    zones,
    talkgroups,
    talkgroupsReplace: a.modes.dmr || undefined,
    rxGroup: a.modes.dmr ? rxGroupOf(talkgroups, a.rxOff) : undefined,
    aprs: a.features.aprs ? aprsSettings(a, region.aprsMHz) : undefined,
    gpsRoaming: gpsRoaming.length ? { entries: gpsRoaming, on: !!a.features.gpsRoamingOn } : undefined,
    roaming: { enabled: a.modes.dmr && a.features.roaming !== false && channels.some((c) => c.mode === 'dmr'), auto: !!a.features.autoRoaming },
    notes: [...new Set(notes)],
  };
}

function aprsSettings(a: WizardAnswers, frequencyMHz: number): AprsSettings {
  const o = { ...defaultAnswers().aprs, ...a.aprs };
  const fixes = o.fixes.slice(0, APRS_MAX_FIXES).map((f) => ({ ...f }));
  const beacon = typeof o.beacon === 'number' && o.beacon < fixes.length ? o.beacon : 'gps';
  const text = String(o.text ?? '').trim();
  if (text.length > APRS_TEXT_MAX || !/^[\x20-\x7e]*$/.test(text)) throw new RangeError(tr(`APRS-Bakentext: höchstens ${APRS_TEXT_MAX} Zeichen, ohne Umlaute und Sonderzeichen`, `APRS beacon text: at most ${APRS_TEXT_MAX} characters, no accented letters or special characters`));
  return {
    enabled: true, callsign: a.callsign.trim().toUpperCase(), ssid: o.ssid, frequencyMHz,
    beaconIntervalS: o.intervalMin * 60, symbol: '/[', path: o.path, beacon, fixes, text,
  };
}
