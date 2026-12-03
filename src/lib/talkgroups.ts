// DMR-Sprechgruppen: Katalog (tools/talkgroups.py), Vorschlag je Land, Namen fürs Funkgerät; Hotspot-Frequenzen.
import catalog from './data/talkgroups.json';
import type { TalkGroup } from './model/config';
import { i18n, tr } from './i18n.svelte';

export type Net = 'bm' | 'plus';
export const NETS: Record<Net, string> = { bm: 'BrandMeister', plus: 'DMR+' };
export const NET_SOURCES: Record<Net, { text: string; href: string }> = {
  bm: { text: 'BrandMeister', href: 'https://brandmeister.network' },
  plus: { get text() { return tr('DMR+ IPSC2 des ÖVSV', 'DMR+ IPSC2 of the ÖVSV'); }, href: 'https://ipsc2.oevsv.at' },
};

/** Eintrag im Katalog: Name je Netz (dieselbe Nummer kann je Netz etwas anderes sein), Zeitschlitz im DMR+-Netz. */
export interface CatalogGroup { id: number; bm?: string; plus?: string; ts?: number[] }

/** Echo-Test (BrandMeister „Parrot“): privater Ruf, steht nicht in der Gruppenliste der API. */
export const ECHO_TG = 9990;
/** Trennen (BrandMeister: dynamische Gruppen lösen; DMR+: Reflektor trennen) – gehört ganz nach oben. */
export const DISCONNECT_TG = 4000;
const EXTRA: CatalogGroup[] = [{ id: ECHO_TG, bm: 'Echo-Test' }, { id: DISCONNECT_TG, bm: 'Disconnect', plus: 'Unlink' }];

export const CATALOG: CatalogGroup[] = [...(catalog.groups as CatalogGroup[]), ...EXTRA].sort((a, b) => a.id - b.id);
const byId = new Map(CATALOG.map((g) => [g.id, g]));
export const catalogGroup = (id: number) => byId.get(id);

/** Deutsche Kurznamen (höchstens 16 Zeichen, so viel zeigt das Gerät). Je Netz, wo es sich unterscheidet. */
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

/** Name fürs Funkgerät; bei gewählten Netzen gewinnt DMR+, wenn BrandMeister nicht gewählt ist. */
export function tgName(id: number, nets: Net[], custom?: Record<number, string>): string {
  const own = custom?.[id];
  if (own) return own.slice(0, 16);
  const n = (i18n.lang === 'en' ? NAMES_EN : NAMES)[id];
  const g = byId.get(id);
  const net: Net = nets.includes('bm') && (g?.bm != null || !g) ? 'bm' : 'plus';
  const fixed = typeof n === 'string' ? n : n?.[net];
  return (fixed || g?.[net] || g?.bm || g?.plus || `TG ${id}`).slice(0, 16);
}

/** Gibt es die Gruppe in einem der gewählten Netze? */
export const inNets = (g: CatalogGroup, nets: Net[]) => nets.some((n) => g[n] != null);

// Nachbarländer (MCC) je Land im Assistenten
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
 * Vorschlag in der Reihenfolge, in der die Gruppen im Funkgerät stehen sollen: Lokal, eigenes Land und seine
 * Regionen, DACH, Nachbarländer, Europa, Weltweit, Echo-Test. Nur Gruppen, die es in den gewählten Netzen gibt.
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

/** Sprechgruppen der Konfiguration aus der Auswahl im Assistenten (Reihenfolge bleibt). */
export function talkgroupList(ids: number[], nets: Net[], custom?: Record<number, string>): TalkGroup[] {
  return [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0 && id <= 16777215)
    .map((id) => ({ id, name: tgName(id, nets, custom), kind: isPrivate(id) ? 'private' : 'group' }));
}

/** Gruppen, die man nicht hören, sondern nur anrufen will (nicht in die RX-Gruppenliste). */
export const isControl = (id: number) => id === DISCONNECT_TG || isPrivate(id);

// Regionale Gruppe für den TS2-Kanal eines Repeaters: Bundesland (AT, NUTS 2) bzw. Land (DE, NUTS 1)
const REGIONAL_TG: Record<string, number> = {
  AT13: 2321, AT32: 2322, AT12: 2323, AT11: 2324, AT31: 2325, AT22: 2326, AT33: 2327, AT21: 2328, AT34: 2329,
  DE1: 2627, DE2: 2628, DE3: 2621, DE4: 2621, DE5: 2623, DE6: 2622, DE7: 2626, DE8: 2620, DE9: 2623, DEA: 2624,
  DEB: 2625, DEC: 2625, DED: 2629, DEE: 2620, DEF: 2622, DEG: 2629,
};

/** Sprechgruppe für TS2 eines Repeaters: Region (aus NUTS oder OE-Rufzeichenbezirk), sonst 9 (Lokal/Reflektor). */
export function regionalTalkgroup(e: { nuts?: string; call?: string }): number {
  const n = e.nuts ?? '';
  const byNuts = REGIONAL_TG[n] ?? REGIONAL_TG[n.slice(0, 3)];
  if (byNuts) return byNuts;
  const oe = /^OE([1-9])/.exec(e.call ?? '');
  return oe ? 2320 + Number(oe[1]) : 9;
}

/** Höchstens so viele Gruppen fasst eine RX-Gruppenliste (0x100 Bytes zu je 4). */
export const RX_GROUP_MAX = 64;

// ---------- Hotspot ----------

export interface HotspotPreset { mhz: number; label: string }

/** Simplex-Frequenzen für Hotspots auf 70 cm nach Bandplan. */
const IARU_GATEWAYS = [433.95, 433.9625, 433.975, 433.9875, 434.0125, 434.025, 434.0375, 434.05];

export function hotspotPresets(region: string): HotspotPreset[] {
  const own: HotspotPreset[] = region === 'AUT' ? [{ mhz: 432.6, label: tr('ÖVSV-Bandplan: Digital Voice Hotspots', 'ÖVSV band plan: digital voice hotspots') }] : [];
  const iaru = IARU_GATEWAYS.map((mhz) => ({ mhz, label: tr('IARU R1: Simplex-Internet-Gateways', 'IARU R1: simplex internet gateways') }));
  return [...own, ...iaru];
}

/** Duplex aus Sicht des Funkgeräts: rx = Hotspot sendet, tx = Hotspot empfängt. */
export interface HotspotPair { rxMHz: number; txMHz: number; label: string }

/**
 * Duplex-Paare aus den acht IARU-Gateway-Frequenzen: 1+5, 2+6, 3+7, 4+8 (je 62,5 kHz Abstand, die Paare greifen
 * nicht ineinander). Der Hotspot sendet auf der unteren und empfängt auf der oberen Frequenz.
 */
export function hotspotPairs(): HotspotPair[] {
  return [0, 1, 2, 3].map((k) => ({ rxMHz: IARU_GATEWAYS[k], txMHz: IARU_GATEWAYS[k + 4], label: tr(`IARU-Paar ${k + 1}`, `IARU pair ${k + 1}`) }));
}

export const HOTSPOT_BAND = { fromMHz: 430, toMHz: 440 };
