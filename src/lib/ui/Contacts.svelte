<script lang="ts">
  import {
    RADIOID_ATTRIBUTION, RADIOID_CSV_URL, RADIOID_DUMPS_URL, REGIONS,
    countriesByDistance, nearestCountries, ownCountry, parseRadioIdCsv,
    type RadioIdUser, type RegionKey,
  } from '../contacts/radioid';
  import { clearList, loadList, saveList } from '../contacts/store';
  import { contactsSize, contactsToCpsCsv } from '../d890/contacts';
  import { resolvePosition, type WizardAnswers } from '../planner';
  import { loadAnswers } from './storage';
  import { latLonToLocator, locatorToLatLon } from '../geo';
  import { radio } from '../radio/connection.svelte';
  import { checkRegions, contactRegions } from '../d890/write';
  import type { Region } from '../d890/backup';
  import { startWrite, writeBusy } from '../d890/writejob.svelte';
  import WriteStatus from './WriteStatus.svelte';
  import { i18n, opt, tr } from '../i18n.svelte';

  // Rufzeichen und Standort aus dem Assistenten
  const wizard: WizardAnswers = loadAnswers();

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

  const locale = $derived(i18n.lang === 'en' ? 'en-GB' : 'de-AT');
  const nf = $derived(new Intl.NumberFormat(locale));
  const mb = (b: number) => `${(b / 1e6).toLocaleString(locale, { maximumFractionDigits: b < 1e6 ? 2 : 1 })} MB`;
  // Lesen lief mit ~34 KB/s; Schreiben ist ungeprüft und vermutlich ähnlich
  const minutes = (b: number) => Math.max(1, Math.round(b / 34000 / 60));
  const age = $derived(meta ? Math.floor((Date.now() - meta.fileDate) / 86400000) : 0);

  // --- Schreiben ins Funkgerät (Regeln: src/lib/d890/write.ts) ---
  const regions = $derived.by((): Region[] | null => {
    if (!chosen.length) return null;
    try { const r = contactRegions(chosen); checkRegions(r); return r; } catch { return null; }
  });
  const tooBig = $derived(chosen.length > 0 && !regions);

  async function writeToRadio() {
    if (!regions) return;
    if (!confirm(tr(`${nf.format(chosen.length)} Kontakte ins Funkgerät schreiben?\n\nDie bisherigen Kontakte im Gerät werden ersetzt. Vorher wird ihr Stand als Rückgängig-Datei gespeichert.\nDanach startet das Funkgerät neu.`,
      `Write ${nf.format(chosen.length)} contacts to the radio?\n\nThe contacts in the radio are replaced. Their previous state is saved as an undo file first.\nThe radio restarts afterwards.`))) return;
    await startWrite('contacts', regions, 'd890uv-kontakte-vorher');
  }
</script>

<section class="card">
  <h2>{tr('Kontakte', 'Contacts')}</h2>
  <p class="hint">{tr('Digitale Kontakte zeigen beim Empfang Rufzeichen und Namen statt nur der DMR-ID. Du wählst, welche Länder ins Funkgerät kommen – das ganze Verzeichnis ist zu groß.',
    'Digital contacts show call sign and name on receive instead of just the DMR ID. You choose which countries go into the radio – the whole directory is too big.')}</p>

  {#if !users.length}
    <ol class="steps">
      <li>{tr('Lade bei radioid.net die Datei', 'Download the file')} <a href={RADIOID_CSV_URL}>user.csv</a> {tr('herunter', 'from radioid.net')}
        ({tr('etwa 17 MB', 'about 17 MB')}, <a href={RADIOID_DUMPS_URL}>{tr('Download-Seite', 'download page')}</a>). {tr('Anyway lädt sie nicht selbst – so wollen es die Regeln von radioid.net.', 'Anyway does not download it itself – as required by the rules of radioid.net.')}</li>
      <li>{tr('Wähle die Datei hier aus. Sie bleibt in deinem Browser und wird nicht hochgeladen.', 'Choose the file here. It stays in your browser and is not uploaded.')}</li>
    </ol>
    <label class="file">
      <input type="file" accept=".csv,text/csv" onchange={pick} disabled={busy} />
      <span class="button primary">{busy ? tr('Lese …', 'Reading …') : tr('user.csv auswählen', 'Choose user.csv')}</span>
    </label>
  {:else}
    <p class="hint">
      {meta?.fileName} · {nf.format(users.length)} IDs
      {#if meta}· {tr('Stand', 'as of')} {new Date(meta.fileDate).toLocaleDateString(locale)}{/if}
      · <label class="link"><input type="file" accept=".csv,text/csv" onchange={pick} />{tr('neue Datei wählen', 'choose a new file')}</label>
      · <button class="link" onclick={forget}>{tr('vergessen', 'forget')}</button>
    </p>
    {#if age > 30}<p class="note">{tr(`Die Liste ist ${age} Tage alt. radioid.net erzeugt sie täglich neu – lade sie bei Gelegenheit neu herunter.`, `The list is ${age} days old. radioid.net regenerates it daily – download it again when convenient.`)}</p>{/if}
  {/if}
  {#if error}<p class="note error">{error}</p>{/if}
</section>

{#if users.length}
  <section class="card">
    <h3>{tr('Auswahl', 'Selection')}</h3>
    <div class="row">
      <label class="field">
        <span>{tr('Höchstens', 'At most')}</span>
        <input type="number" min="1000" step="1000" bind:value={limit} />
        <span class="hint">{tr('Kontakte. Wie viele das Gerät fasst, wird noch getestet.', 'contacts. How many the radio holds is still being tested.')}</span>
      </label>
      <label class="field">
        <span>{tr('Standort', 'Location')}</span>
        <input type="text" placeholder={position ? latLonToLocator(position).toUpperCase() : 'Locator'} bind:value={locator} size="8" />
        <span class="hint">{locator ? tr('eigener Wert', 'own value') : tr('aus dem Assistenten', 'from the wizard')}{own ? ` · ${tr('eigenes Land', 'own country')}: ${own}` : wizard.callsign ? ` · ${wizard.callsign} ${tr('nicht in der Liste', 'not in the list')}` : ''}</span>
      </label>
    </div>
    <div class="buttons">
      <button class="primary" onclick={takeNearest}>{tr(`Nächste Länder bis ${nf.format(limit)} Kontakte`, `Nearest countries up to ${nf.format(limit)} contacts`)}</button>
      <button onclick={() => (selected = new Set())}>{tr('Nichts', 'None')}</button>
    </div>
    <div class="buttons">
      {#each REGIONS as r (r.key)}
        <button onclick={() => addRegion(r.key)} title={tr('alle Länder der Region dazunehmen', 'add all countries of the region')}>+ {opt(r.name)} <span class="hint">{nf.format(regionCount(r.key))}</span></button>
      {/each}
    </div>
    <label class="field">
      <span>{tr('Zusätzlich Rufzeichen-Präfixe', 'Additional call sign prefixes')}</span>
      <input type="text" placeholder={tr('z. B. OE DL HB9', 'e.g. OE DL HB9')} bind:value={prefixes} />
    </label>

    <p class="summary" class:over={chosen.length > limit}>
      <strong>{nf.format(chosen.length)}</strong> {tr('Kontakte', 'contacts')} · {mb(bytes)} {tr('im Gerät', 'in the radio')} · {tr(`Schreiben etwa ${minutes(bytes)} min (geschätzt)`, `writing about ${minutes(bytes)} min (estimated)`)}
      {#if chosen.length > limit}<br />{tr(`Mehr als die gewählte Grenze von ${nf.format(limit)}.`, `More than the chosen limit of ${nf.format(limit)}.`)}{/if}
    </p>
    <div class="buttons">
      <button disabled={!chosen.length} onclick={exportCsv}>{tr('Als CSV für die Original-Software speichern', 'Save as CSV for the original software')}</button>
      <button class="primary" disabled={!regions || radio.state !== 'connected' || writeBusy()}
              title={radio.state !== 'connected' ? tr('Zuerst oben mit dem Funkgerät verbinden', 'First connect to the radio at the top') : ''} onclick={writeToRadio}>
        {tr('Ins Funkgerät schreiben', 'Write to radio')}
      </button>
    </div>
    {#if tooBig}
      <p class="note">{tr('Das Funkgerät fasst höchstens 500 000 Kontakte. Bitte weniger Länder wählen.', 'The radio holds at most 500,000 contacts. Please choose fewer countries.')}</p>
    {/if}
    <WriteStatus kind="contacts" what={tr('die Kontakte', 'the contacts')} done={tr('Die Kontakte stehen vollständig im Funkgerät.', 'The contacts are completely in the radio.')} />
  </section>

  <section class="card">
    <div class="row between">
      <h3>{tr('Länder nach Entfernung', 'Countries by distance')}</h3>
      <input type="text" placeholder={tr('Land suchen', 'Search country')} bind:value={filter} />
    </div>
    <div class="scroll">
      <table>
        <thead><tr><th></th><th>{tr('Land', 'Country')}</th><th class="num">km</th><th class="num">{tr('Kontakte', 'Contacts')}</th><th class="num">{tr('Größe', 'Size')}</th></tr></thead>
        <tbody>
          {#each visible as c (c.country)}
            <tr class:on={selected.has(c.country)} onclick={() => toggle(c.country)}>
              <td><input type="checkbox" checked={selected.has(c.country)} onclick={(e) => e.stopPropagation()} onchange={() => toggle(c.country)} /></td>
              <td>{c.country || tr('(ohne Land)', '(no country)')}{#if c.own} <span class="tag">{tr('eigenes Land', 'own country')}</span>{/if}</td>
              <td class="num">{c.km == null ? '–' : nf.format(Math.round(c.km))}</td>
              <td class="num">{nf.format(c.count)}</td>
              <td class="num">{mb(c.bytes)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if !showAll && !filter && choices.length > visible.length}
      <button class="link" onclick={() => (showAll = true)}>{tr(`alle ${choices.length} Länder zeigen`, `show all ${choices.length} countries`)}</button>
    {/if}
    <p class="hint">{tr('Regionen richten sich nach der ersten Ziffer der DMR-ID', 'Regions follow the first digit of the DMR ID')} ({REGIONS.map((r) => opt(r.name)).join(', ')});
      {tr('ein einzelnes Land kann deshalb anders zugeordnet sein als erwartet.', 'a single country may therefore be assigned differently than expected.')}</p>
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
