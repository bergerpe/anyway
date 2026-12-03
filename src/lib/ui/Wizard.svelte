<script lang="ts">
  import { APRS_MAX_FIXES, GPS_ROAMING_MAX, buildConfig, chosenTalkgroups, defaultAnswers, defaultExtraRegions, resolvePosition, selectRegional, selectRepeaters, LIMITS, type WizardAnswers } from '../planner';
  import { CATALOG, NETS, NET_SOURCES, RX_GROUP_MAX, catalogGroup, hotspotPairs, hotspotPresets, inNets, isControl, isPrivate, tgName, type Net } from '../talkgroups';
  import { APRS_PATHS, APRS_TEXT_MAX, type AprsFix } from '../model/config';
  import { GEOCODE_ATTRIBUTION, geocode, type Place } from '../geocode';
  import { REGIONS, guessRegion, regionById } from '../model/regions';
  import { latLonToLocator, locatorToLatLon } from '../geo';
  import { data, ensureData } from '../data/store.svelte';
  import { radio } from '../radio/connection.svelte';
  import { SLOT, applyConfig, planRegions, tablesFor, usedRegions } from '../d890/configwrite';
  import { startTableWrite, writeBusy } from '../d890/writejob.svelte';
  import WriteStatus from './WriteStatus.svelte';
  import RegionMap from './RegionMap.svelte';
  import { loadAnswers, saveAnswers } from './storage';
  import { loadRegionMap, type RegionMapData } from '../data/repeaters';

  let a = $state<WizardAnswers>(loadAnswers());
  $effect(() => saveAnswers($state.snapshot(a) as WizardAnswers));

  const steps = ['Willkommen', 'Über dich', 'Standort', 'Betriebsarten', 'Zusatzfunktionen', 'Repeater', 'Sprechgruppen', 'Zonen', 'Ergebnis'] as const;
  const TALKGROUPS = 6;
  const ZONES = 7;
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

  // APRS: feste Positionen
  let placeQuery = $state('');
  let places = $state<Place[]>([]);
  let placeError = $state<string | null>(null);
  let searching = $state(false);
  async function searchPlace() {
    placeError = null; searching = true;
    try {
      places = await geocode(placeQuery);
      if (!places.length) placeError = 'Nichts gefunden.';
    } catch (e) { placeError = (e as Error).message; places = []; }
    searching = false;
  }
  function addFix(name: string, lat: number, lon: number) {
    if (a.aprs.fixes.length >= APRS_MAX_FIXES) return;
    a.aprs.fixes.push({ name: name.split(',')[0].trim() || `FIX ${a.aprs.fixes.length + 1}`, lat, lon, ambiguity: 2 });
    places = []; placeQuery = '';
  }
  function removeFix(i: number) {
    a.aprs.fixes.splice(i, 1);
    const b = a.aprs.beacon;
    if (typeof b === 'number') a.aprs.beacon = b === i ? 'gps' : b > i ? b - 1 : b;
  }
  function fixHere() {
    placeError = null;
    navigator.geolocation.getCurrentPosition(
      (p) => addFix('Standort', p.coords.latitude, p.coords.longitude),
      (e) => (placeError = `Standort nicht verfügbar: ${e.message}`),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  const AMBIGUITY: [AprsFix['ambiguity'], string][] = [[0, 'genau (≈ 20 m)'], [1, '≈ 200 m'], [2, '≈ 2 km'], [3, '≈ 20 km']];
  const coord = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(4)}° ${v < 0 ? neg : pos}`;

  const hasRegions = $derived(Object.values(data.regions).some((r) => r.country === a.region));
  const regional = $derived(a.zoning === 'regions' && hasRegions);
  const candidates = $derived(regional ? selectRegional(a, data.repeaters, data.regions) : selectRepeaters(a, data.repeaters));
  // Planung kann bei unpassenden Daten werfen (z. B. keine freien Kanalplätze): Meldung statt stehender Seite
  const attempt = <T,>(f: () => T): { value: T | null; error: string | null } => {
    try { return { value: f(), error: null }; } catch (e) { return { value: null, error: (e as Error).message }; }
  };
  const none = { value: null, error: null };
  const built = $derived(step === steps.length - 1 ? attempt(() => buildConfig(a, candidates, data.common, new Date(), regional ? data.regions : {})) : none);
  const config = $derived(built.value);
  // Schritt „Zonen“: alle Zonen in der gewählten Reihenfolge, auch die abgewählten (ohne GPS-Roaming-Planung, die kostet Zeit)
  const drafted = $derived(step === ZONES ? attempt(() => buildConfig({ ...a, zonesOff: [] }, candidates, data.common, new Date(), regional ? data.regions : {}, { planRoaming: false })) : none);
  const draft = $derived(drafted.value);
  const planError = $derived(built.error ?? drafted.error);
  const zoneRows = $derived.by(() => {
    if (!draft) return [];
    const num = new Map(draft.channels.map((c) => [c.id, c.number ?? 0]));
    const rows: { key: string; name: string; count: number; from: number; to: number }[] = [];
    for (const z of draft.zones) {
      const key = (z.key ?? z.id).split('#')[0];
      const ns = z.channelIds.map((id) => num.get(id)!);
      const row = rows.find((r) => r.key === key);
      if (row) { row.count += ns.length; row.from = Math.min(row.from, ...ns); row.to = Math.max(row.to, ...ns); continue; }
      rows.push({ key, name: z.name, count: ns.length, from: Math.min(...ns), to: Math.max(...ns) });
    }
    return rows;
  });
  const zoneOff = $derived(new Set(a.zonesOff ?? []));
  function toggleZone(key: string) {
    const next = new Set(zoneOff);
    if (next.has(key)) next.delete(key); else next.add(key);
    a.zonesOff = [...next];
  }
  function moveZone(i: number, d: -1 | 1) {
    const keys = zoneRows.map((r) => r.key);
    [keys[i], keys[i + d]] = [keys[i + d], keys[i]];
    a.zoneOrder = keys;
  }
  const pad = (n: number) => String(n).padStart(4, '0');
  const regionCount = $derived(new Set(candidates.map((c) => c.entry.nuts)).size);
  let regionMap = $state<RegionMapData | null>(null);
  $effect(() => {
    if (regional && !regionMap) loadRegionMap().then((m) => (regionMap = m)).catch(() => {});
  });
  const extra = $derived(new Set(a.extraRegions ?? defaultExtraRegions(data.regions, a.region)));
  function toggleRegion(code: string) {
    const next = new Set(extra);
    if (next.has(code)) next.delete(code); else next.add(code);
    a.extraRegions = [...next];
  }
  const position = $derived(resolvePosition(a));

  const canNext = $derived.by(() => {
    if (step === 1) return /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{1,4}$/i.test(a.callsign.trim());
    if (step === 2) return locatorValid;
    if (step === 3) return a.modes.fm || a.modes.dmr || a.modes.nxdn;
    return true;
  });

  // Hotspot
  a.hotspot ??= defaultAnswers().hotspot;
  const hs = $derived(a.hotspot!);
  const presets = $derived(hotspotPresets(a.region));
  const pairs = hotspotPairs();
  const pairKey = (p: { rxMHz: number; txMHz: number }) => `${p.rxMHz}/${p.txMHz}`;
  let hsCustom = $state(a.hotspot?.kind === 'duplex'
    ? !hotspotPairs().some((p) => pairKey(p) === pairKey(a.hotspot!))
    : !hotspotPresets(a.region).some((p) => p.mhz === a.hotspot?.rxMHz));
  function setHotspot(kind: 'none' | 'simplex' | 'duplex') {
    hs.kind = kind;
    // Beim Umschalten einen passenden Vorschlag nehmen, eigene Frequenzen bleiben
    if (kind === 'simplex') { hsCustom = false; hs.rxMHz = hs.txMHz = presets[0].mhz; }
    if (kind === 'duplex') { hsCustom = false; hs.rxMHz = pairs[0].rxMHz; hs.txMHz = pairs[0].txMHz; }
  }
  function pickPreset(v: string) {
    hsCustom = v === 'custom';
    if (!hsCustom) { hs.rxMHz = Number(v); hs.txMHz = Number(v); }
  }
  function pickPair(v: string) {
    hsCustom = v === 'custom';
    const p = pairs.find((x) => pairKey(x) === v);
    if (p) { hs.rxMHz = p.rxMHz; hs.txMHz = p.txMHz; }
  }
  const mhz = (f: number) => f.toFixed(4).replace('.', ',');

  // Sprechgruppen
  const nets = $derived<Net[]>(a.nets?.length ? a.nets : ['bm', 'plus']);
  const tgIds = $derived(chosenTalkgroups(a));
  const national = $derived(regionById(a.region)?.dmrNationalTg ?? 0);
  function toggleNet(n: Net) {
    const next = nets.includes(n) ? nets.filter((x) => x !== n) : [...nets, n];
    if (next.length) a.nets = next;
  }
  const editTg = (f: (ids: number[]) => void) => { const ids = [...tgIds]; f(ids); a.talkgroups = ids; };
  const moveTg = (i: number, d: -1 | 1) => editTg((ids) => { [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; });
  const removeTg = (i: number) => editTg((ids) => ids.splice(i, 1));
  const addTg = (id: number) => editTg((ids) => { if (!ids.includes(id)) ids.push(id); });
  function renameTg(id: number, name: string) {
    const names = { ...(a.talkgroupNames ?? {}) };
    if (name.trim()) names[id] = name.trim().slice(0, 16); else delete names[id];
    a.talkgroupNames = names;
  }
  let tgQuery = $state('');
  const tgResults = $derived.by(() => {
    const q = tgQuery.trim().toLowerCase();
    if (!q) return [];
    return CATALOG.filter((g) => inNets(g, nets) && !tgIds.includes(g.id)
      && (String(g.id).startsWith(q) || [g.bm, g.plus].some((n) => n?.toLowerCase().includes(q)))).slice(0, 12);
  });
  const tgManual = $derived.by(() => {
    const n = Number(tgQuery.trim());
    return /^\d{1,8}$/.test(tgQuery.trim()) && n > 0 && n <= 16777215 && !tgIds.includes(n) && !catalogGroup(n) ? n : null;
  });
  const netsOf = (id: number) => { const g = catalogGroup(id); return g ? (['bm', 'plus'] as Net[]).filter((n) => g[n] != null).map((n) => NETS[n]).join(' · ') : 'eigene'; };
  const groupCount = $derived(tgIds.filter((id) => !isControl(id)).length);

  let writeNotes = $state<string[]>([]);
  async function writeToRadio() {
    if (!config) return;
    const cfg = $state.snapshot(config);
    const n = cfg.channels.length;
    if (!confirm(`${n} Kanäle in ${cfg.zones.length} Zonen ins Funkgerät schreiben?\n\n` +
      'Alle bisherigen Kanäle, Zonen und Scanlisten im Gerät werden ersetzt (je Zone eine Scanliste). ' +
      (cfg.talkgroupsReplace ? `Die Sprechgruppen werden durch ${cfg.talkgroups.length} in der gewählten Reihenfolge ersetzt` : 'Sprechgruppen werden ergänzt') +
      (cfg.aprs ? `; APRS wird auf ${cfg.aprs.callsign}-${cfg.aprs.ssid} eingestellt (Bake ${cfg.aprs.beacon === 'gps' ? 'aus GPS' : `„${cfg.aprs.fixes[cfg.aprs.beacon].name}“`}, alle ${cfg.aprs.beaconIntervalS / 60} Minuten, Seite B auf Kanal APRS)` : '') +
      (cfg.roaming?.enabled ? '; Roaming-Kanäle aus den DMR-Repeatern ersetzen die bisherigen' : '') +
      (cfg.gpsRoaming ? `; GPS-Roaming mit ${cfg.gpsRoaming.entries.length} Bereichen ersetzt das bisherige (${cfg.gpsRoaming.on ? 'eingeschaltet' : 'ausgeschaltet'})` : '') +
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

<div class="nav">
  <button onclick={() => step--} disabled={step === 0}>Zurück</button>
  {#if step < steps.length - 1}
    <button class="primary" onclick={() => step++} disabled={!canNext}>Weiter</button>
  {/if}
</div>

<section class="card">
  {#if planError}<p class="note error">Die Konfiguration lässt sich so nicht erstellen: {planError}</p>{/if}
  {#if step === 0}
    <h2>Willkommen</h2>
    <p>In wenigen Schritten entsteht eine Grundkonfiguration für dein AT-D890UV: Repeater in deiner Nähe, Simplexkanäle,
      auf Wunsch APRS und PMR zum Mithören – sortiert in übersichtliche Zonen.</p>
    <p>Du kannst ohne Funkgerät planen. Bevor später etwas ins Gerät geschrieben wird, sichert Anyway immer zuerst
      den kompletten Inhalt.</p>
    <p>Jeder Kanal hat einen festen Platz – am Gerät über den Ziffernblock direkt wählbar: APRS auf 0001, Hotspot auf 0002/0003,
      Simplex auf 0017–0079, PMR446 1–16 auf 0081–0096 und je Region ein Block zu 100 Plätzen (z. B. OE2 Salzburg 0200–0299).</p>
    <p class="note">Alpha-Version zum Testen: Vor jedem Schreiben speichert Anyway den bisherigen Stand als
      Rückgängig-Datei. Bitte Fehler und Auffälligkeiten melden.</p>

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
      <span><strong>APRS</strong>Eigene Position auf 144,800 MHz aussenden (z. B. auf aprs.fi sichtbar). Seite B bleibt
        dafür auf dem Kanal „APRS“ und empfängt durchgehend, gesprochen wird auf Seite A.</span></label>
    {#if a.features.aprs}
      <div class="sub">
        <div class="row wrap">
          <label class="field"><span>SSID</span>
            <select bind:value={a.aprs.ssid}>
              {#each Array.from({ length: 16 }, (_, i) => i) as i (i)}
                <option value={i}>{a.callsign.trim().toUpperCase() || 'RUF'}-{i}{i === 7 ? ' (Handfunk)' : i === 9 ? ' (Mobil)' : ''}</option>
              {/each}
            </select></label>
          <label class="field"><span>Pfad</span>
            <select bind:value={a.aprs.path}>
              {#each APRS_PATHS as p (p)}
                <option value={p}>{p || 'kein Pfad (nur direkt)'}{p === 'WIDE1-1' ? ' – empfohlen' : ''}</option>
              {/each}
            </select></label>
          <label class="field"><span>Bake alle</span>
            <select bind:value={a.aprs.intervalMin}>
              {#each [5, 10, 15, 20, 30, 60] as m (m)}<option value={m}>{m} Minuten</option>{/each}
            </select></label>
        </div>
        <p class="hint">WIDE1-1 reicht in Europa: Der nächste Digipeater oder IGate gibt die Bake weiter. Weitere Sprünge
          belasten das Netz und sind deshalb nicht wählbar.</p>
        <label class="field"><span>Bakentext (Upload Text)</span>
          <input type="text" bind:value={a.aprs.text} maxlength={APRS_TEXT_MAX} placeholder="z. B. QRV 145,500 · Anyway"
                 style="max-width: 24em" /></label>
        <p class="hint">Erscheint als Kommentar zur Position, z. B. auf aprs.fi. Bis {APRS_TEXT_MAX} Zeichen, ohne Umlaute;
          leer lassen für keinen Text.</p>

        <fieldset>
          <legend>Gesendete Position</legend>
          <label class="choice inline"><input type="radio" bind:group={a.aprs.beacon} value="gps" />
            <span><strong>GPS</strong>Aktuelle Position, sobald das GPS sie kennt (im Freien).</span></label>
          {#each a.aprs.fixes as f, i (i)}
            <div class="fix">
              <label class="choice inline"><input type="radio" bind:group={a.aprs.beacon} value={i} />
                <span><input type="text" bind:value={f.name} maxlength="20" aria-label="Name" style="width: 10em" />
                  <span class="hint mono">FIX {i + 1} · {coord(f.lat, 'N', 'S')} {coord(f.lon, 'E', 'W')}</span></span></label>
              <select bind:value={f.ambiguity} aria-label="Genauigkeit">
                {#each AMBIGUITY as [v, label] (v)}<option value={v}>{label}</option>{/each}
              </select>
              <button onclick={() => removeFix(i)} aria-label="Entfernen">✕</button>
            </div>
          {/each}
          {#if a.aprs.fixes.length < APRS_MAX_FIXES}
            <div class="row" style="margin-top: 0.5rem">
              <input type="text" bind:value={placeQuery} placeholder="Ort oder Adresse, z. B. Gaisberg"
                     onkeydown={(e) => e.key === 'Enter' && searchPlace()} style="max-width: 18em" />
              <button onclick={searchPlace} disabled={searching || !placeQuery.trim()}>Suchen</button>
              <button onclick={fixHere}>Aktueller Standort</button>
            </div>
            {#if places.length}
              <ul class="places">
                {#each places as p (p.name + p.lat)}
                  <li><button class="link" onclick={() => addFix(p.name, p.lat, p.lon)}>{p.name}</button></li>
                {/each}
              </ul>
            {/if}
            {#if placeError}<p class="note">{placeError}</p>{/if}
            <p class="hint">Bis zu {APRS_MAX_FIXES} feste Positionen, am Gerät wählbar als FIX 1–{APRS_MAX_FIXES}. Mit geringerer Genauigkeit
              wird nur die ungefähre Lage gesendet – etwa für den Wohnort. Ortssuche:
              <a href={GEOCODE_ATTRIBUTION.href} target="_blank" rel="noopener">{GEOCODE_ATTRIBUTION.text}</a>.</p>
          {/if}
        </fieldset>
      </div>
    {/if}
    {#if a.modes.dmr}
      <label class="choice"><input type="checkbox" checked={a.features.roaming !== false} onchange={(e) => (a.features.roaming = e.currentTarget.checked)} />
        <span><strong>DMR-Roaming</strong>Die DMR-Repeater in der Nähe als Roaming-Liste: Das Gerät sucht darin den stärksten
          Repeater – Sprechgruppe und Kanal bleiben.</span></label>
      {#if a.features.roaming !== false}
        <label class="choice sub"><input type="checkbox" bind:checked={a.features.autoRoaming} />
          <span><strong>Automatisch wechseln</strong>Repeater regelmäßig prüfen (alle 30 s) und selbst wechseln, wenn er nicht mehr
            erreichbar ist. Aus: Roaming von Hand im Menü (Roaming) oder per Taste.</span></label>
      {/if}
      <label class="choice"><input type="checkbox" checked={hs.kind !== 'none'} onchange={(e) => setHotspot(e.currentTarget.checked ? 'simplex' : 'none')} />
        <span><strong>Eigener DMR-Hotspot</strong>Kanal für deinen Hotspot (z. B. MMDVM mit Pi-Star) auf 70 cm, Platz 0002,
          Zone „Hotspot“.</span></label>
      {#if hs.kind !== 'none'}
        <div class="sub">
          <div class="row wrap">
            <label class="choice inline"><input type="radio" checked={hs.kind === 'simplex'} onchange={() => setHotspot('simplex')} name="hskind" />
              <span><strong>Simplex</strong>Eine Frequenz.</span></label>
            <label class="choice inline"><input type="radio" checked={hs.kind === 'duplex'} onchange={() => setHotspot('duplex')} name="hskind" />
              <span><strong>Duplex</strong>Getrennte Sende- und Empfangsfrequenz wie bei einem Repeater – der Hotspot hört
                dich auch, während er sendet (z. B. „Trennen“ bei belegtem Kanal).</span></label>
          </div>
          {#if hs.kind === 'simplex'}
            <div class="row wrap">
              <label class="field"><span>Frequenz</span>
                <select value={hsCustom ? 'custom' : String(hs.rxMHz)} onchange={(e) => pickPreset(e.currentTarget.value)}>
                  {#each presets as p (p.mhz)}<option value={String(p.mhz)}>{p.mhz.toFixed(4)} MHz – {p.label}</option>{/each}
                  <option value="custom">Eigene Frequenz …</option>
                </select></label>
              {#if hsCustom}
                <label class="field"><span>MHz</span>
                  <input type="number" step="0.0125" min="430" max="440" bind:value={hs.rxMHz} oninput={() => (hs.txMHz = hs.rxMHz)} style="width: 9em" /></label>
              {/if}
            </div>
          {:else}
            <div class="row wrap">
              <label class="field"><span>Frequenzpaar</span>
                <select value={hsCustom ? 'custom' : pairKey(hs)} onchange={(e) => pickPair(e.currentTarget.value)}>
                  {#each pairs as p (pairKey(p))}<option value={pairKey(p)}>{p.label}: Hotspot sendet {mhz(p.rxMHz)}, empfängt {mhz(p.txMHz)} MHz</option>{/each}
                  <option value="custom">Eigene Frequenzen …</option>
                </select></label>
            </div>
            {#if hsCustom}
            <div class="row wrap">
              <label class="field"><span>Hotspot sendet (RX des Funkgeräts)</span>
                <input type="number" step="0.0125" min="430" max="440" bind:value={hs.rxMHz} style="width: 9em" /></label>
              <label class="field"><span>Hotspot empfängt (TX des Funkgeräts)</span>
                <input type="number" step="0.0125" min="430" max="440" bind:value={hs.txMHz} style="width: 9em" /></label>
            </div>
            {/if}
            <p class="hint">In Pi-Star: „TXFrequency“ = Hotspot sendet, „RXFrequency“ = Hotspot empfängt. Die Paare bilden sich aus den
              acht IARU-Gateway-Frequenzen (1+5, 2+6, 3+7, 4+8), so liegen sie sauber getrennt. Eigene Frequenzen nicht auf Ein- oder
              Ausgänge von Repeatern legen – Anyway warnt, wenn ein Repeater aus der Liste dieselbe nutzt.</p>
          {/if}
          <label class="field"><span>Color Code</span>
            <input type="number" min="0" max="15" bind:value={hs.colorCode} style="width: 5em" /></label>
          {#if hs.kind === 'simplex'}
          <div class="row wrap">
            <label class="choice inline"><input type="radio" checked={(hs.timeslot ?? 1) === 1} onchange={() => (hs.timeslot = 1)} name="hsts" />
              <span><strong>TS1</strong></span></label>
            <label class="choice inline"><input type="radio" checked={hs.timeslot === 2} onchange={() => (hs.timeslot = 2)} name="hsts" />
              <span><strong>TS2</strong></span></label>
          </div>
          <p class="hint">Kanal 0002 „Hotspot TS{hs.timeslot ?? 1}“, Leistung Lo. Am Hotspot denselben Zeitschlitz einschalten
            (Pi-Star/MMDVM: „Slot{hs.timeslot ?? 1}=1“), bei BrandMeister die statischen Gruppen auf diesen Zeitschlitz legen.</p>
          {:else}
          <p class="hint">Zwei Kanäle wie bei einem Repeater, Leistung Lo: 0002 „Hotspot TS1“ sendet auf die Landesgruppe
            (Weltweit, Europa, DACH und Land hörst du über die RX-Liste), 0003 „Hotspot TS2“ lokal auf die Gruppe deines
            Bundeslands (aus dem Rufzeichen bzw. dem nächsten Repeater). Am Hotspot beide Zeitschlitze einschalten
            (Pi-Star/MMDVM: „Slot1=1“, „Slot2=1“) und bei BrandMeister die statischen Gruppen auf den passenden Zeitschlitz legen.</p>
          {/if}
        </div>
      {/if}
    {/if}
    <label class="choice"><input type="checkbox" bind:checked={a.features.pmr} />
      <span><strong>PMR446</strong>Die 16 Jedermannfunk-Kanäle, Leistung immer Lo. Standardmäßig nur Empfang.</span></label>
    {#if a.features.pmr}
      <label class="choice sub"><input type="checkbox" bind:checked={a.features.pmrTx} />
        <span><strong>Auf PMR446 auch senden</strong>Das D890UV ist kein zugelassenes PMR-Gerät (abnehmbare Antenne,
          mehr als 0,5 W möglich) – Senden auf eigene Verantwortung.</span></label>
      {#if a.features.pmrTx}
        <div class="sub note">
          <strong>Achtung, Nachteile für den Amateurfunk:</strong> Senden auf PMR446 geht nur im Gerätemodus „00000“
          (erweiterte Frequenzen). In diesem Modus gibt es <strong>keinen VFO und kein Menü „Chan Set“</strong> – Frequenzen und
          Kanäle lassen sich am Gerät nicht mehr einstellen. Jeder Moduswechsel setzt außerdem alle Einstellungen,
          APRS und GPS-Roaming auf Werkszustand zurück; danach Einstellungen und Assistent neu schreiben.
          Zurück zum Amateurfunk-Modus: wie unten, aber „00003“ wählen. Wir empfehlen, PMR446 nur zu empfangen.
          <br /><strong>Wer trotzdem senden will</strong>, schaltet vorher am Gerät die erweiterten Frequenzen frei:
          <ol>
            <li>Funkgerät ausschalten.</li>
            <li>PTT und die Zifferntaste „1“ gedrückt halten.</li>
            <li>Gerät einschalten und beide Tasten halten, bis „TEST MODE“ im Display steht.</li>
            <li>Mit dem Drehknopf den Modus auf „00000“ stellen.</li>
            <li>Gerät ausschalten.</li>
          </ol>
        </div>
      {/if}
    {/if}
    <p class="hint">GPS, Bluetooth (TNC für APRS-Apps), Tasten und Anzeige stellst du auf der Seite „Einstellungen“ ein.</p>

  {:else if step === 5}
    <h2>Repeater</h2>
    {#if data.loading}<p>Repeaterlisten werden geladen …</p>{/if}
    {#if data.error}<p class="note">Repeaterlisten konnten nicht geladen werden: {data.error}</p>{/if}
    {#if hasRegions}
      <div class="row wrap" style="margin-bottom: 0.8rem">
        <label class="choice inline"><input type="radio" bind:group={a.zoning} value="radius" checked={a.zoning !== 'regions'} />
          <span><strong>Nach Umkreis</strong>Repeater rund um deinen Standort, Zonen „FM Repeater“ und „DMR Repeater“.</span></label>
        <label class="choice inline"><input type="radio" bind:group={a.zoning} value="regions" />
          <span><strong>Nach Regionen</strong>Je Bundesland bzw. Region eine Zone – dein Land und die angrenzenden Regionen der
            Nachbarländer. Mit GPS-Roaming wechselt das Gerät unterwegs selbst zur passenden Zone.</span></label>
      </div>
    {/if}
    {#if !regional}
    <div class="row wrap">
      <label class="field"><span>Umkreis: {a.radiusKm} km</span>
        <input type="range" min="10" max="300" step="10" bind:value={a.radiusKm} /></label>
      <label class="field"><span>Höchstens</span>
        <input type="number" min="1" max={LIMITS.channels} bind:value={a.maxRepeaters} style="width: 6em" /></label>
      <label class="field"><span>Kanalname</span>
        <select bind:value={a.naming}>
          <option value="call+name">Rufzeichen Technik Standort (OE2XZR 2A Gaisberg)</option>
          <option value="call">Rufzeichen Technik (OE2XZR TS1)</option>
          <option value="name">Standort Technik (Gaisberg 7A)</option>
        </select></label>
    </div>
    {:else}
    <div class="row wrap">
      <label class="field"><span>Kanalname</span>
        <select bind:value={a.naming}>
          <option value="call+name">Rufzeichen Technik Standort (OE2XZR 2A Gaisberg)</option>
          <option value="call">Rufzeichen Technik (OE2XZR TS1)</option>
          <option value="name">Standort Technik (Gaisberg 7A)</option>
        </select></label>
    </div>
    {/if}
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

  {:else if step === TALKGROUPS}
    <h2>Sprechgruppen</h2>
    {#if !a.modes.dmr}
      <p>Sprechgruppen gibt es nur bei DMR – im Schritt „Betriebsarten“ DMR wählen, sonst einfach weiter.</p>
    {:else}
      <p class="hint">In dieser Reihenfolge stehen die Gruppen im Funkgerät – am Gerät wählst du eine andere Gruppe über die
        Kontakte, die wichtigsten gehören deshalb nach oben, „Trennen“ (4000) ganz oben. Je DMR-Repeater gibt es zwei Kanäle:
        TS1 sendet auf {tgName(tgIds.includes(national) ? national : (tgIds.find((id) => !isControl(id)) ?? national), nets, a.talkgroupNames)},
        TS2 auf die Gruppe seines Bundeslands (sonst 9 Lokal); der Hotspot sendet ebenfalls auf die Landesgruppe.
        Alle hörbaren Gruppen der Liste (bis {RX_GROUP_MAX}, ohne Trennen und Echo-Test) kommen in die RX-Gruppenliste.</p>
      <div class="row wrap" style="margin-bottom: 0.6rem">
        {#each Object.entries(NETS) as [n, label] (n)}
          <label class="choice inline"><input type="checkbox" checked={nets.includes(n as Net)} onchange={() => toggleNet(n as Net)} />
            <span><strong>{label}</strong></span></label>
        {/each}
      </div>
      <table class="zones tgs">
        <thead><tr><th class="num">TG</th><th>Name im Gerät</th><th>Netz</th><th>TS bei DMR+</th><th></th></tr></thead>
        <tbody>
          {#each tgIds as id, i (id)}
            {@const g = catalogGroup(id)}
            <tr>
              <td class="num mono">{id}</td>
              <td><input type="text" value={tgName(id, nets, a.talkgroupNames)} maxlength="16" style="width: 11em"
                         onchange={(e) => renameTg(id, e.currentTarget.value)} aria-label="Name von TG {id}" />
                {#if isPrivate(id)}<span class="hint">privater Ruf</span>{:else if isControl(id)}<span class="hint">nur senden</span>{/if}</td>
              <td class="hint">{netsOf(id)}</td>
              <td class="hint">{g?.ts?.map((t) => `TS${t}`).join(' / ') ?? ''}</td>
              <td class="move">
                <button onclick={() => moveTg(i, -1)} disabled={i === 0} aria-label="TG {id} nach oben">↑</button>
                <button onclick={() => moveTg(i, 1)} disabled={i === tgIds.length - 1} aria-label="TG {id} nach unten">↓</button>
                <button onclick={() => removeTg(i)} aria-label="TG {id} entfernen">✕</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="hint">{tgIds.length} Gruppen{groupCount > RX_GROUP_MAX ? ` – nur die ersten ${RX_GROUP_MAX} kommen in die RX-Gruppenliste` : ''}.
        {#if a.talkgroups || a.talkgroupNames}<button class="link" onclick={() => { a.talkgroups = undefined; a.talkgroupNames = undefined; }}>Vorschlag für {regionById(a.region)?.name} wiederherstellen</button>{/if}</p>
      <div class="row" style="margin-top: 0.6rem">
        <input type="text" bind:value={tgQuery} placeholder="Gruppe suchen: Nummer oder Name, z. B. 2628 oder Bayern" style="max-width: 24em" />
      </div>
      {#if tgResults.length || tgManual}
        <ul class="places">
          {#each tgResults as g (g.id)}
            <li><button class="link" onclick={() => { addTg(g.id); tgQuery = ''; }}>+ {g.id} {tgName(g.id, nets)}</button>
              <span class="hint">{netsOf(g.id)}</span></li>
          {/each}
          {#if tgManual}
            <li><button class="link" onclick={() => { addTg(tgManual!); tgQuery = ''; }}>+ TG {tgManual} von Hand hinzufügen</button></li>
          {/if}
        </ul>
      {/if}
      <p class="hint">Gleiche Nummern können je Netz etwas anderes bedeuten (TG 1: BrandMeister lokal, DMR+ weltweit). Bei DMR+
        liegen die Gruppen an den Repeatern fest auf TS1 oder TS2 (Spalte „TS bei DMR+“). Quellen:
        <a href={NET_SOURCES.bm.href} target="_blank" rel="noopener">{NET_SOURCES.bm.text}</a>,
        <a href={NET_SOURCES.plus.href} target="_blank" rel="noopener">{NET_SOURCES.plus.text}</a>.</p>
    {/if}

  {:else if step === ZONES}
    <h2>Zonen</h2>
    <p class="hint">Welche Zonen ins Gerät kommen und in welcher Reihenfolge – am Gerät blätterst du in dieser Folge durch.
      Die Kanalnummern bleiben dabei gleich.</p>
    {#if regional}
      <h3>Regionen</h3>
      {#if regionMap}
        <RegionMap map={regionMap} regions={data.regions} home={a.region} selected={extra} ontoggle={toggleRegion} />
      {/if}
      <p class="hint">{regionCount} Regionen, je eine Zone. Für GPS-Roaming kennt das Gerät höchstens {GPS_ROAMING_MAX} Bereiche –
        Anyway verteilt sie so, dass vor allem im eigenen Land die richtige Zone gilt.
        <button class="link" onclick={() => (a.extraRegions = undefined)}>Angrenzende Regionen wählen</button>
        · Regionsgrenzen: © EuroGeographics (Eurostat GISCO).</p>
      <label class="choice"><input type="checkbox" bind:checked={a.features.gpsRoamingOn} />
        <span><strong>GPS-Roaming gleich einschalten</strong>Das Gerät wechselt dann selbst zur Zone der Region, in der du bist –
          solange es an ist, lässt es keinen Wechsel der Zone bzw. Hauptseite von Hand zu („GPS Roaming working“).
          Aus: einschalten bei Bedarf im Menü oder per Taste „GPS-Roaming ein/aus“ (Seite Einstellungen).</span></label>
    {/if}
    <table class="zones">
      <thead><tr><th></th><th>Zone</th><th class="num">Kanäle</th><th class="num">Plätze</th><th></th></tr></thead>
      <tbody>
        {#each zoneRows as r, i (r.key)}
          <tr class:off={zoneOff.has(r.key) && r.key !== 'aprs'}>
            <td><input type="checkbox" checked={r.key === 'aprs' || !zoneOff.has(r.key)} disabled={r.key === 'aprs'}
                       onchange={() => toggleZone(r.key)} aria-label="{r.name} ins Gerät" /></td>
            <td>{r.name}{#if r.key === 'aprs'} <span class="hint">(bleibt, Seite B)</span>{/if}</td>
            <td class="num">{r.count}</td>
            <td class="num mono">{r.from === r.to ? pad(r.from) : `${pad(r.from)}–${pad(r.to)}`}</td>
            <td class="move">
              <button onclick={() => moveZone(i, -1)} disabled={i === 0} aria-label="{r.name} nach oben">↑</button>
              <button onclick={() => moveZone(i, 1)} disabled={i === zoneRows.length - 1} aria-label="{r.name} nach unten">↓</button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if a.zoneOrder || a.zonesOff?.length}
      <button class="link" onclick={() => { a.zoneOrder = undefined; a.zonesOff = undefined; }}>Alle Zonen in der vorgeschlagenen Reihenfolge</button>
    {/if}

  {:else if config}
    <h2>Deine Konfiguration</h2>
    <p>{[
      `${config.channels.length} Kanäle in ${config.zones.length} Zonen`,
      config.talkgroups.length && `${config.talkgroups.length} DMR-Sprechgruppen`,
      config.rxGroup && `RX-Gruppenliste mit ${config.rxGroup.talkgroups.length} Gruppen`,
      config.aprs && `APRS als ${config.aprs.callsign}-${config.aprs.ssid}`,
    ].filter(Boolean).join(', ')}.</p>
    {#each config.notes as n (n)}<p class="note">{n}</p>{/each}
    {#each config.zones as z (z.id)}
      <details>
        <summary><strong>{z.name}</strong> <span class="hint">({z.channelIds.length} Kanäle)</span></summary>
        <ul class="channels">
          {#each z.channelIds as cid (cid)}
            {@const c = config.channels.find((x) => x.id === cid)!}
            <li><span class="hint mono">{pad(c.number ?? 0)}</span> <span class="mono">{c.name.padEnd(16, ' ')}</span>
              <span class="hint mono">{c.rxMHz.toFixed(4)}{c.txMHz == null ? ' RX' : c.txMHz !== c.rxMHz ? ` ${(c.txMHz - c.rxMHz > 0 ? '+' : '')}${(c.txMHz - c.rxMHz).toFixed(1)}` : ''}</span></li>
          {/each}
        </ul>
      </details>
    {/each}
    <div class="row" style="margin-top: 1rem">
      <button onclick={download}>Konfiguration speichern (.json)</button>
      <button class="primary" disabled={radio.state !== 'connected' || writeBusy()} onclick={writeToRadio}>
        Ins Funkgerät schreiben
      </button>
      {#if radio.state !== 'connected'}<span class="hint">Zuerst oben rechts mit dem Funkgerät verbinden.</span>
      {:else if writeBusy()}<span class="hint">Ein Schreib- oder Prüfvorgang läuft noch.</span>{/if}
    </div>
    {#each writeNotes as n (n)}<p class="note">{n}</p>{/each}
    <WriteStatus kind="config" what="Kanäle und Zonen" done="Kanäle und Zonen stehen vollständig im Funkgerät." />
  {/if}
</section>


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
  .nav { display: flex; justify-content: space-between; margin: 0 0 1rem; }
  .sub.note ol { margin: 0.4rem 0 0; padding-left: 1.4rem; }
  .row { display: flex; gap: 0.6rem; align-items: center; }
  .row.wrap { flex-wrap: wrap; gap: 1.5rem; align-items: flex-end; }
  .scroll { max-height: 26rem; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius); }
  .scroll thead th { position: sticky; top: 0; background: var(--panel); }
  .link { background: none; border: 0; padding: 0; color: var(--accent); cursor: pointer; text-decoration: underline; font: inherit; }
  .channels { list-style: none; padding-left: 1rem; columns: 2; }
  .zones { margin: 0.8rem 0 0.4rem; }
  .zones td { padding: 0.25rem 0.6rem 0.25rem 0; }
  .zones tr.off td { color: var(--off); }
  .zones .move { white-space: nowrap; text-align: right; }
  .zones .move button { padding: 0.1em 0.55em; }
  h3 { margin: 0.8rem 0 0.4rem; font-size: 1rem; }
  .channels .mono { white-space: pre; }
  details { margin: 0.3rem 0; border: 1px solid var(--border); border-radius: var(--radius); padding: 0.45rem 0.8rem; }
  details[open] summary { margin-bottom: 0.4rem; }
  summary { cursor: pointer; }
  summary::marker { color: var(--accent-line); }
  .sub { margin: 0.2rem 0 1rem 2rem; }
  fieldset { border: 1px solid var(--border); border-radius: var(--radius); padding: 0.5rem 0.8rem; margin-top: 0.6rem; }
  .fix { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
  .choice.inline { margin: 0.2rem 0; }
  .places { list-style: none; padding-left: 0; margin: 0.4rem 0; }
  .places .link { background: none; border: 0; padding: 0.15rem 0; color: var(--accent); text-align: left; cursor: pointer; }
</style>
