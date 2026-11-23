<script lang="ts">
  import {
    RADIOID_ATTRIBUTION, RADIOID_CSV_URL, RADIOID_DUMPS_URL, REGIONS,
    countriesByDistance, nearestCountries, ownCountry, parseRadioIdCsv,
    type RadioIdUser, type RegionKey,
  } from '../contacts/radioid';
  import { clearList, loadList, saveList } from '../contacts/store';
  import { contactsSize, contactsToCpsCsv } from '../d890/contacts';
  import { defaultAnswers, resolvePosition, type WizardAnswers } from '../planner';
  import { latLonToLocator, locatorToLatLon } from '../geo';
  import { radio, disconnect } from '../radio/connection.svelte';
  import { checkRegions, contactRegions, readRegions, verifyRegions, writeRegions } from '../d890/write';
  import { serializeBackup, type Region } from '../d890/backup';
  import { writeJob } from '../d890/writejob.svelte';

  // Rufzeichen und Standort aus dem Assistenten
  const wizard: WizardAnswers = (() => {
    try { return { ...defaultAnswers(), ...JSON.parse(localStorage.getItem('anyway.wizard.v1') ?? '{}') }; }
    catch { return defaultAnswers(); }
  })();

  const SEL_KEY = 'anyway.contacts.v1';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SEL_KEY) ?? 'null'); } catch { return null; } })();
  let selected = $state<Set<string>>(new Set(saved?.countries ?? []));
  let limit = $state<number>(saved?.limit ?? 50000);
  let prefixes = $state<string>(saved?.prefixes ?? '');
  let locator = $state<string>(saved?.locator ?? '');
  $effect(() => {
    try { localStorage.setItem(SEL_KEY, JSON.stringify({ countries: [...selected], limit, prefixes, locator })); } catch { /* egal */ }
  });

  let users = $state.raw<RadioIdUser[]>([]);
  let meta = $state<{ fileName: string; fileDate: number } | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);
  let filter = $state('');
  let showAll = $state(false);

  $effect(() => {
    loadList().then((l) => {
      if (l && !users.length) { users = parseRadioIdCsv(l.text); meta = l; }
    });
  });

  async function pick(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    busy = true; error = null;
    try {
      const text = await file.text();
      users = parseRadioIdCsv(text);
      meta = { fileName: file.name, fileDate: file.lastModified };
      if (!selected.size) takeNearest();
      void saveList({ text, fileName: file.name, fileDate: file.lastModified, loadedAt: Date.now() });
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  async function forget() {
    await clearList();
    users = []; meta = null;
  }

  const position = $derived((locator && locatorToLatLon(locator)) || resolvePosition(wizard));
  const own = $derived(users.length ? ownCountry(users, wizard.callsign) : null);
  const choices = $derived(users.length ? countriesByDistance(users, position, own) : []);
  const prefixList = $derived(prefixes.split(/[\s,;]+/).map((p) => p.trim().toUpperCase()).filter(Boolean));

  const chosen = $derived.by(() => {
    if (!users.length) return [];
    return users.filter((u) => selected.has(u.country) || prefixList.some((p) => u.callsign.startsWith(p)));
  });
  const bytes = $derived(contactsSize(chosen));

  const visible = $derived.by(() => {
    const f = filter.trim().toLowerCase();
    const list = f ? choices.filter((c) => c.country.toLowerCase().includes(f)) : choices;
    return showAll || f ? list : list.slice(0, 40);
  });

  function toggle(country: string) {
    const s = new Set(selected);
    if (!s.delete(country)) s.add(country);
    selected = s;
  }
  function takeNearest() {
    selected = new Set(nearestCountries(countriesByDistance(users, position, own), { contacts: limit }));
  }
  function addRegion(key: RegionKey) {
    const s = new Set(selected);
    for (const c of choices) if (c.region === key) s.add(c.country);
    selected = s;
  }
  const regionCount = (key: RegionKey) => choices.filter((c) => c.region === key).reduce((n, c) => n + c.count, 0);

  function exportCsv() {
    const blob = new Blob([contactsToCpsCsv(chosen)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: 'DMRDigitalContactList.CSV' }).click();
    URL.revokeObjectURL(url);
  }

  const nf = new Intl.NumberFormat('de-AT');
  const mb = (b: number) => `${(b / 1e6).toLocaleString('de-AT', { maximumFractionDigits: b < 1e6 ? 2 : 1 })} MB`;
  // Lesen lief mit ~34 KB/s; Schreiben ist ungeprüft und vermutlich ähnlich
  const minutes = (b: number) => Math.max(1, Math.round(b / 34000 / 60));
  const age = $derived(meta ? Math.floor((Date.now() - meta.fileDate) / 86400000) : 0);

  // --- Schreiben ins Funkgerät (Regeln: src/lib/d890/write.ts) ---
  const regions = $derived.by((): Region[] | null => {
    if (!chosen.length) return null;
    try { const r = contactRegions(chosen); checkRegions(r); return r; } catch { return null; }
  });
  const tooBig = $derived(chosen.length > 0 && !regions);

  function saveFile(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
  }

  async function writeToRadio() {
    const link = radio.link;
    if (!link || !regions || !radio.identity) return;
    if (!confirm(`${nf.format(chosen.length)} Kontakte ins Funkgerät schreiben?\n\nDie bisherigen Kontakte im Gerät werden ersetzt. Vorher wird ihr Stand als Rückgängig-Datei gespeichert.\nDanach startet das Funkgerät neu.`)) return;
    writeJob.error = null;
    writeJob.regions = regions;
    try {
      writeJob.phase = 'undo';
      const old = await readRegions(link, regions, (d, t) => (writeJob.progress = d / t));
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      saveFile(`d890uv-kontakte-vorher-${stamp}.json`, serializeBackup({
        createdAt: new Date().toISOString(),
        radio: { model: radio.identity.model, variant: radio.identity.variant, hardware: radio.identity.hardware },
        regions: old,
      }));
      writeJob.phase = 'write';
      await writeRegions(link, regions, (d, t) => (writeJob.progress = d / t));
      writeJob.phase = 'restart';
      await disconnect(); // END: erst jetzt übernimmt das Gerät die Daten
    } catch (e) {
      writeJob.phase = 'idle';
      writeJob.error = (e as Error).message;
    }
  }

  async function verify() {
    const link = radio.link;
    if (!link || !writeJob.regions) return;
    writeJob.phase = 'verify';
    try {
      const bad = await verifyRegions(link, writeJob.regions, (d, t) => (writeJob.progress = d / t));
      writeJob.phase = bad == null ? 'ok' : 'idle';
      if (bad != null) writeJob.error = `Abweichung bei 0x${bad.toString(16).padStart(8, '0')} – das Funkgerät hat die Kontakte nicht vollständig übernommen.`;
    } catch (e) {
      writeJob.phase = 'restart';
      writeJob.error = (e as Error).message;
    }
  }
</script>

<section class="card">
  <h2>Kontakte</h2>
  <p class="hint">Digitale Kontakte zeigen beim Empfang Rufzeichen und Namen statt nur der DMR-ID.
    Du wählst, welche Länder ins Funkgerät kommen – das ganze Verzeichnis ist zu groß.</p>

  {#if !users.length}
    <ol class="steps">
      <li>Lade bei radioid.net die Datei <a href={RADIOID_CSV_URL}>user.csv</a> herunter
        (etwa 17 MB, <a href={RADIOID_DUMPS_URL}>Download-Seite</a>). Anyway lädt sie nicht selbst –
        so wollen es die Regeln von radioid.net.</li>
      <li>Wähle die Datei hier aus. Sie bleibt in deinem Browser und wird nicht hochgeladen.</li>
    </ol>
    <label class="file">
      <input type="file" accept=".csv,text/csv" onchange={pick} disabled={busy} />
      <span class="button primary">{busy ? 'Lese …' : 'user.csv auswählen'}</span>
    </label>
  {:else}
    <p class="hint">
      {meta?.fileName} · {nf.format(users.length)} IDs
      {#if meta}· Stand {new Date(meta.fileDate).toLocaleDateString('de-AT')}{/if}
      · <label class="link"><input type="file" accept=".csv,text/csv" onchange={pick} />neue Datei wählen</label>
      · <button class="link" onclick={forget}>vergessen</button>
    </p>
    {#if age > 30}<p class="note">Die Liste ist {age} Tage alt. radioid.net erzeugt sie täglich neu – lade sie bei Gelegenheit neu herunter.</p>{/if}
  {/if}
  {#if error}<p class="note error">{error}</p>{/if}
</section>

{#if users.length}
  <section class="card">
    <h3>Auswahl</h3>
    <div class="row">
      <label class="field">
        <span>Höchstens</span>
        <input type="number" min="1000" step="1000" bind:value={limit} />
        <span class="hint">Kontakte. Wie viele das Gerät fasst, wird noch getestet.</span>
      </label>
      <label class="field">
        <span>Standort</span>
        <input type="text" placeholder={position ? latLonToLocator(position).toUpperCase() : 'Locator'} bind:value={locator} size="8" />
        <span class="hint">{locator ? 'eigener Wert' : 'aus dem Assistenten'}{own ? ` · eigenes Land: ${own}` : wizard.callsign ? ` · ${wizard.callsign} nicht in der Liste` : ''}</span>
      </label>
    </div>
    <div class="buttons">
      <button class="primary" onclick={takeNearest}>Nächste Länder bis {nf.format(limit)} Kontakte</button>
      <button onclick={() => (selected = new Set())}>Nichts</button>
    </div>
    <div class="buttons">
      {#each REGIONS as r (r.key)}
        <button onclick={() => addRegion(r.key)} title="alle Länder der Region dazunehmen">+ {r.name} <span class="hint">{nf.format(regionCount(r.key))}</span></button>
      {/each}
    </div>
    <label class="field">
      <span>Zusätzlich Rufzeichen-Präfixe</span>
      <input type="text" placeholder="z. B. OE DL HB9" bind:value={prefixes} />
    </label>

    <p class="summary" class:over={chosen.length > limit}>
      <strong>{nf.format(chosen.length)}</strong> Kontakte · {mb(bytes)} im Gerät · Schreiben etwa {minutes(bytes)} min (geschätzt)
      {#if chosen.length > limit}<br />Mehr als die gewählte Grenze von {nf.format(limit)}.{/if}
    </p>
    <div class="buttons">
      <button disabled={!chosen.length} onclick={exportCsv}>Als CSV für die Original-Software speichern</button>
      <button class="primary" disabled={!regions || radio.state !== 'connected' || ['undo', 'write', 'verify'].includes(writeJob.phase)}
              title={radio.state !== 'connected' ? 'Zuerst oben mit dem Funkgerät verbinden' : ''} onclick={writeToRadio}>
        Ins Funkgerät schreiben
      </button>
    </div>
    {#if tooBig}
      <p class="note">Diese Auswahl ist zu groß für den bisher geprüften Speicherbereich der Kontaktdaten (256 KB, etwa 2 800 Kontakte).
        Wie viel das Gerät fasst, wird noch getestet. Als CSV für die Original-Software geht sie trotzdem.</p>
    {/if}
    {#if writeJob.phase === 'undo' || writeJob.phase === 'write' || writeJob.phase === 'verify'}
      <p>{writeJob.phase === 'undo' ? 'Sichere bisherige Kontakte …' : writeJob.phase === 'write' ? 'Schreibe …' : 'Prüfe …'}
        <progress value={writeJob.progress}></progress></p>
    {:else if writeJob.phase === 'restart'}
      <p class="note">Geschrieben. Das Funkgerät übernimmt die Kontakte beim Neustart (ca. 15 Sekunden).
        Danach oben wieder verbinden und
        <button onclick={verify} disabled={radio.state !== 'connected'}>Prüfen</button></p>
    {:else if writeJob.phase === 'ok'}
      <p class="note">Geprüft: Die Kontakte stehen vollständig im Funkgerät.</p>
    {/if}
    {#if writeJob.error}<p class="note error">{writeJob.error}</p>{/if}
  </section>

  <section class="card">
    <div class="row between">
      <h3>Länder nach Entfernung</h3>
      <input type="text" placeholder="Land suchen" bind:value={filter} />
    </div>
    <div class="scroll">
      <table>
        <thead><tr><th></th><th>Land</th><th class="num">km</th><th class="num">Kontakte</th><th class="num">Größe</th></tr></thead>
        <tbody>
          {#each visible as c (c.country)}
            <tr class:on={selected.has(c.country)} onclick={() => toggle(c.country)}>
              <td><input type="checkbox" checked={selected.has(c.country)} onclick={(e) => e.stopPropagation()} onchange={() => toggle(c.country)} /></td>
              <td>{c.country || '(ohne Land)'}{#if c.own} <span class="tag">eigenes Land</span>{/if}</td>
              <td class="num">{c.km == null ? '–' : nf.format(Math.round(c.km))}</td>
              <td class="num">{nf.format(c.count)}</td>
              <td class="num">{mb(c.bytes)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if !showAll && !filter && choices.length > visible.length}
      <button class="link" onclick={() => (showAll = true)}>alle {choices.length} Länder zeigen</button>
    {/if}
    <p class="hint">Regionen richten sich nach der ersten Ziffer der DMR-ID ({REGIONS.map((r) => r.name).join(', ')});
      ein einzelnes Land kann deshalb anders zugeordnet sein als erwartet.</p>
  </section>
{/if}

<p class="hint attribution"><a href={RADIOID_ATTRIBUTION.url}>{RADIOID_ATTRIBUTION.text}</a></p>

<style>
  section { margin-bottom: 1rem; }
  h2, h3 { margin: 0 0 0.6rem; }
  .steps { padding-left: 1.2em; }
  .steps li { margin-bottom: 0.4em; }
  .file input { display: none; }
  .file .button { display: inline-block; padding: 0.45em 1em; border-radius: var(--radius); cursor: pointer; }
  .button.primary { background: var(--accent); color: var(--accent-text); font-weight: 600; }
  label.link input { display: none; }
  .link { border: 0; background: none; padding: 0; color: var(--accent); cursor: pointer; text-decoration: underline; font: inherit; }
  .row { display: flex; gap: 1.5rem; flex-wrap: wrap; align-items: flex-start; }
  .row.between { justify-content: space-between; align-items: center; margin-bottom: 0.5rem; }
  .row input[type='number'] { width: 9em; }
  .buttons { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.8rem; }
  .summary { font-size: 1.05em; margin: 0.8rem 0; }
  .summary.over { color: var(--accent); }
  .scroll { max-height: 28rem; overflow: auto; margin-bottom: 0.5rem; }
  tbody tr { cursor: pointer; }
  tr.on td { background: var(--accent-soft); }
  .tag { font-size: 0.75em; color: var(--accent); border: 1px solid var(--accent-line); border-radius: 3px; padding: 0 0.3em; }
  .attribution { text-align: right; }
  .error { border-left-color: #dc2626; }
</style>
