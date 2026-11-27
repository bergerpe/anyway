<script lang="ts">
  // Satelliten: aktuelle Bahndaten (CelesTrak) und Frequenzen der FM-Satelliten ins Funkgerät schreiben.
  import { FM_SATELLITES, SAT_SLOTS, SAT_TABLE, TLE_ATTRIBUTION, TLE_SOURCE, applySatellites, parseTle, tleEpoch, type Tle } from '../d890/satellite';
  import { SETTINGS } from '../d890/settings';
  import { SLOT, planRegions, usedRegions } from '../d890/configwrite';
  import { startTableWrite, writeBusy } from '../d890/writejob.svelte';
  import { radio } from '../radio/connection.svelte';
  import WriteStatus from './WriteStatus.svelte';

  const KEY = 'anyway.satellites.v1';
  type State = { selected: number[]; txPower: number; squelch: number; aosLimit: number };
  const defaults = (): State => ({ selected: FM_SATELLITES.map((s) => s.catalog), txPower: 2, squelch: 0, aosLimit: 10 });
  let st = $state<State>((() => {
    try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return defaults(); }
  })());
  $effect(() => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* egal */ } });

  // Geladene Bahndaten im Browser behalten, damit sie nach Seitenwechsel oder Neustart weiter nutzbar sind
  const TLE_KEY = 'anyway.tle.v1';
  const stored = (() => {
    try { return JSON.parse(localStorage.getItem(TLE_KEY) ?? 'null') as { text: string; loadedAt: string } | null; } catch { return null; }
  })();
  let tles = $state<Map<number, Tle> | null>(stored ? parseTle(stored.text) : null);
  let loadedAt = $state<Date | null>(stored ? new Date(stored.loadedAt) : null);
  const ageDays = $derived(loadedAt ? (Date.now() - loadedAt.getTime()) / 86400e3 : 0);
  let loading = $state(false);
  let error = $state<string | null>(null);
  async function load() {
    loading = true; error = null;
    try {
      const res = await fetch(TLE_SOURCE);
      if (!res.ok) throw new Error(`CelesTrak antwortet mit ${res.status}`);
      const text = await res.text();
      tles = parseTle(text);
      loadedAt = new Date();
      try { localStorage.setItem(TLE_KEY, JSON.stringify({ text, loadedAt: loadedAt.toISOString() })); } catch { /* nur für diese Sitzung */ }
    } catch (e) { error = `Bahndaten nicht geladen: ${(e as Error).message}`; }
    loading = false;
  }

  const chosen = $derived(FM_SATELLITES.filter((s) => st.selected.includes(s.catalog)));
  const missing = $derived(tles ? chosen.filter((s) => !tles!.has(s.catalog)) : []);
  const fmtDate = (d: Date) => d.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const POWER = ['Lo', 'Mi', 'Hi', 'Turbo'];
  // Warum der Knopf gesperrt ist – sichtbar statt nur als Tooltip
  const blocked = $derived(
    !tles ? 'Zuerst oben „Bahndaten laden“.'
    : !chosen.some((s) => tles!.has(s.catalog)) ? 'Kein ausgewählter Satellit hat Bahndaten.'
    : radio.state !== 'connected' ? 'Zuerst oben rechts mit dem Funkgerät verbinden.'
    : writeBusy() ? 'Ein Schreib- oder Prüfvorgang läuft noch.' : '');

  async function write() {
    if (!tles) return;
    const t = tles;
    const sats = chosen.filter((s) => t.has(s.catalog)).map((info) => ({ info, tle: t.get(info.catalog)! }));
    const snap = $state.snapshot(st);
    if (!confirm(`${sats.length} Satelliten mit aktuellen Bahndaten ins Funkgerät schreiben?\n\nDie bisherige Satellitenliste im Gerät `
      + 'wird ersetzt; dazu Sendeleistung, Rauschsperre und Mindesthöhe für Satelliten. Vorher wird der bisherige Stand als '
      + 'Rückgängig-Datei gespeichert. Danach startet das Funkgerät neu.')) return;
    await startTableWrite('satellites', [SETTINGS, SAT_TABLE], SLOT,
      (old) => {
        const s = old.get(SETTINGS)!.slice();
        s[0x14f] = snap.txPower; s[0x150] = snap.squelch; s[0x151] = snap.aosLimit;
        return planRegions(new Map([[SETTINGS, s], [SAT_TABLE, applySatellites(old.get(SAT_TABLE)!, sats)]]), old);
      },
      (old) => [...old].flatMap(([a, t]) => usedRegions(a, t)),
      'd890uv-satelliten-vorher');
  }
</script>

<h2>Satelliten</h2>
<p class="hint">Für die Überflugvorhersage im Gerät (Menü → Satellite): aktuelle Bahndaten und Frequenzen der FM-Satelliten.
  Bahndaten veralten – vor einer Satellitensitzung neu laden und schreiben. Als Standort nimmt das Gerät GPS oder die feste
  APRS-Position (Assistent).</p>

<section class="card">
  <div class="row">
    <button onclick={load} disabled={loading}>{loading ? 'Lade …' : tles ? 'Bahndaten neu laden' : 'Bahndaten laden'}</button>
    <span class="hint">{#if loadedAt}Geladen am {loadedAt.toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' })} · {/if}<a href={TLE_ATTRIBUTION.href} target="_blank" rel="noopener">{TLE_ATTRIBUTION.text}</a>, kostenlos, nur auf Knopfdruck</span>
  </div>
  {#if error}<p class="note error">{error}</p>{/if}
  {#if tles && ageDays > 3}<p class="note">Die Bahndaten sind {Math.floor(ageDays)} Tage alt – für genaue Überflugzeiten neu laden.</p>{/if}
  <table>
    <thead><tr><th></th><th>Satellit</th><th class="num">Uplink</th><th class="num">Downlink</th><th>Subton</th><th>Bahndaten vom</th></tr></thead>
    <tbody>
      {#each FM_SATELLITES as s (s.catalog)}
        {@const t = tles?.get(s.catalog)}
        <tr>
          <td><input type="checkbox" bind:group={st.selected} value={s.catalog} aria-label={s.name} /></td>
          <td class="mono">{s.name}</td>
          <td class="num mono">{s.uplinkMHz.toFixed(3)}</td>
          <td class="num mono">{s.downlinkMHz.toFixed(3)}</td>
          <td>{s.tone67 ? '67 Hz' : ''}</td>
          <td>{t ? fmtDate(tleEpoch(t)) : tles ? 'nicht in der Liste' : '–'}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if chosen.length > SAT_SLOTS}<p class="note">Das Gerät hat {SAT_SLOTS} Plätze.</p>{/if}
  {#if missing.length}<p class="note">Ohne Bahndaten, werden ausgelassen: {missing.map((s) => s.name).join(', ')}.</p>{/if}
  <p class="hint">Ob ein Satellit gerade sendet, ändert sich – aktuelle Lage bei AMSAT. Uplink = Senden, Downlink = Empfangen.</p>
</section>

<section class="card">
  <h3>Satellitenbetrieb</h3>
  <div class="grid">
    <label class="field"><span>Sendeleistung</span>
      <select bind:value={st.txPower}>{#each POWER as p, i (i)}<option value={i}>{p}</option>{/each}</select></label>
    <label class="field"><span>Rauschsperre</span>
      <select bind:value={st.squelch}><option value={0}>aus</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>Mindesthöhe über Horizont</span>
      <select bind:value={st.aosLimit}>{#each Array.from({ length: 31 }, (_, i) => i) as v (v)}<option value={v}>{v}°</option>{/each}</select></label>
  </div>
  <p class="hint">Rauschsperre aus: Satellitensignale sind schwach (Programming Guide). Mindesthöhe: erst ab dieser Höhe gilt ein Überflug.</p>
</section>

<div class="row">
  <button class="primary" disabled={!!blocked} onclick={write}>Ins Funkgerät schreiben</button>
  {#if blocked}<span class="hint">{blocked}</span>{/if}
</div>
<WriteStatus kind="satellites" what="die Satellitendaten" done="Die Satellitendaten stehen vollständig im Funkgerät." />

<style>
  .row { display: flex; gap: 0.8rem; align-items: center; margin: 0.6rem 0; flex-wrap: wrap; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: 0.4rem 1.2rem; }
  .card + .card { margin-top: 1rem; }
  table { margin-top: 0.6rem; }
  h3 { margin-top: 0; }
</style>
