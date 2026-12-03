// Laden der Daten aus dem Datenlauf (tools/build_data.py → public/data).
import { tr } from '../i18n.svelte';

export interface RepeaterEntry {
  call?: string;
  name?: string;
  place?: string;
  state?: string;
  cc3?: string;
  band?: string;
  rx: number; // Empfangsfrequenz des Funkgeräts
  tx: number; // Sendefrequenz des Funkgeräts
  bw?: number;
  ctcssTx?: number;
  ctcssRx?: number;
  dcsTx?: number;
  dcsRx?: number;
  fm?: boolean;
  dmr?: boolean;
  /** Fester Platz im Block der Region (tools/channel_slots.py): FM 0–59, DMR 0–39 */
  slot?: { fm?: number; dmr?: number };
  c4fm?: boolean;
  dstar?: boolean;
  cc?: number;
  dmrId?: number;
  lat?: number;
  lon?: number;
  loc?: string;
  asl?: number;
  note?: string;
  src?: string;
  /** Region (NUTS-Code, tools/assign_regions.py) */
  nuts?: string;
}

export interface SourceInfo {
  source_name?: string;
  source_provider?: string;
  source_license?: string;
  source_url?: string;
}

export interface DataIndex {
  generated: string;
  countries: Record<string, { file: string; count: number }>;
  sources: Record<string, SourceInfo>;
  failed: string[];
  regions?: { file: string; source: string; license: string; url: string };
}

/** Region (NUTS) mit Mittelpunkt, Ersatzradius und Nachbarländern (ISO 3166-1 alpha-3) */
export interface NutsRegion {
  name: string; country: string; lat: number; lon: number; radiusKm: number; borders: string[]; repeaters: number;
  /** Kreise (≤ 65 km), die die Fläche der Region überdecken – für GPS-Roaming (tools/assign_regions.py) */
  circles?: { lat: number; lon: number; radiusKm: number }[];
  /** Rasterpunkte [Breite, Länge] etwa alle 10 km in der Region – für die GPS-Roaming-Planung (src/lib/gpsroaming.ts) */
  points?: [number, number][];
  /** Fester Kanalblock je Heimatland (ISO 3166-1 alpha-3): Kanäle Block·100 … Block·100+99 */
  blocks?: Record<string, number>;
}

const base = `${import.meta.env.BASE_URL}data/`;

async function getJson<T>(file: string): Promise<T> {
  const r = await fetch(base + file);
  if (!r.ok) throw new Error(tr(`Daten nicht gefunden: ${file} (${r.status})`, `Data not found: ${file} (${r.status})`));
  return r.json() as Promise<T>;
}

export const loadIndex = () => getJson<DataIndex>('index.json');
export const loadCommon = () => getJson<RepeaterEntry[]>('channels-common.json');

export async function loadRepeaters(index: DataIndex, countries: string[]): Promise<RepeaterEntry[]> {
  const files = countries.map((c) => index.countries[c]?.file).filter((f): f is string => !!f);
  return (await Promise.all(files.map((f) => getJson<RepeaterEntry[]>(f)))).flat();
}

export const loadRegions = async (index: DataIndex): Promise<Record<string, NutsRegion>> =>
  index.regions ? getJson<Record<string, NutsRegion>>(index.regions.file) : {};

export type RegionMapData = { regions: Record<string, number[][][]>; countries: Record<string, number[][][]> };
/** Umrisse für die Regionskarte (nur bei Bedarf geladen, ~100 KB) */
export const loadRegionMap = () => getJson<RegionMapData>('regions-map.json');
