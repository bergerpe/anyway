<script lang="ts">
  // Satellites: write current orbital data (CelesTrak) and frequencies of the FM satellites to the radio.
  import { FM_SATELLITES, SAT_SLOTS, SAT_TABLE, TLE_ATTRIBUTION, TLE_SOURCE, applySatellites, parseTle, tleEpoch, type Tle } from '../d890/satellite';
  import { SETTINGS } from '../d890/settings';
  import { SLOT, planRegions, usedRegions } from '../d890/configwrite';
  import { startTableWrite } from '../d890/writejob.svelte';
  import { radio } from '../radio/connection.svelte';
  import WriteStatus from './WriteStatus.svelte';
  import { i18n, tr } from '../i18n.svelte';

  const KEY = 'anyway.satellites.v1';
  type State = { selected: number[]; txPower: number; squelch: number; aosLimit: number };
  const defaults = (): State => ({ selected: FM_SATELLITES.map((s) => s.catalog), txPower: 2, squelch: 0, aosLimit: 10 });
  let st = $state<State>((() => {
    try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return defaults(); }
  })());
  $effect(() => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* ignore */ } });

  // Keep loaded orbital data in the browser, so that it stays usable after a page change or restart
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
      if (!res.ok) throw new Error(tr(`CelesTrak antwortet mit ${res.status}`, `CelesTrak responds with ${res.status}`));
      const text = await res.text();
      tles = parseTle(text);
      loadedAt = new Date();
      try { localStorage.setItem(TLE_KEY, JSON.stringify({ text, loadedAt: loadedAt.toISOString() })); } catch { /* for this session only */ }
    } catch (e) { error = tr(`Bahndaten nicht geladen: ${(e as Error).message}`, `Orbital data not loaded: ${(e as Error).message}`); }
    loading = false;
  }

  const chosen = $derived(FM_SATELLITES.filter((s) => st.selected.includes(s.catalog)));
  const missing = $derived(tles ? chosen.filter((s) => !tles!.has(s.catalog)) : []);
  const locale = $derived(i18n.lang === 'en' ? 'en-GB' : 'de-AT');
  const fmtDate = (d: Date) => d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const POWER = ['Lo', 'Mi', 'Hi', 'Turbo'];
  // Why the button is disabled – visible instead of only as a tooltip
  const blocked = $derived(
    !tles ? tr('Zuerst oben „Bahndaten laden“.', 'First click "Load orbital data" above.')
    : !chosen.some((s) => tles!.has(s.catalog)) ? tr('Kein ausgewählter Satellit hat Bahndaten.', 'No selected satellite has orbital data.')
    : radio.state !== 'connected' ? tr('Zuerst oben rechts mit dem Funkgerät verbinden.', 'First connect to the radio at the top right.')
    : radio.busy ? tr('Ein Lese- oder Schreibvorgang läuft noch.', 'A read or write is still running.') : '');

  async function write() {
    if (!tles) return;
    const t = tles;
    const sats = chosen.filter((s) => t.has(s.catalog)).map((info) => ({ info, tle: t.get(info.catalog)! }));
    const snap = $state.snapshot(st);
    if (!confirm(tr(`${sats.length} Satelliten mit aktuellen Bahndaten ins Funkgerät schreiben?\n\nDie bisherige Satellitenliste im Gerät `
      + 'wird ersetzt; dazu Sendeleistung, Rauschsperre und Mindesthöhe für Satelliten. Vorher wird der bisherige Stand als '
      + 'Rückgängig-Datei gespeichert. Danach startet das Funkgerät neu.',
      `Write ${sats.length} satellites with current orbital data to the radio?\n\nThe satellite list in the radio is replaced, `
      + 'together with transmit power, squelch and minimum elevation for satellites. The previous state is saved as an undo '
      + 'file first. The radio restarts afterwards.'))) return;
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

<h2>{tr('Satelliten', 'Satellites')}</h2>
<p class="hint">{tr('Für die Überflugvorhersage im Gerät (Menü → Satellite): aktuelle Bahndaten und Frequenzen der FM-Satelliten. Bahndaten veralten – vor einer Satellitensitzung neu laden und schreiben. Als Standort nimmt das Gerät GPS oder die feste APRS-Position (Assistent).',
  'For the pass prediction in the radio (Menu → Satellite): current orbital data and frequencies of the FM satellites. Orbital data ages – load and write again before a satellite session. As its location, the radio uses GPS or the fixed APRS position (wizard).')}</p>

<section class="card">
  <div class="row">
    <button onclick={load} disabled={loading}>{loading ? tr('Lade …', 'Loading …') : tles ? tr('Bahndaten neu laden', 'Reload orbital data') : tr('Bahndaten laden', 'Load orbital data')}</button>
    <span class="hint">{#if loadedAt}{tr('Geladen am', 'Loaded on')} {loadedAt.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })} · {/if}<a href={TLE_ATTRIBUTION.href} target="_blank" rel="noopener">{TLE_ATTRIBUTION.text}</a>, {tr('kostenlos, nur auf Knopfdruck', 'free, only on request')}</span>
  </div>
  {#if error}<p class="note error">{error}</p>{/if}
  {#if tles && ageDays > 3}<p class="note">{tr(`Die Bahndaten sind ${Math.floor(ageDays)} Tage alt – für genaue Überflugzeiten neu laden.`, `The orbital data is ${Math.floor(ageDays)} days old – reload for accurate pass times.`)}</p>{/if}
  <div class="wide">
  <table>
    <thead><tr><th></th><th>{tr('Satellit', 'Satellite')}</th><th class="num">Uplink</th><th class="num">Downlink</th><th>{tr('Subton', 'Subtone')}</th><th>{tr('Bahndaten vom', 'Orbital data from')}</th></tr></thead>
    <tbody>
      {#each FM_SATELLITES as s (s.catalog)}
        {@const t = tles?.get(s.catalog)}
        <tr>
          <td><input type="checkbox" bind:group={st.selected} value={s.catalog} aria-label={s.name} /></td>
          <td class="mono">{s.name}</td>
          <td class="num mono">{s.uplinkMHz.toFixed(3)}</td>
          <td class="num mono">{s.downlinkMHz.toFixed(3)}</td>
          <td>{s.tone67 ? '67 Hz' : ''}</td>
          <td>{t ? fmtDate(tleEpoch(t)) : tles ? tr('nicht in der Liste', 'not in the list') : '–'}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  </div>
  {#if chosen.length > SAT_SLOTS}<p class="note">{tr(`Das Gerät hat ${SAT_SLOTS} Plätze.`, `The radio has ${SAT_SLOTS} slots.`)}</p>{/if}
  {#if missing.length}<p class="note">{tr('Ohne Bahndaten, werden ausgelassen', 'Without orbital data, will be skipped')}: {missing.map((s) => s.name).join(', ')}.</p>{/if}
  <p class="hint">{tr('Ob ein Satellit gerade sendet, ändert sich – aktuelle Lage bei AMSAT. Uplink = Senden, Downlink = Empfangen.', 'Whether a satellite is currently active changes – see AMSAT for the current status. Uplink = transmit, downlink = receive.')}</p>
</section>

<section class="card">
  <h3>{tr('Satellitenbetrieb', 'Satellite operation')}</h3>
  <div class="grid">
    <label class="field"><span>{tr('Sendeleistung', 'Transmit power')}</span>
      <select bind:value={st.txPower}>{#each POWER as p, i (i)}<option value={i}>{p}</option>{/each}</select></label>
    <label class="field"><span>{tr('Rauschsperre', 'Squelch')}</span>
      <select bind:value={st.squelch}><option value={0}>{tr('aus', 'off')}</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>{tr('Mindesthöhe über Horizont', 'Minimum elevation above horizon')}</span>
      <select bind:value={st.aosLimit}>{#each Array.from({ length: 31 }, (_, i) => i) as v (v)}<option value={v}>{v}°</option>{/each}</select></label>
  </div>
  <p class="hint">{tr('Rauschsperre aus: Satellitensignale sind schwach (Programming Guide). Mindesthöhe: erst ab dieser Höhe gilt ein Überflug.', 'Squelch off: satellite signals are weak (programming guide). Minimum elevation: a pass counts only from this elevation.')}</p>
</section>

<div class="row">
  <button class="primary" disabled={!!blocked} onclick={write}>{tr('Ins Funkgerät schreiben', 'Write to radio')}</button>
  {#if blocked}<span class="hint">{blocked}</span>{/if}
</div>
<WriteStatus kind="satellites" what={tr('die Satellitendaten', 'the satellite data')} done={tr('Die Satellitendaten stehen vollständig im Funkgerät.', 'The satellite data is completely in the radio.')} />

<style>
  .row { display: flex; gap: 0.8rem; align-items: center; margin: 0.6rem 0; flex-wrap: wrap; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: 0.4rem 1.2rem; }
  .card + .card { margin-top: 1rem; }
  table { margin-top: 0.6rem; }
  h3 { margin-top: 0; }
</style>
