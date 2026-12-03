// Kontaktliste von radioid.net (https://radioid.net/database/dumps).
//
// Regeln laut https://radioid.net/data-access-guide (Stand 2026-11-23, docs/contacts.md):
// - Ein API-Token darf nicht in ein Browser-Paket oder öffentliches Repo. Anyway enthält deshalb keinen
//   Token und ruft radioid.net nicht selbst ab (ginge ohnehin nicht: keine CORS-Kopfzeilen).
// - Weitergabe der Daten nur mit Vereinbarung: Anyway liefert keine Liste mit, der Benutzer lädt
//   `user.csv` (~17 MB, ~320 000 Einträge) selbst herunter und wählt sie aus. Danach geht alles offline.
// - Quelle nennen: RADIOID_ATTRIBUTION mit Link zu radioid.net.
// - Seitenweises Abfragen der API statt Dump ist nicht erlaubt; „zuletzt gehört“ gibt es im Dump nicht.
//
// Spalten: RADIO_ID,CALLSIGN,FIRST_NAME,LAST_NAME,CITY,STATE,COUNTRY (Felder können leer sein).
// NXDN-IDs stehen getrennt in nxdn.csv und dürfen DMR-IDs mit gleicher Nummer nicht überschreiben.

import type { LatLon } from '../geo';
import { contactsSize } from '../d890/contacts';
import { countryDistanceKm } from './countries';
import { tr } from '../i18n.svelte';

export const RADIOID_CSV_URL = 'https://radioid.net/static/user.csv';
export const RADIOID_DUMPS_URL = 'https://radioid.net/database/dumps';
export const RADIOID_ATTRIBUTION = { text: 'Callsign data from RadioID.net', url: 'https://radioid.net/' };

export interface RadioIdUser {
  id: number;
  callsign: string;
  name: string;
  city: string;
  state: string;
  country: string;
}

/**
 * Weltregionen nach der ersten Ziffer der DMR-ID. Sie folgt dem ITU-Ländercode (MCC), den die
 * DMR-ID voranstellt. Das ist verlässlicher als die Ländernamen, die in der Liste uneinheitlich sind
 * („Turkiye“/„Türkiye“, „Aland Islands“/„Aaland Islands“).
 */
export const REGIONS = [
  { key: 'eu', name: 'Europa', digits: ['2'] },
  { key: 'na', name: 'Nordamerika und Karibik', digits: ['1', '3'] },
  { key: 'as', name: 'Asien und Naher Osten', digits: ['4'] },
  { key: 'oc', name: 'Ozeanien und Südostasien', digits: ['5'] },
  { key: 'af', name: 'Afrika', digits: ['6'] },
  { key: 'sa', name: 'Südamerika', digits: ['7'] },
] as const;
export type RegionKey = (typeof REGIONS)[number]['key'];

export function regionOf(id: number): RegionKey | null {
  const d = String(id)[0];
  return REGIONS.find((r) => (r.digits as readonly string[]).includes(d))?.key ?? null;
}

/** Eine CSV-Zeile mit Anführungszeichen-Feldern zerlegen. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

export function parseRadioIdCsv(text: string): RadioIdUser[] {
  const lines = text.split(/\r?\n/);
  const head = splitCsv(lines[0] ?? '').map((h) => h.trim().toUpperCase());
  const col = (n: string) => head.indexOf(n);
  const c = { id: col('RADIO_ID'), call: col('CALLSIGN'), first: col('FIRST_NAME'), last: col('LAST_NAME'), city: col('CITY'), state: col('STATE'), country: col('COUNTRY') };
  if (c.id < 0 || c.call < 0) throw new Error(tr('Das ist keine user.csv von radioid.net (Spalten RADIO_ID und CALLSIGN fehlen).', 'This is not a user.csv from radioid.net (columns RADIO_ID and CALLSIGN are missing).'));
  const seen = new Set<number>();
  const users: RadioIdUser[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const f = splitCsv(lines[i]);
    const id = Number(f[c.id]);
    // gültige DMR-IDs: 1 … 16 776 415 (24 Bit, darüber reserviert)
    if (!Number.isInteger(id) || id < 1 || id > 16776415 || seen.has(id)) continue;
    seen.add(id);
    const get = (k: number) => (k >= 0 ? (f[k] ?? '').trim() : '');
    users.push({
      id,
      callsign: get(c.call).toUpperCase(),
      name: [get(c.first), get(c.last)].filter(Boolean).join(' '),
      city: get(c.city),
      state: get(c.state),
      country: get(c.country),
    });
  }
  return users;
}

export interface ContactFilter {
  regions?: RegionKey[];
  countries?: string[]; // zusätzlich einzelne Länder, z. B. Nachbarländer außerhalb der Region
  prefixes?: string[]; // Rufzeichen-Präfixe, z. B. ['OE', 'DL']
}

/** Auswahl nach Region, Land oder Rufzeichen-Präfix (ODER-verknüpft), nach ID sortiert. */
export function selectContacts(users: RadioIdUser[], f: ContactFilter): RadioIdUser[] {
  const regions = new Set(f.regions ?? []);
  const countries = new Set((f.countries ?? []).map((c) => c.toLowerCase()));
  const prefixes = (f.prefixes ?? []).map((p) => p.toUpperCase()).filter(Boolean);
  return users
    .filter((u) => {
      const r = regionOf(u.id);
      return (r && regions.has(r)) || countries.has(u.country.toLowerCase()) || prefixes.some((p) => u.callsign.startsWith(p));
    })
    .sort((a, b) => a.id - b.id);
}

/** Länder mit Anzahl, für die Auswahlliste. */
export function countryCounts(users: RadioIdUser[]): { country: string; region: RegionKey | null; count: number }[] {
  const m = new Map<string, { country: string; region: RegionKey | null; count: number }>();
  for (const u of users) {
    const e = m.get(u.country) ?? { country: u.country, region: regionOf(u.id), count: 0 };
    e.count++;
    m.set(u.country, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

export interface CountryChoice {
  country: string;
  region: RegionKey | null;
  count: number;
  bytes: number; // Speicherbedarf im Gerät (Index + Datensätze)
  km: number | null; // Entfernung vom Standort, null = Lage unbekannt
  own: boolean;
}

/** Land des eigenen Rufzeichens laut Liste (z. B. „OE2PDR“ → „Austria“). */
export function ownCountry(users: RadioIdUser[], callsign: string): string | null {
  const c = callsign.trim().toUpperCase().split('/')[0];
  return (c && users.find((u) => u.callsign === c)?.country) || null;
}

/** Länder mit Anzahl und Größe; eigenes Land zuerst, dann nach Entfernung, unbekannte Lage zuletzt. */
export function countriesByDistance(users: RadioIdUser[], from: LatLon | null, own: string | null = null): CountryChoice[] {
  const m = new Map<string, RadioIdUser[]>();
  for (const u of users) (m.get(u.country) ?? m.set(u.country, []).get(u.country)!).push(u);
  const list = [...m].map(([country, us]): CountryChoice => ({
    country,
    region: regionOf(us[0].id),
    count: us.length,
    bytes: contactsSize(us),
    km: from ? countryDistanceKm(country, from) : null,
    own: country === own,
  }));
  const rank = (c: CountryChoice) => (c.own ? -1 : c.km ?? Infinity);
  return list.sort((a, b) => rank(a) - rank(b) || b.count - a.count);
}

/**
 * Die nächstgelegenen Länder, bis die Grenze erreicht ist (Anzahl und/oder Bytes).
 * Ein Land, das nicht mehr ganz passt, wird übersprungen (z. B. Deutschland bei 10 000 ab Salzburg);
 * kleinere, weiter entfernte Länder können noch dazukommen. Bis `maxKm` (Standard 3000 km).
 */
export function nearestCountries(choices: CountryChoice[], limit: { contacts?: number; bytes?: number; maxKm?: number }): string[] {
  const out: string[] = [];
  let n = 0, b = 0;
  const maxKm = limit.maxKm ?? 3000;
  for (const c of choices) {
    if (!c.own && (c.km == null || c.km > maxKm)) break;
    if ((limit.contacts != null && n + c.count > limit.contacts) || (limit.bytes != null && b + c.bytes > limit.bytes)) continue;
    out.push(c.country);
    n += c.count;
    b += c.bytes;
  }
  return out;
}
