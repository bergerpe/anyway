export interface LatLon { lat: number; lon: number }

/** Maidenhead-Locator (4, 6 oder 8 Stellen) → Mittelpunkt des Feldes. */
export function locatorToLatLon(loc: string): LatLon | null {
  const s = loc.trim().toUpperCase();
  if (!/^[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2})?)?$/.test(s)) return null;
  let lon = (s.charCodeAt(0) - 65) * 20 - 180;
  let lat = (s.charCodeAt(1) - 65) * 10 - 90;
  lon += Number(s[2]) * 2;
  lat += Number(s[3]);
  let w = 2, h = 1;
  if (s.length >= 6) {
    w = 2 / 24; h = 1 / 24;
    lon += (s.charCodeAt(4) - 65) * w;
    lat += (s.charCodeAt(5) - 65) * h;
  }
  if (s.length === 8) {
    w /= 10; h /= 10;
    lon += Number(s[6]) * w;
    lat += Number(s[7]) * h;
  }
  return { lat: lat + h / 2, lon: lon + w / 2 };
}

/** Koordinaten → 6-stelliger Locator. */
export function latLonToLocator({ lat, lon }: LatLon): string {
  const x = lon + 180, y = lat + 90;
  const A = (n: number) => String.fromCharCode(65 + n);
  return (
    A(Math.floor(x / 20)) + A(Math.floor(y / 10)) +
    Math.floor((x % 20) / 2) + Math.floor(y % 10) +
    A(Math.floor((x % 2) * 12)).toLowerCase() + A(Math.floor((y % 1) * 24)).toLowerCase()
  );
}

/** Großkreisentfernung in km. */
export function distanceKm(a: LatLon, b: LatLon): number {
  return haversineKm(a.lat, a.lon, b.lat, b.lon);
}

/** Wie distanceKm, mit Zahlen statt Objekten – für Schleifen über viele Punkte (GPS-Roaming). */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
