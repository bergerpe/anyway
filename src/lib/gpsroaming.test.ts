import { describe, it, expect } from 'vitest';
import { GPS_ROAMING_MAX, planGpsRoaming } from './gpsroaming';
import { distanceKm } from './geo';

// Rectangle of grid points about every 10 km
const grid = (lat0: number, lat1: number, lon0: number, lon1: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let y = lat0; y <= lat1; y += 0.09) for (let x = lon0; x <= lon1; x += 0.13) out.push([y, x]);
  return out;
};
// like the radio: the first matching entry applies
const pick = (entries: { zoneId: string; lat: number; lon: number; radiusKm: number }[], lat: number, lon: number) =>
  entries.find((e) => distanceKm({ lat, lon }, e) <= e.radiusKm)?.zoneId;

describe('GPS-Roaming-Liste', () => {
  const west = grid(47, 48, 12, 13), ost = grid(47, 48, 13.05, 14.5), nachbar = grid(48.05, 49, 12, 14.5);
  const targets = [{ zoneId: 'w', points: west, home: true }, { zoneId: 'o', points: ost, home: true }, { zoneId: 'n', points: nachbar, home: false }];
  const plan = planGpsRoaming(targets);

  it('höchstens 32 Einträge, Radius 10–65 km', () => {
    expect(plan.entries.length).toBeGreaterThan(2);
    expect(plan.entries.length).toBeLessThanOrEqual(GPS_ROAMING_MAX);
    expect(plan.entries.every((e) => e.radiusKm >= 10 && e.radiusKm <= 65)).toBe(true);
  });

  it('ordnet im eigenen Land fast überall die richtige Zone zu (erster Treffer gilt) und selten falsch', () => {
    let ok = 0, wrong = 0;
    for (const [zone, pts] of [['w', west], ['o', ost]] as const) for (const [y, x] of pts) {
      const z = pick(plan.entries, y, x);
      if (z === zone) ok++; else if (z) wrong++;
    }
    const n = west.length + ost.length;
    expect(ok / n).toBeGreaterThan(0.85);
    expect(wrong / n).toBeLessThan(0.08);
    expect(plan.homeShare).toBeGreaterThan(0.85);
  });

  it('hält sich an eine kleinere Obergrenze und verteilt auf mehrere Zonen', () => {
    const one = planGpsRoaming(targets, 3);
    expect(one.entries).toHaveLength(3);
    expect(new Set(one.entries.map((e) => e.zoneId)).size).toBeGreaterThan(1);
  });
});
