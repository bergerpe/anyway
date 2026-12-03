// Adresse → Koordinaten über Nominatim (OpenStreetMap). Kostenlos, ohne Schlüssel.
// Nutzungsregeln (operations.osmfoundation.org/policies/nominatim): höchstens eine Anfrage pro Sekunde, keine
// Autovervollständigung (nur auf Knopfdruck), Quelle „© OpenStreetMap-Mitwirkende“ anzeigen. Gesendet wird nur
// der eingegebene Suchtext.
import { tr } from './i18n.svelte';

export interface Place { name: string; lat: number; lon: number }

export const GEOCODE_ATTRIBUTION = { text: '© OpenStreetMap-Mitwirkende', href: 'https://www.openstreetmap.org/copyright' };

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
let last = 0;

export async function geocode(query: string, fetcher: typeof fetch = fetch): Promise<Place[]> {
  const q = query.trim();
  if (!q) return [];
  const wait = last + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const url = `${ENDPOINT}?${new URLSearchParams({ q, format: 'jsonv2', limit: '5', 'accept-language': 'de' })}`;
  const res = await fetcher(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(tr(`Ortssuche fehlgeschlagen (${res.status})`, `Place search failed (${res.status})`));
  const list = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return list.map((p) => ({ name: p.display_name, lat: Number(p.lat), lon: Number(p.lon) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}
