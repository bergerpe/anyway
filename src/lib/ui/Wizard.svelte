<script lang="ts">
  import { buildConfig, defaultAnswers, resolvePosition, selectRepeaters, LIMITS, type WizardAnswers } from '../planner';
  import { REGIONS, guessRegion, regionById } from '../model/regions';
  import { latLonToLocator, locatorToLatLon } from '../geo';
  import { data, ensureData } from '../data/store.svelte';
  import { radio } from '../radio/connection.svelte';
  import { SLOT, applyConfig, planRegions, tablesFor, usedRegions } from '../d890/configwrite';
  import { startTableWrite, writeBusy } from '../d890/writejob.svelte';
  import WriteStatus from './WriteStatus.svelte';

  const STORAGE_KEY = 'anyway.wizard.v1';
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  let a = $state<WizardAnswers>(saved ? { ...defaultAnswers(), ...JSON.parse(saved) } : defaultAnswers());
  $effect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(a)));

  const steps = ['Willkommen', 'Über dich', 'Standort', 'Betriebsarten', 'Zusatzfunktionen', 'Repeater', 'Ergebnis'] as const;
  let step = $state(0);

  $effect(() => { void ensureData(); });

  // Region aus dem Rufzeichen vorschlagen, solange der Nutzer sie nicht selbst geändert hat
  let regionTouched = $state(false);
  function onCallsign() {
    const r = guessRegion(a.callsign);
    if (r && !regionTouched) a.region = r.id;
  }

  let locatorInput = $state(a.locator ?? '');
  const locatorValid = $derived(!locatorInput || !!locatorToLatLon(locatorInput));
  function applyLocator() {
    if (locatorValid) { a.locator = locatorInput.trim() || undefined; a.position = undefined; }
  }

  let geoError = $state<string | null>(null);
  function useGps() {
    geoError = null;
    navigator.geolocation.getCurrentPosition(
      (p) => {
        a.position = { lat: p.coords.latitude, lon: p.coords.longitude };
        a.locator = latLonToLocator(a.position);
        locatorInput = a.locator;
      },
      (e) => (geoError = `Standort nicht verfügbar: ${e.message}`),
      { enableHighAccuracy: false, timeout: 15000 },
    );
  }

  const candidates = $derived(selectRepeaters(a, data.repeaters));
  const config = $derived(step === steps.length - 1 ? buildConfig(a, candidates, data.common) : null);
  const position = $derived(resolvePosition(a));

  const canNext = $derived.by(() => {
    if (step === 1) return /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{1,4}$/i.test(a.callsign.trim());
    if (step === 2) return locatorValid;
    if (step === 3) return a.modes.fm || a.modes.dmr || a.modes.nxdn;
    return true;
  });

  const WRITE_ENABLED = true; // Runde 13: am Gerät bestätigt (Ursache von „Program Error“ in Runde 11 behoben)
  let writeNotes = $state<string[]>([]);
  async function writeToRadio() {
    if (!config) return;
    const cfg = $state.snapshot(config);
    const n = cfg.channels.length;
    if (!confirm(`${n} Kanäle in ${cfg.zones.length} Zonen ins Funkgerät schreiben?\n\n` +
      'Alle bisherigen Kanäle, Zonen und Scanlisten im Gerät werden ersetzt (je Zone eine Scanliste). ' +
      'Sprechgruppen werden ergänzt' +
      (cfg.aprs ? `; APRS wird auf ${cfg.aprs.callsign}-${cfg.aprs.ssid} eingestellt (Bake aus GPS, alle ${cfg.aprs.beaconIntervalS / 60} Minuten)` : '') +
      '; Einstellungen, Kontakte und alles andere bleiben.\n\n' +
      'Vorher wird der bisherige Stand als Rückgängig-Datei gespeichert. Danach startet das Funkgerät neu.')) return;
    await startTableWrite('config', tablesFor(cfg), SLOT,
      (old) => { const plan = applyConfig(old, cfg); writeNotes = plan.notes; return planRegions(plan.tables, old); },
      (old) => [...old].flatMap(([a, d]) => usedRegions(a, d)),
      'd890uv-kanaele-vorher');
  }

  function download() {
    if (!config) return;
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: `anyway-${config.owner.callsign || 'config'}.json` }).click();
    URL.revokeObjectURL(url);
  }

  const modeLabel = (e: { fm?: boolean; dmr?: boolean }) => [e.fm && 'FM', e.dmr && 'DMR'].filter(Boolean).join(' + ');
</script>

<ol class="progress" aria-label="Schritte">
  {#each steps as s, i (s)}
    <li class:done={i < step} class:current={i === step}>
      <button disabled={i > step} onclick={() => (step = i)} aria-current={i === step ? 'step' : undefined}><b>{String(i + 1).padStart(2, '0')}</b> {s}</button>
    </li>
  {/each}
</ol>

<section class="card">
  {#if step === 0}
    <h2>Willkommen</h2>
    <p>In wenigen Schritten entsteht eine Grundkonfiguration für dein AT-D890UV: Repeater in deiner Nähe, Simplexkanäle,
      auf Wunsch APRS und PMR zum Mithören – sortiert in übersichtliche Zonen.</p>
    <p>Du kannst ohne Funkgerät planen. Bevor später etwas ins Gerät geschrieben wird, sichert Anyway immer zuerst
      den kompletten Inhalt.</p>
    <p class="note">Frühe Entwicklungsversion: Das Schreiben ins Funkgerät ist noch nicht freigeschaltet. Die fertige
      Konfiguration kannst du schon ansehen und speichern.</p>

  {:else if step === 1}
    <h2>Über dich</h2>
    <label class="field">
      <span>Rufzeichen</span>
      <input type="text" bind:value={a.callsign} oninput={onCallsign} placeholder="z. B. OE2ABC" autocomplete="off"
             style="text-transform: uppercase; max-width: 14em" />
      <span class="hint">Erscheint im Display und wird für APRS verwendet.</span>
    </label>
    <label class="field">
      <span>DMR-ID <span class="hint">(optional)</span></span>
      <input type="number" bind:value={a.dmrId} placeholder="z. B. 2321234" style="max-width: 14em" />
      <span class="hint">Nur für DMR nötig. Noch keine? Kostenlos beantragen bei
        <a href="https://radioid.net" target="_blank" rel="noopener">radioid.net</a>.</span>
    </label>

  {:else if step === 2}
    <h2>Wo nutzt du das Funkgerät?</h2>
    <label class="field">
      <span>Land</span>
      <select bind:value={a.region} onchange={() => (regionTouched = true)} style="max-width: 20em">
        {#each REGIONS as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
      </select>
      <span class="hint">Bestimmt Bandplan, Repeaterlisten und die nationale DMR-Sprechgruppe.</span>
    </label>
    <label class="field">
      <span>Standort als Locator</span>
      <div class="row">
        <input type="text" bind:value={locatorInput} onchange={applyLocator} placeholder="z. B. JN67NT" style="max-width: 10em" />
        <button onclick={useGps}>Standort ermitteln</button>
      </div>
      {#if !locatorValid}<span class="note">Kein gültiger Locator (z. B. JN67 oder JN67NT).</span>{/if}
      {#if geoError}<span class="note">{geoError}</span>{/if}
      <span class="hint">
        {#if a.locator}Repeater werden um {a.locator.toUpperCase()} gesucht.
        {:else}Ohne Angabe wird die Mitte von {regionById(a.region)?.name} verwendet.{/if}
      </span>
    </label>

  {:else if step === 3}
    <h2>Welche Betriebsarten möchtest du nutzen?</h2>
    <label class="choice"><input type="checkbox" bind:checked={a.modes.fm} />
      <span><strong>Analog FM</strong>Der Klassiker: einfach, überall verbreitet. Ideal für den Einstieg.</span></label>
    <label class="choice"><input type="checkbox" bind:checked={a.modes.dmr} />
      <span><strong>DMR</strong>Digital, mit Sprechgruppen bis weltweit. Braucht eine DMR-ID.</span></label>
    <label class="choice"><input type="checkbox" bind:checked={a.modes.nxdn} />
      <span><strong>NXDN</strong>Digital, in Europa noch wenig verbreitet. Kanäle werden noch nicht automatisch angelegt.</span></label>

  {:else if step === 4}
    <h2>Zusatzfunktionen</h2>
    <label class="choice"><input type="checkbox" bind:checked={a.features.simplex} />
      <span><strong>Simplexkanäle</strong>Direktverbindung ohne Repeater, inkl. Anruffrequenzen 145,500 und 433,500 MHz.</span></label>
    <label class="choice"><input type="checkbox" bind:checked={a.features.aprs} />
      <span><strong>APRS</strong>Eigene Position auf 144,800 MHz aussenden (z. B. auf aprs.fi sichtbar). Schaltet GPS mit ein.</span></label>
    <label class="choice"><input type="checkbox" bind:checked={a.features.gps} />
      <span><strong>GPS</strong>Position, Uhrzeit, Entfernung zu Repeatern.</span></label>
    <label class="choice"><input type="checkbox" bind:checked={a.features.bluetooth} />
      <span><strong>Bluetooth</strong>Für Headsets oder die Programmierung per App.</span></label>
    <label class="choice"><input type="checkbox" bind:checked={a.features.pmr} />
      <span><strong>PMR446 mithören</strong>Die 16 Jedermannfunk-Kanäle – nur Empfang, Senden ist damit nicht erlaubt.</span></label>

  {:else if step === 5}
    <h2>Repeater</h2>
    {#if data.loading}<p>Repeaterlisten werden geladen …</p>{/if}
    {#if data.error}<p class="note">Repeaterlisten konnten nicht geladen werden: {data.error}</p>{/if}
    <div class="row wrap">
      <label class="field"><span>Umkreis: {a.radiusKm} km</span>
        <input type="range" min="10" max="300" step="10" bind:value={a.radiusKm} /></label>
      <label class="field"><span>Höchstens</span>
        <input type="number" min="1" max={LIMITS.channels} bind:value={a.maxRepeaters} style="width: 6em" /></label>
      <label class="field"><span>Kanalname</span>
        <select bind:value={a.naming}>
          <option value="call+name">Rufzeichen + Standort</option>
          <option value="call">Rufzeichen</option>
          <option value="name">Standort</option>
        </select></label>
    </div>
    <p class="hint">{candidates.length} Repeater gefunden{position ? ` um ${latLonToLocator(position).toUpperCase()}` : ''}.</p>
    {#if candidates.length}
      <div class="scroll">
        <table>
          <thead><tr><th>Rufzeichen</th><th>Standort</th><th>Art</th><th class="num">RX MHz</th><th class="num">Ablage</th><th>Ton / CC</th><th class="num">km</th></tr></thead>
          <tbody>
            {#each candidates as { entry: e, distanceKm } (e.call + String(e.rx))}
              <tr>
                <td class="mono">{e.call}</td>
                <td>{e.name ?? e.place ?? ''}</td>
                <td>{modeLabel(e)}</td>
                <td class="num mono">{e.rx.toFixed(4)}</td>
                <td class="num mono">{(e.tx - e.rx).toFixed(1)}</td>
                <td>{e.ctcssTx ? `${e.ctcssTx} Hz` : ''}{e.dmr ? `${e.ctcssTx ? ' · ' : ''}CC ${e.cc ?? '?'}` : ''}</td>
                <td class="num">{Math.round(distanceKm)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}

  {:else if config}
    <h2>Deine Konfiguration</h2>
    <p>{[
      `${config.channels.length} Kanäle in ${config.zones.length} Zonen`,
      config.talkgroups.length && `${config.talkgroups.length} DMR-Sprechgruppen`,
      config.aprs && `APRS als ${config.aprs.callsign}-${config.aprs.ssid}`,
    ].filter(Boolean).join(', ')}.</p>
    {#each config.notes as n (n)}<p class="note">{n}</p>{/each}
    {#each config.zones as z (z.id)}
      <details>
        <summary><strong>{z.name}</strong> <span class="hint">({z.channelIds.length} Kanäle)</span></summary>
        <ul class="channels">
          {#each z.channelIds as cid (cid)}
            {@const c = config.channels.find((x) => x.id === cid)!}
            <li><span class="mono">{c.name.padEnd(16, ' ')}</span>
              <span class="hint mono">{c.rxMHz.toFixed(4)}{c.txMHz == null ? ' RX' : c.txMHz !== c.rxMHz ? ` ${(c.txMHz - c.rxMHz > 0 ? '+' : '')}${(c.txMHz - c.rxMHz).toFixed(1)}` : ''}</span></li>
          {/each}
        </ul>
      </details>
    {/each}
    <div class="row" style="margin-top: 1rem">
      <button onclick={download}>Konfiguration speichern (.json)</button>
      <button class="primary" disabled={!WRITE_ENABLED || radio.state !== 'connected' || writeBusy()}
              title={!WRITE_ENABLED ? 'Noch gesperrt: Der erste Test am Gerät brachte eine Fehlermeldung, die Ursache wird gesucht.' : radio.state !== 'connected' ? 'Zuerst oben mit dem Funkgerät verbinden' : ''} onclick={writeToRadio}>
        Ins Funkgerät schreiben
      </button>
    </div>
    {#each writeNotes as n (n)}<p class="note">{n}</p>{/each}
    <WriteStatus kind="config" what="Kanäle und Zonen" done="Kanäle und Zonen stehen vollständig im Funkgerät." />
  {/if}
</section>

<div class="nav">
  <button onclick={() => step--} disabled={step === 0}>Zurück</button>
  {#if step < steps.length - 1}
    <button class="primary" onclick={() => step++} disabled={!canNext}>Weiter</button>
  {/if}
</div>

<style>
  .progress { display: flex; flex-wrap: wrap; list-style: none; padding: 0; margin: 0 0 1.25rem; border-bottom: 1px solid var(--border); }
  .progress button { font-size: 0.85em; padding: 0.5em 0.85em; border: 0; border-bottom: 2px solid transparent;
                     border-radius: 0; background: none; color: var(--muted); margin-bottom: -1px; }
  .progress button:disabled { opacity: 0.5; }
  .progress b { color: var(--off); font-weight: 600; }
  .progress li.done button { color: var(--text); }
  .progress li.done b { color: var(--ok); }
  .progress li.current button { color: var(--accent); border-bottom-color: var(--accent-line); font-weight: 600; }
  .progress li.current b { color: var(--accent); }
  .nav { display: flex; justify-content: space-between; margin-top: 1rem; }
  .row { display: flex; gap: 0.6rem; align-items: center; }
  .row.wrap { flex-wrap: wrap; gap: 1.5rem; align-items: flex-end; }
  .scroll { max-height: 26rem; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius); }
  .scroll thead th { position: sticky; top: 0; background: var(--panel); }
  .channels { list-style: none; padding-left: 1rem; columns: 2; }
  .channels .mono { white-space: pre; }
  details { margin: 0.3rem 0; border: 1px solid var(--border); border-radius: var(--radius); padding: 0.45rem 0.8rem; }
  details[open] summary { margin-bottom: 0.4rem; }
  summary { cursor: pointer; }
  summary::marker { color: var(--accent-line); }
</style>
