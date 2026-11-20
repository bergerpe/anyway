import type { LatLon } from '../geo';

export interface Band { name: string; fromMHz: number; toMHz: number }

export interface Region {
  id: string; // ISO 3166-1 alpha-3, wie in den Repeater-Daten
  name: string;
  prefix: string; // typisches Rufzeichen-Präfix, nur zur Anzeige
  /** Amateurfunkbänder, auf denen das D890UV senden darf (2 m, 70 cm). IARU Region 1. */
  txBands: Band[];
  aprsMHz: number;
  /** Nationale BrandMeister-Sprechgruppe (MCC). */
  dmrNationalTg: number;
  center: LatLon;
}

const R1_BANDS: Band[] = [
  { name: '2 m', fromMHz: 144.0, toMHz: 146.0 },
  { name: '70 cm', fromMHz: 430.0, toMHz: 440.0 },
];

const r = (id: string, name: string, prefix: string, tg: number, lat: number, lon: number): Region => ({
  id, name, prefix, txBands: R1_BANDS, aprsMHz: 144.8, dmrNationalTg: tg, center: { lat, lon },
});

export const REGIONS: Region[] = [
  r('AUT', 'Österreich', 'OE', 232, 47.6, 13.8),
  r('DEU', 'Deutschland', 'DL', 262, 51.2, 10.4),
  r('CHE', 'Schweiz / Liechtenstein', 'HB9', 228, 46.8, 8.2),
  r('SVN', 'Slowenien', 'S5', 293, 46.1, 14.8),
  r('HRV', 'Kroatien', '9A', 219, 45.1, 15.2),
  r('SVK', 'Slowakei', 'OM', 231, 48.7, 19.7),
  r('HUN', 'Ungarn', 'HA', 216, 47.2, 19.5),
];

export const regionById = (id: string) => REGIONS.find((x) => x.id === id);

/** Rufzeichen-Präfix → Region (für einen sinnvollen Vorschlag im Assistenten). */
export function guessRegion(callsign: string): Region | undefined {
  const c = callsign.trim().toUpperCase();
  const table: [RegExp, string][] = [
    [/^OE/, 'AUT'], [/^D[A-R]/, 'DEU'], [/^HB/, 'CHE'], [/^S5/, 'SVN'],
    [/^9A/, 'HRV'], [/^OM/, 'SVK'], [/^(HA|HG)/, 'HUN'],
  ];
  return regionById(table.find(([re]) => re.test(c))?.[1] ?? '');
}

export const inBands = (mhz: number, bands: Band[]) => bands.some((b) => mhz >= b.fromMHz && mhz <= b.toMHz);
