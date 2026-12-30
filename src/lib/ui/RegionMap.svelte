<script lang="ts">
  import { tr } from '../i18n.svelte';
  // Plain selection map of the regions (SVG, without tiles or third-party services). The own country is always included,
  // regions of neighbouring countries are toggled by clicking. Outlines: tools/assign_regions.py (Eurostat GISCO).
  import type { NutsRegion } from '../data/repeaters';

  type Rings = number[][][];
  let { map, regions, home, selected, ontoggle, lockHome = true }: {
    map: { regions: Record<string, Rings>; countries: Record<string, Rings> };
    regions: Record<string, NutsRegion>;
    home: string; // ISO 3166-1 alpha-3
    selected: Set<string>;
    ontoggle: (code: string) => void;
    /** false: the regions of the own country can be picked too (memory regions of radios with a repeater list) */
    lockHome?: boolean;
  } = $props();

  let hover = $state<string | null>(null);

  // Flat projection around the middle latitude – accurate enough for Central Europe
  const shown = $derived(Object.keys(map.regions).filter((c) => regions[c]));
  const box = $derived.by(() => {
    const pts = shown.flatMap((c) => map.regions[c].flat());
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { x0: Math.min(...xs) - 0.4, x1: Math.max(...xs) + 0.4, y0: Math.min(...ys) - 0.3, y1: Math.max(...ys) + 0.3 };
  });
  const k = $derived(Math.cos((((box.y0 + box.y1) / 2) * Math.PI) / 180));
  const W = 1000;
  const scale = $derived(W / ((box.x1 - box.x0) * k));
  const H = $derived((box.y1 - box.y0) * scale);
  const path = (rings: Rings) =>
    rings.map((r) => 'M' + r.map(([x, y]) => `${((x - box.x0) * k * scale).toFixed(1)},${((box.y1 - y) * scale).toFixed(1)}`).join('L') + 'Z').join('');

  const isHome = (c: string) => lockHome && regions[c]?.country === home;
  const info = $derived(hover ? regions[hover] : null);
</script>

<div class="mapbox">
  <svg viewBox="0 0 {W} {H.toFixed(0)}" role="group" aria-label={tr('Regionen auswählen', 'Select regions')}>
    {#each Object.entries(map.countries) as [iso, rings] (iso)}
      <path class="land" class:home={iso === home} d={path(rings)} />
    {/each}
    {#each shown as c (c)}
      {#if isHome(c)}
        <path class="region home" role="img" aria-label={`${regions[c].name}, ${tr('eigenes Land', 'own country')}`} d={path(map.regions[c])} onpointerenter={() => (hover = c)} onpointerleave={() => (hover = null)}>
          <title>{regions[c].name} – {tr('immer dabei', 'always included')}</title>
        </path>
      {:else}
        <path class="region pick" class:on={selected.has(c)} d={path(map.regions[c])} role="checkbox" tabindex="0"
              aria-checked={selected.has(c)} aria-label={regions[c].name}
              onclick={() => ontoggle(c)} onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), ontoggle(c))}
              onpointerenter={() => (hover = c)} onpointerleave={() => (hover = null)}>
          <title>{regions[c].name}</title>
        </path>
      {/if}
    {/each}
    <!-- National borders always visible, above the regions and without mouse events -->
    {#each Object.entries(map.countries) as [iso, rings] (iso)}
      <path class="border" d={path(rings)} />
    {/each}
  </svg>
  <div class="info">
    {#if info && hover}
      <strong>{info.name}</strong> · {info.repeaters} {tr('Repeater', 'repeaters')} · {isHome(hover) ? tr('eigenes Land, immer dabei', 'own country, always included') : selected.has(hover) ? tr('ausgewählt – Klick entfernt', 'selected – click removes') : tr('Klick wählt aus', 'click selects')}
    {:else}
      <span class="legend"><i class="sw home"></i>{tr('eigenes Land', 'own country')} <i class="sw on"></i>{tr('ausgewählt', 'selected')} <i class="sw pick"></i>{tr('wählbar', 'selectable')} <i class="sw land"></i>{tr('keine Daten', 'no data')}</span>
    {/if}
  </div>
</div>

<style>
  .mapbox { border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg); padding: 0.5rem; }
  svg { width: 100%; height: auto; display: block; max-height: 30rem; }
  path { stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .land { fill: var(--panel); stroke: var(--border); stroke-width: 1; }
  .region { stroke: var(--bg); stroke-width: 1.2; }
  .border { fill: none; stroke: var(--muted); stroke-width: 1.3; pointer-events: none; }
  .region.home { fill: var(--accent-line); opacity: 0.85; }
  .region.pick { fill: var(--border); cursor: pointer; transition: fill 0.12s; }
  .region.pick:focus { outline: none; }
  .region.pick:hover { fill: var(--off); }
  .region.pick:focus-visible { stroke: var(--text); stroke-width: 2; }
  .region.pick.on { fill: color-mix(in srgb, var(--accent-line) 38%, var(--bg)); stroke: var(--accent-line); stroke-width: 1.5; }
  .region.pick.on:hover { fill: color-mix(in srgb, var(--accent-line) 55%, var(--bg)); }
  .info { font-size: 0.85em; color: var(--muted); min-height: 1.5em; padding: 0.3rem 0.2rem 0; }
  .info strong { color: var(--text); }
  .legend { display: inline-flex; gap: 0.35rem 0.8rem; align-items: center; flex-wrap: wrap; }
  .sw { display: inline-block; width: 0.8rem; height: 0.8rem; border-radius: 2px; margin-right: 0.25rem; vertical-align: -0.1rem; }
  .sw.home { background: var(--accent-line); }
  .sw.on { background: color-mix(in srgb, var(--accent-line) 38%, var(--bg)); border: 1.5px solid var(--accent-line); }
  .sw.pick { background: var(--border); }
  .sw.land { background: var(--panel); border: 1px solid var(--border); }
</style>
