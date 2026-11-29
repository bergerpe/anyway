// GPS-Roaming-Liste für den AT-D890UV planen.
// Am Gerät bestätigt (Runde 27–30): Das Gerät geht die Liste von oben durch, der erste Kreis, in dem es steht, gilt –
// auch wenn ein späterer Kreis kleiner ist oder sein Mittelpunkt näher liegt. Liegt es in keinem Kreis, bleibt die Zone.
// Darum wird die Liste der Reihe nach aufgebaut (gierige Entscheidungsliste): Jeder neue Eintrag ordnet möglichst viele
// noch offene Rasterpunkte richtig zu und möglichst wenige falsch; Punkte, die ein früherer Eintrag schon erfasst, zählen
// nicht mehr. Rasterpunkte je Region kommen aus tools/assign_regions.py (etwa alle 10 km).

export interface RoamingTarget { zoneId: string; points: [number, number][]; home: boolean }
export interface RoamingEntry { zoneId: string; lat: number; lon: number; radiusKm: number }

export const GPS_ROAMING_MAX = 32;
const RADII = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65]; // Gerät: Meter als u16, also höchstens 65 km
const WRONG = 2; // ein falsch zugeordneter Punkt wiegt doppelt: falsche Zone ist schlimmer als keine Änderung
const EXTRA_WEIGHT = 0.25; // Punkte in Regionen außerhalb des eigenen Landes zählen weniger
const EXTRA_REACH_KM = 80; // … und nur in Grenznähe
const MAX_POINTS = 1800; // Rechenzeit im Browser (Abstände n²)

const RAD = Math.PI / 180;
function km(a: number, b: number, c: number, d: number): number {
  const s = Math.sin((c - a) * RAD / 2) ** 2 + Math.cos(a * RAD) * Math.cos(c * RAD) * Math.sin((d - b) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

export function planGpsRoaming(targets: RoamingTarget[], max = GPS_ROAMING_MAX): { entries: RoamingEntry[]; homeShare: number } {
  type P = { lat: number; lon: number; zone: number; w: number; home: boolean };
  const home = targets.flatMap((t) => (t.home ? t.points : []));
  let pts: P[] = [];
  targets.forEach((t, zone) => {
    for (const [lat, lon] of t.points) {
      if (!t.home && !home.some(([y, x]) => Math.abs(y - lat) < 1 && km(lat, lon, y, x) <= EXTRA_REACH_KM)) continue;
      pts.push({ lat, lon, zone, w: t.home ? 1 : EXTRA_WEIGHT, home: t.home });
    }
  });
  if (pts.length > MAX_POINTS) { const k = pts.length / MAX_POINTS; pts = Array.from({ length: MAX_POINTS }, (_, i) => pts[Math.floor(i * k)]); }
  const n = pts.length;
  const D = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) D[i * n + j] = D[j * n + i] = km(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon);
  const open = new Uint8Array(n).fill(1);
  const chosen: { i: number; r: number }[] = [];
  const gain = new Float64Array(RADII.length);
  while (chosen.length < max) {
    let best: { g: number; i: number; r: number } | null = null;
    for (let i = 0; i < n; i++) {
      gain.fill(0);
      const z = pts[i].zone;
      for (let j = 0; j < n; j++) {
        if (!open[j]) continue;
        const d = D[i * n + j];
        if (d > RADII[RADII.length - 1]) continue;
        const v = pts[j].zone === z ? pts[j].w : -WRONG * pts[j].w;
        for (let r = RADII.length - 1; r >= 0 && d <= RADII[r]; r--) gain[r] += v;
      }
      for (let r = 0; r < RADII.length; r++) if (!best || gain[r] > best.g + 1e-9) best = { g: gain[r], i, r: RADII[r] };
    }
    if (!best || best.g <= 0) break;
    chosen.push({ i: best.i, r: best.r });
    for (let j = 0; j < n; j++) if (D[best.i * n + j] <= best.r) open[j] = 0;
  }
  // Anteil der Punkte im eigenen Land, die die fertige Liste richtig zuordnet
  let ok = 0, all = 0;
  for (let j = 0; j < n; j++) {
    if (!pts[j].home) continue;
    all++;
    const hit = chosen.find((c) => D[c.i * n + j] <= c.r);
    if (hit && pts[hit.i].zone === pts[j].zone) ok++;
  }
  return {
    entries: chosen.map(({ i, r }) => ({ zoneId: targets[pts[i].zone].zoneId, lat: pts[i].lat, lon: pts[i].lon, radiusKm: r })),
    homeShare: all ? ok / all : 0,
  };
}
