// DMR talk groups: catalogue (tools/talkgroups.py), suggestion per country, names for the radio; hotspot frequencies.
import catalog from './data/talkgroups.json';
import type { TalkGroup } from './model/config';
import { i18n, tr } from './i18n.svelte';

export type Net = 'bm' | 'plus';
export const NETS: Record<Net, string> = { bm: 'BrandMeister', plus: 'DMR+' };
export const NET_SOURCES: Record<Net, { text: string; href: string }> = {
  bm: { text: 'BrandMeister', href: 'https://brandmeister.network' },
  plus: { get text() { return tr('DMR+ IPSC2 des ÖVSV', 'DMR+ IPSC2 of the ÖVSV'); }, href: 'https://ipsc2.oevsv.at' },
};

/** Catalogue entry: name per network (the same number can mean something else in each), time slot in the DMR+ network. */
export interface CatalogGroup { id: number; bm?: string; plus?: string; ts?: number[] }

/** Echo test (BrandMeister "Parrot"): private call, not in the group list of the API. */
export const ECHO_TG = 9990;
/** Disconnect (BrandMeister: drop dynamic groups; DMR+: disconnect the reflector) – belongs at the very top. */
export const DISCONNECT_TG = 4000;
const EXTRA: CatalogGroup[] = [{ id: ECHO_TG, bm: 'Echo-Test' }, { id: DISCONNECT_TG, bm: 'Disconnect', plus: 'Unlink' }];

export const CATALOG: CatalogGroup[] = [...(catalog.groups as CatalogGroup[]), ...EXTRA].sort((a, b) => a.id - b.id);
const byId = new Map(CATALOG.map((g) => [g.id, g]));
export const catalogGroup = (id: number) => byId.get(id);

/** German short names (at most 16 characters, as many as the radio shows). Per network where they differ. */
const NAMES: Record<number, string | Partial<Record<Net, string>>> = {
  1: { bm: 'Lokal (BM 1)', plus: 'Weltweit' }, 2: { bm: 'Cluster', plus: 'Europa' },
  8: 'Regional', 9: 'Lokal', 10: 'Weltweit deutsch', 13: 'Weltweit englisch', 20: 'DL OE HB9', 91: 'Weltweit', 92: 'Europa',
  110: 'TAC deutsch', 920: 'DL OE HB9', 9990: 'Echo-Test', 4000: 'Trennen',
  216: 'Ungarn', 219: 'Kroatien', 222: 'Italien', 228: 'Schweiz', 230: 'Tschechien', 231: 'Slowakei', 232: 'Österreich',
  262: 'Deutschland', 293: 'Slowenien', 295: 'Liechtenstein', 2320: 'OE TAC', 2323: 'Niederösterreich',
  2325: 'Oberösterreich',
};
/** English short names for the radio when the app runs in English. */
const NAMES_EN: Record<number, string | Partial<Record<Net, string>>> = {
  1: { bm: 'Local (BM 1)', plus: 'Worldwide' }, 2: { bm: 'Cluster', plus: 'Europe' },
  8: 'Regional', 9: 'Local', 10: 'Worldwide German', 13: 'Worldwide English', 20: 'DL OE HB9', 91: 'Worldwide', 92: 'Europe',
  110: 'TAC German', 920: 'DL OE HB9', 9990: 'Echo test', 4000: 'Disconnect',
  216: 'Hungary', 219: 'Croatia', 222: 'Italy', 228: 'Switzerland', 230: 'Czechia', 231: 'Slovakia', 232: 'Austria',
  262: 'Germany', 293: 'Slovenia', 295: 'Liechtenstein', 2320: 'OE TAC', 2323: 'Lower Austria', 2325: 'Upper Austria',
};

export const isPrivate = (id: number) => id === ECHO_TG;

/** Name for the radio; among the chosen networks DMR+ wins if BrandMeister is not chosen. */
export function tgName(id: number, nets: Net[], custom?: Record<number, string>): string {
  const own = custom?.[id];
  if (own) return own.slice(0, 16);
  const n = (i18n.lang === 'en' ? NAMES_EN : NAMES)[id];
  const g = byId.get(id);
  const net: Net = nets.includes('bm') && (g?.bm != null || !g) ? 'bm' : 'plus';
  const fixed = typeof n === 'string' ? n : n?.[net];
  return (fixed || g?.[net] || g?.bm || g?.plus || `TG ${id}`).slice(0, 16);
}

/** Does the group exist in one of the chosen networks? */
export const inNets = (g: CatalogGroup, nets: Net[]) => nets.some((n) => g[n] != null);

// Neighbouring countries (MCC) of each country in the wizard
const NEIGHBORS: Record<string, number[]> = {
  AUT: [262, 228, 222, 293, 231, 216, 230, 295],
  DEU: [232, 228, 230, 260, 208, 204, 206, 238, 270],
  CHE: [232, 262, 222, 208, 295],
  SVN: [232, 222, 219, 216],
  HRV: [293, 216, 220, 218, 222],
  SVK: [230, 232, 216, 260, 255],
  HUN: [232, 231, 219, 293, 226, 220, 255],
};
const DACH = new Set(['AUT', 'DEU', 'CHE']);

/**
 * Suggestion in the order the groups should have in the radio: local, own country and its
 * regions, DACH, neighbours, Europe, worldwide, echo test. Only groups that exist in the chosen networks.
 */
export function suggestTalkgroups(region: string, national: number, nets: Net[]): number[] {
  const has = (id: number) => { const g = byId.get(id); return !!g && inNets(g, nets); };
  const bm = nets.includes('bm'), plus = nets.includes('plus');
  const regional = CATALOG.filter((g) => String(g.id).length === 4 && String(g.id).startsWith(String(national)) && inNets(g, nets)).map((g) => g.id);
  const ids = [
    DISCONNECT_TG, 9, national, ...regional,
    ...(DACH.has(region) ? [...(bm ? [920] : []), ...(plus ? [20] : [])] : []),
    ...(NEIGHBORS[region] ?? []),
    ...(bm ? [92] : []), ...(plus ? [2] : []),
    ...(bm ? [91] : []), ...(plus ? [1] : []),
    ...(bm ? [ECHO_TG] : []),
  ];
  return [...new Set(ids)].filter((id) => id === national || has(id));
}

/** Talk groups of the configuration from the selection in the wizard (order is kept). */
export function talkgroupList(ids: number[], nets: Net[], custom?: Record<number, string>): TalkGroup[] {
  return [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0 && id <= 16777215)
    .map((id) => ({ id, name: tgName(id, nets, custom), kind: isPrivate(id) ? 'private' : 'group' }));
}

/** Groups that are only called, not listened to (not in the RX group list). */
export const isControl = (id: number) => id === DISCONNECT_TG || isPrivate(id);

// Regional group for the TS2 channel of a repeater: state (AT, NUTS 2; DE, NUTS 1)
const REGIONAL_TG: Record<string, number> = {
  AT13: 2321, AT32: 2322, AT12: 2323, AT11: 2324, AT31: 2325, AT22: 2326, AT33: 2327, AT21: 2328, AT34: 2329,
  DE1: 2627, DE2: 2628, DE3: 2621, DE4: 2621, DE5: 2623, DE6: 2622, DE7: 2626, DE8: 2620, DE9: 2623, DEA: 2624,
  DEB: 2625, DEC: 2625, DED: 2629, DEE: 2620, DEF: 2622, DEG: 2629,
};

/** Talk group for TS2 of a repeater: region (from NUTS or the OE call sign district), otherwise 9 (local/reflector). */
export function regionalTalkgroup(e: { nuts?: string; call?: string }): number {
  const n = e.nuts ?? '';
  const byNuts = REGIONAL_TG[n] ?? REGIONAL_TG[n.slice(0, 3)];
  if (byNuts) return byNuts;
  const oe = /^OE([1-9])/.exec(e.call ?? '');
  return oe ? 2320 + Number(oe[1]) : 9;
}

/** Maximum number of groups in an RX group list (0x100 bytes, 4 each). */
export const RX_GROUP_MAX = 64;

// ---------- Hotspot ----------

export interface HotspotPreset { mhz: number; label: string }

/** Simplex frequencies for hotspots on 70 cm according to the band plan. */
const IARU_GATEWAYS = [433.95, 433.9625, 433.975, 433.9875, 434.0125, 434.025, 434.0375, 434.05];

export function hotspotPresets(region: string): HotspotPreset[] {
  const own: HotspotPreset[] = region === 'AUT' ? [{ mhz: 432.6, label: tr('ÖVSV-Bandplan: Digital Voice Hotspots', 'ÖVSV band plan: digital voice hotspots') }] : [];
  const iaru = IARU_GATEWAYS.map((mhz) => ({ mhz, label: tr('IARU R1: Simplex-Internet-Gateways', 'IARU R1: simplex internet gateways') }));
  return [...own, ...iaru];
}

/** Duplex as seen by the radio: rx = hotspot transmits, tx = hotspot receives. */
export interface HotspotPair { rxMHz: number; txMHz: number; label: string }

/**
 * Duplex pairs from the eight IARU gateway frequencies: 1+5, 2+6, 3+7, 4+8 (62.5 kHz apart, the pairs do not
 * overlap). The hotspot transmits on the lower and receives on the upper frequency.
 */
export function hotspotPairs(): HotspotPair[] {
  return [0, 1, 2, 3].map((k) => ({ rxMHz: IARU_GATEWAYS[k], txMHz: IARU_GATEWAYS[k + 4], label: tr(`IARU-Paar ${k + 1}`, `IARU pair ${k + 1}`) }));
}

export const HOTSPOT_BAND = { fromMHz: 430, toMHz: 440 };
