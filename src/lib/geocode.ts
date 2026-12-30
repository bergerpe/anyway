// Address → coordinates via Nominatim (OpenStreetMap). Free, without a key.
// Usage policy (operations.osmfoundation.org/policies/nominatim): at most one request per second, no
// autocompletion (only on a button press), show the source "© OpenStreetMap contributors". Only the
// search text entered is sent.
import { i18n, tr } from './i18n.svelte';

export interface Place { name: string; lat: number; lon: number }

export const GEOCODE_ATTRIBUTION = { get text() { return tr('© OpenStreetMap-Mitwirkende', '© OpenStreetMap contributors'); }, href: 'https://www.openstreetmap.org/copyright' };

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
let last = 0;

export async function geocode(query: string, fetcher: typeof fetch = fetch): Promise<Place[]> {
  const q = query.trim();
  if (!q) return [];
  const wait = last + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const url = `${ENDPOINT}?${new URLSearchParams({ q, format: 'jsonv2', limit: '5', 'accept-language': i18n.lang })}`;
  const res = await fetcher(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(tr(`Ortssuche fehlgeschlagen (${res.status})`, `Place search failed (${res.status})`));
  const list = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return list.map((p) => ({ name: p.display_name, lat: Number(p.lat), lon: Number(p.lon) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}
