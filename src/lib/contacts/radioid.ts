// Kontaktliste von radioid.net (https://radioid.net/database/dumps).
//
// radioid.net erlaubt keinen direkten Abruf aus dem Browser (keine CORS-Kopfzeilen, Browser-Prüfung vor
// der Dump-Seite). Die App verlinkt deshalb die Datei `user.csv` (~17 MB, ~320 000 Einträge);
// der Benutzer lädt sie herunter und wählt sie aus. Danach geht alles offline.
//
// Spalten: RADIO_ID,CALLSIGN,FIRST_NAME,LAST_NAME,CITY,STATE,COUNTRY

export const RADIOID_CSV_URL = 'https://radioid.net/static/user.csv';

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
  if (c.id < 0 || c.call < 0) throw new Error('Das ist keine user.csv von radioid.net (Spalten RADIO_ID und CALLSIGN fehlen).');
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
