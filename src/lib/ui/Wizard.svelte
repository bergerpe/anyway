<script lang="ts">
  import { APRS_MAX_FIXES, GPS_ROAMING_MAX, buildConfig, chosenTalkgroups, defaultAnswers, defaultExtraRegions, forDevice, memoryRegionsOf, repeaterKey, resolvePosition, selectRegional, selectRepeaters, LIMITS, type WizardAnswers } from '../planner';
  import { DEVICES, DEVICE_IDS, deviceOf, type DeviceId } from '../devices';
  import { current } from './current.svelte';
  import FileExport from './FileExport.svelte';
  import { CATALOG, NETS, NET_SOURCES, RX_GROUP_MAX, catalogGroup, hotspotPairs, hotspotPresets, inNets, isControl, isPrivate, tgName, type Net } from '../talkgroups';
  import { APRS_PATHS, APRS_TEXT_MAX, type AprsFix } from '../model/config';
  import { GEOCODE_ATTRIBUTION, geocode, type Place } from '../geocode';
  import { REGIONS, guessRegion, regionById } from '../model/regions';
  import { latLonToLocator, locatorToLatLon } from '../geo';
  import { data, ensureData } from '../data/store.svelte';
  import { radio } from '../radio/connection.svelte';
  import { SLOT, applyConfig, planRegions, tablesFor, usedRegions } from '../d890/configwrite';
  import { startTableWrite } from '../d890/writejob.svelte';
  import WriteStatus from './WriteStatus.svelte';
  import RegionMap from './RegionMap.svelte';
  import { loadAnswers, saveAnswers } from './storage';
  import { loadRegionMap, type RegionMapData } from '../data/repeaters';
  import { i18n, num, opt, tr } from '../i18n.svelte';

  let a = $state<WizardAnswers>(loadAnswers());
  $effect(() => saveAnswers($state.snapshot(a) as WizardAnswers));

  // Five steps for every radio: radio, about you, what you want (zones/groups), the channels Anyway puts together, result
  const steps = $derived(i18n.lang === 'en'
    ? ['Radio', 'About you', deviceOf(a.device).id === 'd890' ? 'Zones' : 'Groups', 'Channels', 'Result']
    : ['Gerät', 'Über dich', deviceOf(a.device).id === 'd890' ? 'Zonen' : 'Gruppen', 'Kanäle', 'Ergebnis']);
  const DEVICE = 0, ABOUT = 1, ZONES = 2, CHANNELS = 3;
  let step = $state(0);

  // Radio: decides which questions make sense and how the result gets into the radio
  const dev = $derived(deviceOf(a.device));
  /** Undefined until the user picks a radio (first visit) */
  const chosen = $derived(a.device ? dev.id : undefined);
  const eff = $derived(forDevice(a));
  const isD890 = $derived(dev.id === 'd890');
  function pickDevice(id: DeviceId) {
    a.device = id;
    current.device = id;
    const d = DEVICES[id];
    // Switch on what the radio can do, so the next steps start with a sensible suggestion
    if (d.modes.dstar && a.modes.dstar === undefined) a.modes.dstar = true;
    if (!d.modes.fm) a.modes.fm = false;
  }
  const transferLabel = (id: DeviceId) => ({
    usb: tr('USB-Kabel, direkt aus dem Browser', 'USB cable, straight from the browser'),
    'sd-card': tr('Dateien für die microSD-Karte', 'Files for the microSD card'),
    chirp: tr('Datei für CHIRP, Ferrite oder Spark Studio', 'File for CHIRP, Ferrite or Spark Studio'),
  })[DEVICES[id].transfer];
  const modeNames = (id: DeviceId) => [DEVICES[id].modes.fm && 'FM', DEVICES[id].modes.dmr && 'DMR', DEVICES[id].modes.dstar && 'D-STAR'].filter(Boolean).join(' · ');

  $effect(() => { void ensureData(); });

  // Suggest the region from the call sign as long as the user has not changed it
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
      (e) => (geoError = tr(`Standort nicht verfügbar: ${e.message}`, `Location not available: ${e.message}`)),
      { enableHighAccuracy: false, timeout: 15000 },
    );
  }

  // APRS: fixed positions
  let placeQuery = $state('');
  let places = $state<Place[]>([]);
  let placeError = $state<string | null>(null);
  let searching = $state(false);
  async function searchPlace() {
    placeError = null; searching = true;
    try {
      places = await geocode(placeQuery);
      if (!places.length) placeError = tr('Nichts gefunden.', 'Nothing found.');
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
      (p) => addFix(tr('Standort', 'Location'), p.coords.latitude, p.coords.longitude),
      (e) => (placeError = tr(`Standort nicht verfügbar: ${e.message}`, `Location not available: ${e.message}`)),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  const AMBIGUITY: [AprsFix['ambiguity'], string][] = $derived([[0, tr('genau (≈ 20 m)', 'exact (≈ 20 m)')], [1, '≈ 200 m'], [2, '≈ 2 km'], [3, '≈ 20 km']]);
  const coord = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(4)}° ${v < 0 ? neg : pos}`;

  const hasRegions = $derived(Object.values(data.regions).some((r) => r.country === a.region));
  const regional = $derived((a.zoning === 'regions' || !!dev.repeaterList) && hasRegions);
  const found = $derived(regional ? selectRegional(a, data.repeaters, data.regions) : selectRepeaters(a, data.repeaters));
  // Repeaters the user deselected in the step "Channels"
  const repOff = $derived(new Set(a.repeatersOff ?? []));
  const candidates = $derived(found.filter((c) => !repOff.has(repeaterKey(c.entry))));
  function toggleRepeater(key: string) {
    const next = new Set(repOff);
    if (next.has(key)) next.delete(key); else next.add(key);
    a.repeatersOff = [...next];
  }
  // Planning can throw on unsuitable data (e.g. no free channel numbers): show a message instead of a dead page
  const attempt = <T,>(f: () => T): { value: T | null; error: string | null } => {
    try { return { value: f(), error: null }; } catch (e) { return { value: null, error: (e as Error).message }; }
  };
  const none = { value: null, error: null };
  const built = $derived(step === steps.length - 1 ? attempt(() => buildConfig(a, candidates, data.common, new Date(), regional ? data.regions : {})) : none);
  const config = $derived(built.value);
  // Step "Channels": all zones in the chosen order, including deselected ones (without GPS roaming planning, which takes time)
  const drafted = $derived(step === CHANNELS ? attempt(() => buildConfig({ ...a, zonesOff: [] }, candidates, data.common, new Date(), regional ? data.regions : {}, { planRoaming: false })) : none);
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
  // Channels in the chosen zones against what the radio holds
  const usedChannels = $derived(zoneRows.filter((r) => r.key === 'aprs' || !zoneOff.has(r.key)).reduce((n, r) => n + r.count, 0));
  const channelLimit = $derived(isD890 ? LIMITS.channels : dev.channels);
  // Radios with a repeater list: regions whose repeaters also go into the memory channels
  const memoryRegions = $derived(new Set(memoryRegionsOf(a, data.regions)));
  function toggleMemoryRegion(code: string) {
    const next = new Set(memoryRegions);
    if (next.has(code)) next.delete(code); else next.add(code);
    a.memoryRegions = [...next];
  }
  const regionCount = $derived(new Set(found.map((c) => c.entry.nuts)).size);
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
    if (step === DEVICE) return !!a.device && (eff.modes.fm || eff.modes.dmr || !!eff.modes.dstar);
    if (step === ABOUT) return /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{1,4}$/i.test(a.callsign.trim()) && locatorValid;
    return true;
  });

  // Hotspot
  a.hotspot ??= defaultAnswers().hotspot;
  const hs = $derived(a.hotspot!);
  const presets = $derived(hotspotPresets(a.region));
  const pairs = $derived(hotspotPairs());
  const pairKey = (p: { rxMHz: number; txMHz: number }) => `${p.rxMHz}/${p.txMHz}`;
  let hsCustom = $state(a.hotspot?.kind === 'duplex'
    ? !hotspotPairs().some((p) => pairKey(p) === pairKey(a.hotspot!))
    : !hotspotPresets(a.region).some((p) => p.mhz === a.hotspot?.rxMHz));
  function setHotspot(kind: 'none' | 'simplex' | 'duplex') {
    hs.kind = kind;
    // Take a suitable suggestion when switching, own frequencies stay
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
  const mhz = (f: number) => num(f, 4);

  // Talk groups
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
  // Transmit groups for TS1/TS2 and the "hear" ticks (RX group list)
  const listenable = $derived(tgIds.filter((id) => !isControl(id)));
  const ts1Tg = $derived(a.txGroups?.ts1 != null && listenable.includes(a.txGroups.ts1) ? a.txGroups.ts1
    : listenable.includes(national) ? national : listenable[0] ?? national);
  const ts2Sel = $derived(typeof a.txGroups?.ts2 === 'number' && listenable.includes(a.txGroups.ts2) ? String(a.txGroups.ts2) : 'regional');
  const setTx = (ts: 'ts1' | 'ts2', v: string) => { a.txGroups = { ...(a.txGroups ?? {}), [ts]: v === 'regional' ? 'regional' : Number(v) }; };
  const hears = (id: number) => !isControl(id) && !(a.rxOff ?? []).includes(id);
  function toggleHear(id: number) {
    const off = new Set(a.rxOff ?? []);
    if (off.has(id)) off.delete(id); else off.add(id);
    a.rxOff = [...off];
  }
  const heardCount = $derived(listenable.filter((id) => hears(id)).length);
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
  const netsOf = (id: number) => { const g = catalogGroup(id); return g ? (['bm', 'plus'] as Net[]).filter((n) => g[n] != null).map((n) => NETS[n]).join(' · ') : tr('eigene', 'own'); };

  let writeNotes = $state<string[]>([]);
  async function writeToRadio() {
    if (!config) return;
    const cfg = $state.snapshot(config);
    const n = cfg.channels.length;
    const text = i18n.lang === 'en'
      ? `Write ${n} channels in ${cfg.zones.length} zones to the radio?\n\n` +
        'All channels, zones and scan lists in the radio are replaced (one scan list per zone). ' +
        (cfg.talkgroupsReplace ? `The talk groups are replaced by ${cfg.talkgroups.length} in the chosen order` : 'Talk groups are added') +
        (cfg.aprs ? `; APRS is set to ${cfg.aprs.callsign}-${cfg.aprs.ssid} (beacon ${cfg.aprs.beacon === 'gps' ? 'from GPS' : `"${cfg.aprs.fixes[cfg.aprs.beacon].name}"`}, every ${cfg.aprs.beaconIntervalS / 60} minutes, side B on channel APRS)` : '') +
        (cfg.roaming?.enabled ? '; roaming channels from the DMR repeaters replace the previous ones' : '') +
        (cfg.gpsRoaming ? `; GPS roaming with ${cfg.gpsRoaming.entries.length} areas replaces the previous one (${cfg.gpsRoaming.on ? 'switched on' : 'switched off'})` : '; a previous GPS roaming list is removed because its zones no longer exist') +
        '; settings, contacts and everything else stay.\n\n' +
        'The previous state is saved as an undo file first. The radio restarts afterwards.'
      : `${n} Kanäle in ${cfg.zones.length} Zonen ins Funkgerät schreiben?\n\n` +
        'Alle bisherigen Kanäle, Zonen und Scanlisten im Gerät werden ersetzt (je Zone eine Scanliste). ' +
        (cfg.talkgroupsReplace ? `Die Sprechgruppen werden durch ${cfg.talkgroups.length} in der gewählten Reihenfolge ersetzt` : 'Sprechgruppen werden ergänzt') +
        (cfg.aprs ? `; APRS wird auf ${cfg.aprs.callsign}-${cfg.aprs.ssid} eingestellt (Bake ${cfg.aprs.beacon === 'gps' ? 'aus GPS' : `„${cfg.aprs.fixes[cfg.aprs.beacon].name}“`}, alle ${cfg.aprs.beaconIntervalS / 60} Minuten, Seite B auf Kanal APRS)` : '') +
        (cfg.roaming?.enabled ? '; Roaming-Kanäle aus den DMR-Repeatern ersetzen die bisherigen' : '') +
        (cfg.gpsRoaming ? `; GPS-Roaming mit ${cfg.gpsRoaming.entries.length} Bereichen ersetzt das bisherige (${cfg.gpsRoaming.on ? 'eingeschaltet' : 'ausgeschaltet'})` : '; eine bisherige GPS-Roaming-Liste wird gelöscht, weil es ihre Zonen nicht mehr gibt') +
        '; Einstellungen, Kontakte und alles andere bleiben.\n\n' +
        'Vorher wird der bisherige Stand als Rückgängig-Datei gespeichert. Danach startet das Funkgerät neu.';
    if (!confirm(text)) return;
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

  // A repeater list can be missing or old when its source fails (tools/build_data.py)
  const countryData = $derived(data.index?.countries[a.region]);
  const listMissing = $derived(!!data.index && !countryData);
  const listAsOf = $derived(countryData?.asOf ? new Date(countryData.asOf).toLocaleDateString(i18n.lang === 'en' ? 'en-GB' : 'de-AT') : null);

  const modeLabel = (e: { fm?: boolean; dmr?: boolean; dstar?: boolean }) => [e.fm && 'FM', e.dmr && 'DMR', e.dstar && 'D-STAR'].filter(Boolean).join(' + ');
</script>

{#snippet dataNotice()}
  {#if listMissing}
    <p class="note">{tr(`Für ${regionById(a.region)?.name} gibt es derzeit keine Repeaterliste, weil die Quelle keine Daten liefert. Es fehlen daher alle Repeater dieses Landes; Simplexkanäle, APRS und PMR sind nicht betroffen.`,
      `There is currently no repeater list for ${opt(regionById(a.region)?.name ?? '')} because the source delivers no data. All repeaters of this country are therefore missing; simplex channels, APRS and PMR are not affected.`)}</p>
  {:else if listAsOf}
    <p class="note">{tr(`Die Repeaterliste für ${regionById(a.region)?.name} ist vom ${listAsOf}, weil die Quelle derzeit keine neuen Daten liefert.`,
      `The repeater list for ${opt(regionById(a.region)?.name ?? '')} dates from ${listAsOf} because the source currently delivers no new data.`)}</p>
  {/if}
{/snippet}

<ol class="progress" aria-label={tr('Schritte', 'Steps')}>
  {#each steps as s, i (i)}
    <li class:done={i < step} class:current={i === step}>
      <button disabled={i > step} onclick={() => (step = i)} aria-current={i === step ? 'step' : undefined}><b>{String(i + 1).padStart(2, '0')}</b> {s}</button>
    </li>
  {/each}
</ol>

<div class="nav">
  <button onclick={() => step--} disabled={step === 0}>{tr('Zurück', 'Back')}</button>
  {#if step < steps.length - 1}
    <button class="primary" onclick={() => step++} disabled={!canNext}>{tr('Weiter', 'Next')}</button>
  {/if}
</div>

<section class="card">
  {#if planError}<p class="note error">{tr('Die Konfiguration lässt sich so nicht erstellen', 'The configuration cannot be created like this')}: {planError}</p>{/if}
  {#if step === DEVICE}
    <h2>{tr('Willkommen bei Anyway', 'Welcome to Anyway')}</h2>
    <p>{tr('Welches Funkgerät möchtest du programmieren? Dieser Assistent stellt für jedes davon Kanäle und Zonen zusammen.', 'Which radio do you want to program? This wizard puts together channels and zones for each of them.')}</p>
    <div class="devices">
      {#each DEVICE_IDS as id (id)}
        <label class="device" class:on={chosen === id}>
          <input type="radio" name="device" checked={chosen === id} onchange={() => pickDevice(id)} />
          <span class="hint">{DEVICES[id].maker}</span>
          <strong>{DEVICES[id].name}</strong>
          <span class="mono">{modeNames(id)}</span>
          <span class="hint">{transferLabel(id)}</span>
        </label>
      {/each}
    </div>
    {#if !chosen}
    <p class="hint">{tr('Wähle zuerst dein Funkgerät, dann geht es weiter.', 'Choose your radio first, then continue.')}</p>
    {:else}
    <h3>{tr('Betriebsarten', 'Modes')}</h3>
    <label class="choice"><input type="checkbox" bind:checked={a.modes.fm} />
      <span><strong>Analog FM</strong>{tr('Der Klassiker: einfach, überall verbreitet. Ideal für den Einstieg.', 'The classic: simple and widespread. Ideal for getting started.')}</span></label>
    {#if dev.modes.dmr}
    <label class="choice"><input type="checkbox" bind:checked={a.modes.dmr} />
      <span><strong>DMR</strong>{tr('Digital, mit Sprechgruppen bis weltweit. Braucht eine DMR-ID.', 'Digital, with talk groups up to worldwide. Requires a DMR ID.')}</span></label>
    {/if}
    {#if dev.modes.dstar}
    <label class="choice"><input type="checkbox" checked={!!a.modes.dstar} onchange={(e) => (a.modes.dstar = e.currentTarget.checked)} />
      <span><strong>D-STAR</strong>{tr('Digital über Repeater und Reflektoren, weltweit über das Internet verbunden. Das Rufzeichen genügt als Kennung.', 'Digital via repeaters and reflectors, linked worldwide over the internet. Your call sign is your ID.')}</span></label>
    {/if}
    {#if !isD890}
    <p class="hint">{dev.transfer === 'chirp' ? tr('CHIRP-CSV überträgt nur analoge Kanäle.', 'CHIRP CSV carries analogue channels only.') : tr(`Das ${dev.name} kann ${modeNames(dev.id)}.`, `The ${dev.name} supports ${modeNames(dev.id)}.`)}</p>
    <!-- NXDN hidden for now (2026-12-06): no NXDN repeaters in the data, channels are not created -->
      {#if i18n.lang === 'en'}
        <p>In a few steps you get a basic configuration for your {dev.transfer === 'chirp' ? 'analogue radio' : dev.name}: repeaters near you and simplex channels,
          sorted into groups. Anyway creates {dev.transfer === 'sd-card' ? 'the files for the microSD card' : 'CSV files that CHIRP and the tools of many radios can read'};
          you import them yourself – the last step explains how.</p>
        {#if dev.repeaterList}<p>The {dev.name} gets all repeaters of your country and its neighbours in its repeater list,
          with their positions: in DR mode, "Near Repeater" shows the nearest ones wherever you are. The memory channels
          hold simplex, your hotspot and the repeaters of the regions you choose – for use without GPS.</p>{/if}
        <p class="note">New and not yet tested on every radio: please make a backup on the radio before importing and report anything unusual.</p>
      {:else}
        <p>In wenigen Schritten entsteht eine Grundkonfiguration für dein {dev.transfer === 'chirp' ? 'analoges Funkgerät' : dev.name}: Repeater in deiner Nähe und
          Simplexkanäle, sortiert in Gruppen. Anyway erstellt {dev.transfer === 'sd-card' ? 'die Dateien für die microSD-Karte' : 'CSV-Dateien, die CHIRP und die Programme vieler Geräte lesen'};
          den Import machst du selbst – wie, steht im letzten Schritt.</p>
        {#if dev.repeaterList}<p>Das {dev.name} bekommt alle Repeater deines Landes und der Nachbarländer in die Repeaterliste,
          mit Standort: Im DR-Betrieb zeigt „Near Repeater“ überall die nächsten an. In die Speicherkanäle kommen
          Simplex, dein Hotspot und die Repeater der Regionen, die du wählst – für den Betrieb ohne GPS.</p>{/if}
        <p class="note">Neu und noch nicht an jedem Gerät getestet: Vor dem Import bitte am Gerät sichern und Auffälligkeiten melden.</p>
      {/if}
    {:else if i18n.lang === 'en'}
      <p>In a few steps you get a basic configuration for your AT-D890UV: repeaters near you, simplex channels and,
        if you like, APRS and PMR for listening – sorted into clear zones.</p>
      <p>You can plan without the radio. Before anything is written to the radio later, Anyway always backs up the
        complete content first.</p>
      <p>Every channel has a fixed number that can be selected directly on the keypad: APRS on 0001, hotspot on
        0002/0003, simplex on 0017–0079, PMR446 1–16 on 0081–0096 and one block of 100 numbers per region (e.g. OE2
        Salzburg 0200–0299).</p>
      <p class="note">Alpha version for testing: before every write, Anyway saves the previous state as an undo file.
        Please report bugs and anything unusual.</p>
    {:else}
      <p>In wenigen Schritten entsteht eine Grundkonfiguration für dein AT-D890UV: Repeater in deiner Nähe, Simplexkanäle,
        auf Wunsch APRS und PMR zum Mithören – sortiert in übersichtliche Zonen.</p>
      <p>Du kannst ohne Funkgerät planen. Bevor später etwas ins Gerät geschrieben wird, sichert Anyway immer zuerst
        den kompletten Inhalt.</p>
      <p>Jeder Kanal hat einen festen Platz – am Gerät über den Ziffernblock direkt wählbar: APRS auf 0001, Hotspot auf 0002/0003,
        Simplex auf 0017–0079, PMR446 1–16 auf 0081–0096 und je Region ein Block zu 100 Plätzen (z. B. OE2 Salzburg 0200–0299).</p>
      <p class="note">Alpha-Version zum Testen: Vor jedem Schreiben speichert Anyway den bisherigen Stand als
        Rückgängig-Datei. Bitte Fehler und Auffälligkeiten melden.</p>
    {/if}
    {/if}

  {:else if step === ABOUT}
    <h2>{tr('Über dich', 'About you')}</h2>
    <label class="field">
      <span>{tr('Rufzeichen', 'Call sign')}</span>
      <input type="text" bind:value={a.callsign} oninput={onCallsign} placeholder={tr('z. B. OE2ABC', 'e.g. OE2ABC')} autocomplete="off"
             style="text-transform: uppercase; max-width: 14em" />
      <span class="hint">{dev.features.aprs ? tr('Erscheint im Display und wird für APRS verwendet.', 'Shown on the display and used for APRS.') : dev.modes.dstar ? tr('Deine Kennung bei D-STAR (MY) und Grundlage für den Hotspot.', 'Your D-STAR ID (MY) and the basis for the hotspot.') : tr('Steht in der gespeicherten Konfiguration (.json).', 'Stored in the saved configuration (.json).')}</span>
    </label>
    {#if eff.modes.dmr}
    <label class="field">
      <span>{tr('DMR-ID', 'DMR ID')} <span class="hint">(optional)</span></span>
      <input type="number" bind:value={a.dmrId} placeholder={tr('z. B. 2321234', 'e.g. 2321234')} style="max-width: 14em" />
      <span class="hint">{tr('Nur für DMR nötig. Noch keine? Kostenlos beantragen bei', 'Only needed for DMR. None yet? Apply for free at')}
        <a href="https://radioid.net" target="_blank" rel="noopener">radioid.net</a>.</span>
    </label>
    {/if}
    <h3>{tr('Standort', 'Location')}</h3>
    <label class="field">
      <span>{tr('Land', 'Country')}</span>
      <select bind:value={a.region} onchange={() => (regionTouched = true)} style="max-width: 20em">
        {#each REGIONS as r (r.id)}<option value={r.id}>{opt(r.name)}</option>{/each}
      </select>
      <span class="hint">{tr('Bestimmt Bandplan, Repeaterlisten und die nationale DMR-Sprechgruppe.', 'Determines band plan, repeater lists and the national DMR talk group.')}</span>
    </label>
    <label class="field">
      <span>{tr('Standort als Locator', 'Location as locator')}</span>
      <div class="row">
        <input type="text" bind:value={locatorInput} onchange={applyLocator} placeholder={tr('z. B. JN67NT', 'e.g. JN67NT')} style="max-width: 10em" />
        <button onclick={useGps}>{tr('Standort ermitteln', 'Find my location')}</button>
      </div>
      {#if !locatorValid}<span class="note">{tr('Kein gültiger Locator (z. B. JN67 oder JN67NT).', 'Not a valid locator (e.g. JN67 or JN67NT).')}</span>{/if}
      {#if geoError}<span class="note">{geoError}</span>{/if}
      <span class="hint">
        {#if a.locator}{tr(`Repeater werden um ${a.locator.toUpperCase()} gesucht.`, `Repeaters are searched around ${a.locator.toUpperCase()}.`)}
        {:else}{tr(`Ohne Angabe wird die Mitte von ${regionById(a.region)?.name} verwendet.`, `Without a location, the centre of ${opt(regionById(a.region)?.name ?? '')} is used.`)}{/if}
      </span>
    </label>
    {#if dev.features.hotspot && (eff.modes.dmr || eff.modes.dstar)}<h3>Hotspot</h3>{/if}
    {#if eff.modes.dstar && dev.features.hotspot}
      <label class="choice"><input type="checkbox" checked={hs.kind !== 'none'} onchange={(e) => setHotspot(e.currentTarget.checked ? 'simplex' : 'none')} />
        <span><strong>{tr('Eigener D-STAR-Hotspot', 'Own D-STAR hotspot')}</strong>{tr('Für deinen Hotspot (z. B. MMDVM mit Pi-Star) auf 70 cm: ein Speicherkanal in der Gruppe „Hotspot“ und ein Eintrag ganz oben in der Repeaterliste.', 'For your hotspot (e.g. MMDVM with Pi-Star) on 70 cm: a memory channel in the group "Hotspot" and an entry at the top of the repeater list.')}</span></label>
      {#if hs.kind !== 'none'}
        <div class="sub">
          <div class="row wrap">
            <label class="choice inline"><input type="radio" checked={hs.kind === 'simplex'} onchange={() => setHotspot('simplex')} name="hskind" />
              <span><strong>Simplex</strong>{tr('Eine Frequenz.', 'One frequency.')}</span></label>
            <label class="choice inline"><input type="radio" checked={hs.kind === 'duplex'} onchange={() => setHotspot('duplex')} name="hskind" />
              <span><strong>Duplex</strong>{tr('Getrennte Sende- und Empfangsfrequenz wie bei einem Repeater.', 'Separate transmit and receive frequency like a repeater.')}</span></label>
          </div>
          {#if hs.kind === 'simplex'}
            <div class="row wrap">
              <label class="field"><span>{tr('Frequenz', 'Frequency')}</span>
                <select value={hsCustom ? 'custom' : String(hs.rxMHz)} onchange={(e) => pickPreset(e.currentTarget.value)}>
                  {#each presets as p (p.mhz)}<option value={String(p.mhz)}>{mhz(p.mhz)} MHz – {p.label}</option>{/each}
                  <option value="custom">{tr('Eigene Frequenz …', 'Own frequency …')}</option>
                </select></label>
              {#if hsCustom}
                <label class="field"><span>MHz</span>
                  <input type="number" step="0.0125" min="430" max="440" bind:value={hs.rxMHz} oninput={() => (hs.txMHz = hs.rxMHz)} style="width: 9em" /></label>
              {/if}
            </div>
          {:else}
            <div class="row wrap">
              <label class="field"><span>{tr('Hotspot sendet (RX des Funkgeräts)', 'Hotspot transmits (radio RX)')}</span>
                <input type="number" step="0.0125" min="430" max="440" bind:value={hs.rxMHz} style="width: 9em" /></label>
              <label class="field"><span>{tr('Hotspot empfängt (TX des Funkgeräts)', 'Hotspot receives (radio TX)')}</span>
                <input type="number" step="0.0125" min="430" max="440" bind:value={hs.txMHz} style="width: 9em" /></label>
            </div>
          {/if}
          <label class="field"><span>{tr('Modul', 'Module')}</span>
            <select value={hs.dstarModule ?? 'B'} onchange={(e) => (hs.dstarModule = e.currentTarget.value)} style="width: 5em">
              {#each ['A', 'B', 'C', 'D', 'E'] as m (m)}<option value={m}>{m}</option>{/each}
            </select></label>
          <p class="hint">{tr(`In Pi-Star unter „D-Star Configuration“: „RPT1 Callsign“ = ${a.callsign.trim().toUpperCase() || 'RUFZEICHEN'} ${hs.dstarModule ?? 'B'} (meist B), „RPT2“ = Gateway G. Leistung Lo.`,
            `In Pi-Star under "D-Star Configuration": "RPT1 Callsign" = ${a.callsign.trim().toUpperCase() || 'CALLSIGN'} ${hs.dstarModule ?? 'B'} (usually B), "RPT2" = gateway G. Power Lo.`)}</p>
        </div>
      {/if}
    {/if}
    {#if eff.modes.dmr}
      <label class="choice"><input type="checkbox" checked={hs.kind !== 'none'} onchange={(e) => setHotspot(e.currentTarget.checked ? 'simplex' : 'none')} />
        <span><strong>{tr('Eigener DMR-Hotspot', 'Own DMR hotspot')}</strong>{tr('Kanal für deinen Hotspot (z. B. MMDVM mit Pi-Star) auf 70 cm, Platz 0002, Zone „Hotspot“.', 'Channel for your hotspot (e.g. MMDVM with Pi-Star) on 70 cm, number 0002, zone "Hotspot".')}</span></label>
      {#if hs.kind !== 'none'}
        <div class="sub">
          <div class="row wrap">
            <label class="choice inline"><input type="radio" checked={hs.kind === 'simplex'} onchange={() => setHotspot('simplex')} name="hskind" />
              <span><strong>Simplex</strong>{tr('Eine Frequenz.', 'One frequency.')}</span></label>
            <label class="choice inline"><input type="radio" checked={hs.kind === 'duplex'} onchange={() => setHotspot('duplex')} name="hskind" />
              <span><strong>Duplex</strong>{tr('Getrennte Sende- und Empfangsfrequenz wie bei einem Repeater – der Hotspot hört dich auch, während er sendet (z. B. „Trennen“ bei belegtem Kanal).', 'Separate transmit and receive frequency like a repeater – the hotspot hears you even while it transmits (e.g. "disconnect" on a busy channel).')}</span></label>
          </div>
          {#if hs.kind === 'simplex'}
            <div class="row wrap">
              <label class="field"><span>{tr('Frequenz', 'Frequency')}</span>
                <select value={hsCustom ? 'custom' : String(hs.rxMHz)} onchange={(e) => pickPreset(e.currentTarget.value)}>
                  {#each presets as p (p.mhz)}<option value={String(p.mhz)}>{mhz(p.mhz)} MHz – {p.label}</option>{/each}
                  <option value="custom">{tr('Eigene Frequenz …', 'Own frequency …')}</option>
                </select></label>
              {#if hsCustom}
                <label class="field"><span>MHz</span>
                  <input type="number" step="0.0125" min="430" max="440" bind:value={hs.rxMHz} oninput={() => (hs.txMHz = hs.rxMHz)} style="width: 9em" /></label>
              {/if}
            </div>
          {:else}
            <div class="row wrap">
              <label class="field"><span>{tr('Frequenzpaar', 'Frequency pair')}</span>
                <select value={hsCustom ? 'custom' : pairKey(hs)} onchange={(e) => pickPair(e.currentTarget.value)}>
                  {#each pairs as p (pairKey(p))}<option value={pairKey(p)}>{p.label}: {tr(`Hotspot sendet ${mhz(p.rxMHz)}, empfängt ${mhz(p.txMHz)} MHz`, `hotspot transmits ${mhz(p.rxMHz)}, receives ${mhz(p.txMHz)} MHz`)}</option>{/each}
                  <option value="custom">{tr('Eigene Frequenzen …', 'Own frequencies …')}</option>
                </select></label>
            </div>
            {#if hsCustom}
            <div class="row wrap">
              <label class="field"><span>{tr('Hotspot sendet (RX des Funkgeräts)', 'Hotspot transmits (radio RX)')}</span>
                <input type="number" step="0.0125" min="430" max="440" bind:value={hs.rxMHz} style="width: 9em" /></label>
              <label class="field"><span>{tr('Hotspot empfängt (TX des Funkgeräts)', 'Hotspot receives (radio TX)')}</span>
                <input type="number" step="0.0125" min="430" max="440" bind:value={hs.txMHz} style="width: 9em" /></label>
            </div>
            {/if}
            <p class="hint">{tr('In Pi-Star: „TXFrequency“ = Hotspot sendet, „RXFrequency“ = Hotspot empfängt. Die Paare bilden sich aus den acht IARU-Gateway-Frequenzen (1+5, 2+6, 3+7, 4+8), so liegen sie sauber getrennt. Eigene Frequenzen nicht auf Ein- oder Ausgänge von Repeatern legen – Anyway warnt, wenn ein Repeater aus der Liste dieselbe nutzt.', 'In Pi-Star: "TXFrequency" = hotspot transmits, "RXFrequency" = hotspot receives. The pairs are formed from the eight IARU gateway frequencies (1+5, 2+6, 3+7, 4+8), so they are cleanly separated. Do not put your own frequencies on repeater inputs or outputs – Anyway warns if a repeater from the list uses the same one.')}</p>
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
          <p class="hint">{tr(`Kanal 0002 „Hotspot TS${hs.timeslot ?? 1}“, Leistung Lo. Am Hotspot denselben Zeitschlitz einschalten (Pi-Star/MMDVM: „Slot${hs.timeslot ?? 1}=1“), bei BrandMeister die statischen Gruppen auf diesen Zeitschlitz legen.`,
            `Channel 0002 "Hotspot TS${hs.timeslot ?? 1}", power Lo. Enable the same time slot on the hotspot (Pi-Star/MMDVM: "Slot${hs.timeslot ?? 1}=1"), and put your static groups on this time slot on BrandMeister.`)}</p>
          {:else}
          <p class="hint">{tr('Zwei Kanäle wie bei einem Repeater, Leistung Lo: 0002 „Hotspot TS1“ und 0003 „Hotspot TS2“ senden auf die Gruppen, die du im Schritt „Zonen“ unter „Sprechgruppen“ für TS1 und TS2 wählst (Standard: Landesgruppe bzw. die Gruppe deines Bundeslands aus dem Rufzeichen); was du hörst, bestimmt die RX-Liste. Am Hotspot beide Zeitschlitze einschalten (Pi-Star/MMDVM: „Slot1=1“, „Slot2=1“) und bei BrandMeister die statischen Gruppen auf den passenden Zeitschlitz legen.', 'Two channels like a repeater, power Lo: 0002 "Hotspot TS1" and 0003 "Hotspot TS2" transmit on the groups you choose for TS1 and TS2 in the step "Zones" under "Talk groups" (default: national group or the group of your state from the call sign); what you hear is set by the RX list. Enable both time slots on the hotspot (Pi-Star/MMDVM: "Slot1=1", "Slot2=1") and put your static groups on the matching time slot on BrandMeister.')}</p>
          {/if}
        </div>
      {/if}
    {/if}

  {:else if step === ZONES}
    <h2>{isD890 ? tr('Welche Zonen möchtest du?', 'Which zones do you want?') : tr('Welche Gruppen möchtest du?', 'Which groups do you want?')}</h2>
    <h3>Repeater</h3>
    {#if dev.repeaterList}
      <p class="hint">{tr(`Alle Repeater deines Landes und der Nachbarländer kommen in die Repeaterliste des ${dev.name} (Near Repeater). Hier wählst du, welche Regionen zusätzlich als Gruppen in die Speicherkanäle kommen – für den Betrieb ohne GPS.`,
        `All repeaters of your country and its neighbours go into the repeater list of the ${dev.name} (Near Repeater). Here you choose which regions also go into the memory channels as groups – for use without GPS.`)}</p>
    {:else if hasRegions}
      <div class="row wrap" style="margin-bottom: 0.8rem">
        <label class="choice inline"><input type="radio" bind:group={a.zoning} value="radius" checked={a.zoning !== 'regions'} />
          <span><strong>{tr('Nach Umkreis', 'By radius')}</strong>{tr('Repeater rund um deinen Standort, Zonen „FM Repeater“ und „DMR Repeater“.', 'Repeaters around your location, zones "FM Repeater" and "DMR Repeater".')}</span></label>
        <label class="choice inline"><input type="radio" bind:group={a.zoning} value="regions" />
          <span><strong>{tr('Nach Regionen', 'By region')}</strong>{tr('Je Bundesland bzw. Region eine Zone – dein Land und die angrenzenden Regionen der Nachbarländer. Mit GPS-Roaming wechselt das Gerät unterwegs selbst zur passenden Zone.', 'One zone per state or region – your country and the adjacent regions of neighbouring countries. With GPS roaming the radio switches to the matching zone by itself on the move.')}</span></label>
      </div>
    {/if}
    {#if !regional}
    <div class="row wrap">
      <label class="field"><span>{tr('Umkreis', 'Radius')}: {a.radiusKm} km</span>
        <input type="range" min="10" max="300" step="10" bind:value={a.radiusKm} /></label>
    </div>
    {/if}
    {#if regional && dev.repeaterList}
      <h3>{tr('Regionen für die Speicherkanäle', 'Regions for the memory channels')}</h3>
      {#if regionMap}
        <RegionMap map={regionMap} regions={data.regions} home={a.region} selected={memoryRegions} ontoggle={toggleMemoryRegion} lockHome={false} />
      {/if}
      <p class="hint">{tr('Je gewählte Region eine Gruppe in den Speicherkanälen – für den Betrieb ohne GPS. Vorschlag: die Region deines Standorts. Alle Repeater stehen ohnehin in der Repeaterliste.',
        'One group in the memory channels per chosen region – for use without GPS. Suggestion: the region of your location. All repeaters are in the repeater list anyway.')}
        {#if a.memoryRegions}<button class="link" onclick={() => (a.memoryRegions = undefined)}>{tr('Nur die Region des Standorts', 'Only the region of the location')}</button>{/if}
        · {tr('Regionsgrenzen', 'Region boundaries')}: © EuroGeographics (Eurostat GISCO).</p>
    {:else if regional}
      <h3>{tr('Regionen', 'Regions')}</h3>
      {#if regionMap}
        <RegionMap map={regionMap} regions={data.regions} home={a.region} selected={extra} ontoggle={toggleRegion} />
      {/if}
      <p class="hint">{tr(`${regionCount} Regionen, je eine Zone. Für GPS-Roaming kennt das Gerät höchstens ${GPS_ROAMING_MAX} Bereiche – Anyway verteilt sie so, dass vor allem im eigenen Land die richtige Zone gilt.`,
        `${regionCount} regions, one zone each. For GPS roaming the radio supports at most ${GPS_ROAMING_MAX} areas – Anyway distributes them so that the right zone applies above all in your own country.`)}
        <button class="link" onclick={() => (a.extraRegions = undefined)}>{tr('Angrenzende Regionen wählen', 'Select adjacent regions')}</button>
        · {tr('Regionsgrenzen', 'Region boundaries')}: © EuroGeographics (Eurostat GISCO).</p>
      {#if dev.features.gpsRoaming}
      <label class="choice"><input type="checkbox" bind:checked={a.features.gpsRoamingOn} />
        <span><strong>{tr('GPS-Roaming gleich einschalten', 'Switch GPS roaming on right away')}</strong>{tr('Das Gerät wechselt dann selbst zur Zone der Region, in der du bist – solange es an ist, lässt es keinen Wechsel der Zone bzw. Hauptseite von Hand zu („GPS Roaming working“). Aus: einschalten bei Bedarf im Menü oder per Taste „GPS-Roaming ein/aus“ (Seite Einstellungen).', 'The radio then switches to the zone of the region you are in by itself – while it is on, it does not allow changing the zone or main side by hand ("GPS Roaming working"). Off: switch it on when needed in the menu or with the key "GPS roaming on/off" (page Settings).')}</span></label>
      {/if}
    {/if}
    <h3>{tr('Weitere Kanäle', 'More channels')}</h3>
    <label class="choice"><input type="checkbox" bind:checked={a.features.simplex} />
      <span><strong>{tr('Simplexkanäle', 'Simplex channels')}</strong>{tr('Direktverbindung ohne Repeater, inkl. Anruffrequenzen 145,500 und 433,500 MHz.', 'Direct contact without a repeater, incl. the calling frequencies 145.500 and 433.500 MHz.')}</span></label>
    {#if dev.features.aprs}
    <label class="choice"><input type="checkbox" bind:checked={a.features.aprs} />
      <span><strong>APRS</strong>{tr('Eigene Position auf 144,800 MHz aussenden (z. B. auf aprs.fi sichtbar). Seite B bleibt dafür auf dem Kanal „APRS“ und empfängt durchgehend, gesprochen wird auf Seite A.', 'Send your own position on 144.800 MHz (visible e.g. on aprs.fi). Side B stays on the channel "APRS" and receives continuously; you talk on side A.')}</span></label>
    {#if a.features.aprs}
      <div class="sub">
        <div class="row wrap">
          <label class="field"><span>SSID</span>
            <select bind:value={a.aprs.ssid}>
              {#each Array.from({ length: 16 }, (_, i) => i) as i (i)}
                <option value={i}>{a.callsign.trim().toUpperCase() || tr('RUF', 'CALL')}-{i}{i === 7 ? tr(' (Handfunk)', ' (handheld)') : i === 9 ? tr(' (Mobil)', ' (mobile)') : ''}</option>
              {/each}
            </select></label>
          <label class="field"><span>{tr('Pfad', 'Path')}</span>
            <select bind:value={a.aprs.path}>
              {#each APRS_PATHS as p (p)}
                <option value={p}>{p || tr('kein Pfad (nur direkt)', 'no path (direct only)')}{p === 'WIDE1-1' ? tr(' – empfohlen', ' – recommended') : ''}</option>
              {/each}
            </select></label>
          <label class="field"><span>{tr('Bake alle', 'Beacon every')}</span>
            <select bind:value={a.aprs.intervalMin}>
              {#each [5, 10, 15, 20, 30, 60] as m (m)}<option value={m}>{m} {tr('Minuten', 'minutes')}</option>{/each}
            </select></label>
        </div>
        <p class="hint">{tr('WIDE1-1 reicht in Europa: Der nächste Digipeater oder IGate gibt die Bake weiter. Weitere Sprünge belasten das Netz und sind deshalb nicht wählbar.', 'WIDE1-1 is enough in Europe: the nearest digipeater or IGate passes the beacon on. More hops load the network and are therefore not offered.')}</p>
        <label class="field"><span>{tr('Bakentext (Upload Text)', 'Beacon text (upload text)')}</span>
          <input type="text" bind:value={a.aprs.text} maxlength={APRS_TEXT_MAX} placeholder={tr('z. B. QRV 145,500 · Anyway', 'e.g. QRV 145.500 · Anyway')}
                 style="max-width: 24em" /></label>
        <p class="hint">{tr(`Erscheint als Kommentar zur Position, z. B. auf aprs.fi. Bis ${APRS_TEXT_MAX} Zeichen, ohne Umlaute; leer lassen für keinen Text.`, `Shown as a comment on the position, e.g. on aprs.fi. Up to ${APRS_TEXT_MAX} characters, no accented letters; leave empty for no text.`)}</p>

        <fieldset>
          <legend>{tr('Gesendete Position', 'Position sent')}</legend>
          <label class="choice inline"><input type="radio" bind:group={a.aprs.beacon} value="gps" />
            <span><strong>GPS</strong>{tr('Aktuelle Position, sobald das GPS sie kennt (im Freien).', 'Current position as soon as GPS knows it (outdoors).')}</span></label>
          {#each a.aprs.fixes as f, i (i)}
            <div class="fix">
              <label class="choice inline"><input type="radio" bind:group={a.aprs.beacon} value={i} />
                <span><input type="text" bind:value={f.name} maxlength="20" aria-label="Name" style="width: 10em" />
                  <span class="hint mono">FIX {i + 1} · {coord(f.lat, 'N', 'S')} {coord(f.lon, 'E', 'W')}</span></span></label>
              <select bind:value={f.ambiguity} aria-label={tr('Genauigkeit', 'Accuracy')}>
                {#each AMBIGUITY as [v, label] (v)}<option value={v}>{label}</option>{/each}
              </select>
              <button onclick={() => removeFix(i)} aria-label={tr('Entfernen', 'Remove')}>✕</button>
            </div>
          {/each}
          {#if a.aprs.fixes.length < APRS_MAX_FIXES}
            <div class="row" style="margin-top: 0.5rem">
              <input type="text" bind:value={placeQuery} placeholder={tr('Ort oder Adresse, z. B. Gaisberg', 'Place or address, e.g. Gaisberg')}
                     onkeydown={(e) => e.key === 'Enter' && searchPlace()} style="max-width: 18em" />
              <button onclick={searchPlace} disabled={searching || !placeQuery.trim()}>{tr('Suchen', 'Search')}</button>
              <button onclick={fixHere}>{tr('Aktueller Standort', 'Current location')}</button>
            </div>
            {#if places.length}
              <ul class="places">
                {#each places as p (p.name + p.lat)}
                  <li><button class="link" onclick={() => addFix(p.name, p.lat, p.lon)}>{p.name}</button></li>
                {/each}
              </ul>
            {/if}
            {#if placeError}<p class="note">{placeError}</p>{/if}
            <p class="hint">{tr(`Bis zu ${APRS_MAX_FIXES} feste Positionen, am Gerät wählbar als FIX 1–${APRS_MAX_FIXES}. Mit geringerer Genauigkeit wird nur die ungefähre Lage gesendet – etwa für den Wohnort. Ortssuche:`, `Up to ${APRS_MAX_FIXES} fixed positions, selectable on the radio as FIX 1–${APRS_MAX_FIXES}. With lower accuracy only the approximate location is sent – e.g. for your home. Place search:`)}
              <a href={GEOCODE_ATTRIBUTION.href} target="_blank" rel="noopener">{GEOCODE_ATTRIBUTION.text}</a>.</p>
          {/if}
        </fieldset>
      </div>
    {/if}
    {/if}
    {#if eff.modes.dmr}
      <label class="choice"><input type="checkbox" checked={a.features.roaming !== false} onchange={(e) => (a.features.roaming = e.currentTarget.checked)} />
        <span><strong>{tr('DMR-Roaming', 'DMR roaming')}</strong>{tr('Die DMR-Repeater in der Nähe als Roaming-Liste: Das Gerät sucht darin den stärksten Repeater – Sprechgruppe und Kanal bleiben.', 'The nearby DMR repeaters as a roaming list: the radio looks for the strongest repeater in it – talk group and channel stay.')}</span></label>
      {#if a.features.roaming !== false}
        <label class="choice sub"><input type="checkbox" bind:checked={a.features.autoRoaming} />
          <span><strong>{tr('Automatisch wechseln', 'Switch automatically')}</strong>{tr('Repeater regelmäßig prüfen (alle 30 s) und selbst wechseln, wenn er nicht mehr erreichbar ist. Aus: Roaming von Hand im Menü (Roaming) oder per Taste.', 'Check the repeater regularly (every 30 s) and switch by itself when it is no longer reachable. Off: roam by hand in the menu (Roaming) or with a key.')}</span></label>
      {/if}
    {/if}
    {#if dev.features.pmr}
    <label class="choice"><input type="checkbox" bind:checked={a.features.pmr} />
      <span><strong>PMR446</strong>{tr('Die 16 Jedermannfunk-Kanäle, Leistung immer Lo. Standardmäßig nur Empfang.', 'The 16 licence-free channels, power always Lo. Receive only by default.')}</span></label>
    {#if a.features.pmr}
      <label class="choice sub"><input type="checkbox" bind:checked={a.features.pmrTx} />
        <span><strong>{tr('Auf PMR446 auch senden', 'Also transmit on PMR446')}</strong>{tr('Das D890UV ist kein zugelassenes PMR-Gerät (abnehmbare Antenne, mehr als 0,5 W möglich) – Senden auf eigene Verantwortung.', 'The D890UV is not an approved PMR radio (detachable antenna, more than 0.5 W possible) – transmitting is at your own risk.')}</span></label>
      {#if a.features.pmrTx}
        <div class="sub note">
          {#if i18n.lang === 'en'}
          <strong>Caution, drawbacks for amateur radio:</strong> transmitting on PMR446 only works in device mode "00000"
          (extended frequencies). In this mode there is <strong>no VFO and no "Chan Set" menu</strong> – frequencies and
          channels can no longer be set on the radio. Every mode change also resets all settings, APRS and GPS roaming to
          factory state; write the settings and the wizard again afterwards. Back to amateur radio mode: as below, but
          select "00003". We recommend receiving PMR446 only.
          <br /><strong>If you still want to transmit</strong>, unlock the extended frequencies on the radio first:
          <ol>
            <li>Switch the radio off.</li>
            <li>Hold PTT and the number key "1".</li>
            <li>Switch the radio on and keep both keys pressed until "TEST MODE" appears on the display.</li>
            <li>Set the mode to "00000" with the knob.</li>
            <li>Switch the radio off.</li>
          </ol>
          {:else}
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
          {/if}
        </div>
      {/if}
    {/if}
    {/if}
    {#if isD890}
    <p class="hint">{tr('GPS, Bluetooth (TNC für APRS-Apps), Tasten und Anzeige stellst du auf der Seite „Einstellungen“ ein.', 'GPS, Bluetooth (TNC for APRS apps), keys and display are set on the page "Settings".')}</p>
    {/if}
    {#if eff.modes.dmr}
    <details class="tgsection">
    <summary><strong>{tr('Sprechgruppen', 'Talk groups')}</strong> <span class="hint">({tr(`${tgIds.length} Gruppen, ${heardCount} gehört · TS1 ${ts1Tg}, TS2 ${ts2Sel === 'regional' ? 'Bundesland' : ts2Sel}`, `${tgIds.length} groups, ${heardCount} heard · TS1 ${ts1Tg}, TS2 ${ts2Sel === 'regional' ? 'state' : ts2Sel}`)})</span></summary>
      <p class="hint">{tr('In dieser Reihenfolge stehen die Gruppen im Funkgerät – am Gerät wählst du eine andere Gruppe über die Kontakte, die wichtigsten gehören deshalb nach oben, „Trennen“ (4000) ganz oben.',
        'The groups appear in the radio in this order – on the radio you pick another group via the contacts, so the most important ones belong at the top, "disconnect" (4000) at the very top.')}</p>
      <div class="txgroups">
        <p class="hint">{tr('Je DMR-Repeater gibt es zwei Kanäle, beim Hotspot (Duplex) ebenso. Darauf senden sie:', 'Each DMR repeater gets two channels, as does a duplex hotspot. They transmit on:')}</p>
        <label>{tr('TS1 sendet auf', 'TS1 transmits on')}
          <select value={String(ts1Tg)} onchange={(e) => setTx('ts1', e.currentTarget.value)}>
            {#each listenable as id (id)}<option value={String(id)}>{id} · {tgName(id, nets, a.talkgroupNames)}</option>{/each}
          </select></label>
        <label>{tr('TS2 sendet auf', 'TS2 transmits on')}
          <select value={ts2Sel} onchange={(e) => setTx('ts2', e.currentTarget.value)}>
            <option value="regional">{tr('Bundesland des Repeaters (sonst 9 Lokal)', "the repeater's state (otherwise 9 local)")}</option>
            {#each listenable as id (id)}<option value={String(id)}>{id} · {tgName(id, nets, a.talkgroupNames)}</option>{/each}
          </select></label>
        <p class="hint">{tr('Ein Simplex-Hotspot sendet auf die Gruppe von TS1.', 'A simplex hotspot transmits on the TS1 group.')}</p>
      </div>
      <p class="hint">{tr(`„Hören“: Diese Gruppen kommen in die RX-Gruppenliste (bis ${RX_GROUP_MAX}) – das Funkgerät öffnet nur für sie den Lautsprecher, wenn der Repeater sie gerade überträgt. Welche Gruppen ein Repeater oder dein Hotspot überträgt, legt das Netz fest (BrandMeister: statische und dynamische Gruppen).`,
        `"Hear": these groups go into the RX group list (up to ${RX_GROUP_MAX}) – the radio opens the speaker only for them when the repeater carries them. Which groups a repeater or your hotspot carries is set by the network (BrandMeister: static and dynamic groups).`)}</p>
      <div class="row wrap" style="margin-bottom: 0.6rem">
        {#each Object.entries(NETS) as [n, label] (n)}
          <label class="choice inline"><input type="checkbox" checked={nets.includes(n as Net)} onchange={() => toggleNet(n as Net)} />
            <span><strong>{label}</strong></span></label>
        {/each}
      </div>
      <table class="zones tgs">
        <thead><tr><th class="num">TG</th><th>{tr('Name im Gerät', 'Name in the radio')}</th><th>{tr('Netz', 'Network')}</th><th>{tr('TS bei DMR+', 'TS on DMR+')}</th><th>{tr('Hören', 'Hear')}</th><th></th></tr></thead>
        <tbody>
          {#each tgIds as id, i (id)}
            {@const g = catalogGroup(id)}
            <tr>
              <td class="num mono">{id}</td>
              <td><input type="text" value={tgName(id, nets, a.talkgroupNames)} maxlength="16" style="width: 11em"
                         onchange={(e) => renameTg(id, e.currentTarget.value)} aria-label={tr(`Name von TG ${id}`, `Name of TG ${id}`)} />
                {#if isPrivate(id)}<span class="hint">{tr('privater Ruf', 'private call')}</span>{:else if isControl(id)}<span class="hint">{tr('nur senden', 'transmit only')}</span>{/if}</td>
              <td class="hint">{netsOf(id)}</td>
              <td class="hint">{g?.ts?.map((t) => `TS${t}`).join(' / ') ?? ''}</td>
              <td class="hear"><input type="checkbox" checked={hears(id)} disabled={isControl(id)} onchange={() => toggleHear(id)}
                         aria-label={tr(`TG ${id} hören`, `Hear TG ${id}`)} /></td>
              <td class="move">
                <button onclick={() => moveTg(i, -1)} disabled={i === 0} aria-label={tr(`TG ${id} nach oben`, `TG ${id} up`)}>↑</button>
                <button onclick={() => moveTg(i, 1)} disabled={i === tgIds.length - 1} aria-label={tr(`TG ${id} nach unten`, `TG ${id} down`)}>↓</button>
                <button onclick={() => removeTg(i)} aria-label={tr(`TG ${id} entfernen`, `Remove TG ${id}`)}>✕</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="hint">{tgIds.length} {tr('Gruppen', 'groups')}, {heardCount} {tr('davon gehört', 'heard')}{heardCount > RX_GROUP_MAX ? tr(` – nur die ersten ${RX_GROUP_MAX} kommen in die RX-Gruppenliste`, ` – only the first ${RX_GROUP_MAX} go into the RX group list`) : ''}.
        {#if a.talkgroups || a.talkgroupNames || a.txGroups || a.rxOff?.length}<button class="link" onclick={() => { a.talkgroups = undefined; a.talkgroupNames = undefined; a.txGroups = undefined; a.rxOff = undefined; }}>{tr(`Vorschlag für ${regionById(a.region)?.name} wiederherstellen`, `Restore suggestion for ${opt(regionById(a.region)?.name ?? '')}`)}</button>{/if}</p>
      <div class="row" style="margin-top: 0.6rem">
        <input type="text" bind:value={tgQuery} placeholder={tr('Gruppe suchen: Nummer oder Name, z. B. 2628 oder Bayern', 'Search group: number or name, e.g. 2628 or Bayern')} style="max-width: 24em" />
      </div>
      {#if tgResults.length || tgManual}
        <ul class="places">
          {#each tgResults as g (g.id)}
            <li><button class="link" onclick={() => { addTg(g.id); tgQuery = ''; }}>+ {g.id} {tgName(g.id, nets)}</button>
              <span class="hint">{netsOf(g.id)}</span></li>
          {/each}
          {#if tgManual}
            <li><button class="link" onclick={() => { addTg(tgManual!); tgQuery = ''; }}>+ {tr(`TG ${tgManual} von Hand hinzufügen`, `Add TG ${tgManual} manually`)}</button></li>
          {/if}
        </ul>
      {/if}
      <p class="hint">{tr('Gleiche Nummern können je Netz etwas anderes bedeuten (TG 1: BrandMeister lokal, DMR+ weltweit). Bei DMR+ liegen die Gruppen an den Repeatern fest auf TS1 oder TS2 (Spalte „TS bei DMR+“). Quellen:',
        'The same number can mean different things per network (TG 1: BrandMeister local, DMR+ worldwide). On DMR+ the groups are fixed to TS1 or TS2 at the repeaters (column "TS on DMR+"). Sources:')}
        <a href={NET_SOURCES.bm.href} target="_blank" rel="noopener">{NET_SOURCES.bm.text}</a>,
        <a href={NET_SOURCES.plus.href} target="_blank" rel="noopener">{NET_SOURCES.plus.text}</a>.</p>
    </details>
    {/if}

  {:else if step === CHANNELS}
    <h2>{tr('Deine Kanäle', 'Your channels')}</h2>
    {@render dataNotice()}
    {#if data.loading}<p>{tr('Repeaterlisten werden geladen …', 'Loading repeater lists …')}</p>{/if}
    {#if data.error}<p class="note">{tr('Repeaterlisten konnten nicht geladen werden', 'Repeater lists could not be loaded')}: {data.error}</p>{/if}
    <div class="row wrap">
      <label class="field"><span>{tr('Kanalname', 'Channel name')}</span>
        <select bind:value={a.naming}>
          <option value="call+name">{tr('Rufzeichen Technik Standort', 'Call sign mode location')} (OE2XZR 2A Gaisberg)</option>
          <option value="call">{tr('Rufzeichen Technik', 'Call sign mode')} (OE2XZR TS1)</option>
          <option value="name">{tr('Standort Technik', 'Location mode')} (Gaisberg 7A)</option>
        </select></label>
      {#if !regional}
        <label class="field"><span>{tr('Höchstens', 'At most')}</span>
          <input type="number" min="1" max={isD890 ? LIMITS.channels : dev.channels} bind:value={a.maxRepeaters} style="width: 6em" /></label>
      {/if}
    </div>
    {#if !isD890}<p class="hint">{tr(`Kanalnamen: höchstens ${dev.nameLength} Zeichen, ohne Umlaute.`, `Channel names: at most ${dev.nameLength} characters, no accented letters.`)}</p>{/if}
    {#if isD890}
    <p class="hint">{tr('Welche Zonen ins Gerät kommen und in welcher Reihenfolge – am Gerät blätterst du in dieser Folge durch. Die Kanalnummern bleiben dabei gleich.', 'Which zones go into the radio and in which order – on the radio you page through them in this order. The channel numbers stay the same.')}</p>
    {:else}
    <p class="hint">{tr(`Welche Gruppen in die Speicherkanäle kommen und in welcher Reihenfolge (das ${dev.name} hat höchstens ${dev.groups} Gruppen).`, `Which groups go into the memory channels and in which order (the ${dev.name} has at most ${dev.groups} groups).`)}</p>
    {/if}
    <table class="zones">
      <thead><tr><th></th><th>{isD890 ? 'Zone' : tr('Gruppe', 'Group')}</th><th class="num">{tr('Kanäle', 'Channels')}</th>{#if isD890}<th class="num">{tr('Plätze', 'Numbers')}</th>{/if}<th></th></tr></thead>
      <tbody>
        {#each zoneRows as r, i (r.key)}
          <tr class:off={zoneOff.has(r.key) && r.key !== 'aprs'}>
            <td><input type="checkbox" checked={r.key === 'aprs' || !zoneOff.has(r.key)} disabled={r.key === 'aprs'}
                       onchange={() => toggleZone(r.key)} aria-label={tr(`${r.name} ins Gerät`, `${r.name} into the radio`)} /></td>
            <td>{r.name}{#if r.key === 'aprs'} <span class="hint">{tr('(bleibt, Seite B)', '(stays, side B)')}</span>{/if}</td>
            <td class="num">{r.count}</td>
            {#if isD890}<td class="num mono">{r.from === r.to ? pad(r.from) : `${pad(r.from)}–${pad(r.to)}`}</td>{/if}
            <td class="move">
              <button onclick={() => moveZone(i, -1)} disabled={i === 0} aria-label={tr(`${r.name} nach oben`, `${r.name} up`)}>↑</button>
              <button onclick={() => moveZone(i, 1)} disabled={i === zoneRows.length - 1} aria-label={tr(`${r.name} nach unten`, `${r.name} down`)}>↓</button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p class="hint"><strong>{tr(`${usedChannels} von ${channelLimit} Kanälen belegt`, `${usedChannels} of ${channelLimit} channels used`)}</strong>{#if !isD890}&nbsp;· {tr(`höchstens ${dev.groups} Gruppen`, `at most ${dev.groups} groups`)}{/if}</p>
    {#if a.zoneOrder || a.zonesOff?.length}
      <button class="link" onclick={() => { a.zoneOrder = undefined; a.zonesOff = undefined; }}>{tr('Alle Zonen in der vorgeschlagenen Reihenfolge', 'All zones in the suggested order')}</button>
    {/if}
    <h3>Repeater</h3>
    <p class="hint">{found.length} {tr('Repeater gefunden', 'repeaters found')}{position ? ` ${tr('um', 'around')} ${latLonToLocator(position).toUpperCase()}` : ''}{repOff.size ? tr(`, ${found.length - candidates.length} abgewählt`, `, ${found.length - candidates.length} deselected`) : ''}.
      {tr('Häkchen weg: Der Repeater kommt nicht ins Gerät.', 'Untick: the repeater does not go into the radio.')}
      {#if a.repeatersOff?.length}<button class="link" onclick={() => (a.repeatersOff = undefined)}>{tr('Alle wieder wählen', 'Select all again')}</button>{/if}</p>
    {#if found.length}
      <div class="scroll">
        <table>
          <thead><tr><th></th><th>{tr('Rufzeichen', 'Call sign')}</th><th>{tr('Standort', 'Location')}</th><th>{tr('Art', 'Mode')}</th><th class="num">RX MHz</th><th class="num">{tr('Ablage', 'Offset')}</th><th>{tr('Ton / CC', 'Tone / CC')}</th><th class="num">km</th></tr></thead>
          <tbody>
            {#each found as { entry: e, distanceKm } (e.call + String(e.rx))}
              {@const key = repeaterKey(e)}
              <tr class:off={repOff.has(key)}>
                <td><input type="checkbox" checked={!repOff.has(key)} onchange={() => toggleRepeater(key)} aria-label={tr(`${e.call} ins Gerät`, `${e.call} into the radio`)} /></td>
                <td class="mono">{e.call}</td>
                <td>{e.name ?? e.place ?? ''}</td>
                <td>{modeLabel(e)}</td>
                <td class="num mono">{e.rx.toFixed(4)}</td>
                <td class="num mono">{(e.tx - e.rx).toFixed(1)}</td>
                <td>{e.ctcssTx ? `${e.ctcssTx} Hz` : ''}{e.dmr && eff.modes.dmr ? `${e.ctcssTx ? ' · ' : ''}CC ${e.cc ?? '?'}` : ''}</td>
                <td class="num">{Math.round(distanceKm)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}

  {:else if config}
    <h2>{tr('Deine Konfiguration', 'Your configuration')}{isD890 ? '' : ` · ${dev.name}`}</h2>
    <p>{[
      isD890 ? tr(`${config.channels.length} Kanäle in ${config.zones.length} Zonen`, `${config.channels.length} channels in ${config.zones.length} zones`)
        : tr(`${config.channels.length} Kanäle in ${config.zones.length} Gruppen`, `${config.channels.length} channels in ${config.zones.length} groups`),
      config.talkgroups.length && tr(`${config.talkgroups.length} DMR-Sprechgruppen`, `${config.talkgroups.length} DMR talk groups`),
      config.rxGroup && tr(`RX-Gruppenliste mit ${config.rxGroup.talkgroups.length} Gruppen`, `RX group list with ${config.rxGroup.talkgroups.length} groups`),
      config.aprs && tr(`APRS als ${config.aprs.callsign}-${config.aprs.ssid}`, `APRS as ${config.aprs.callsign}-${config.aprs.ssid}`),
    ].filter(Boolean).join(', ')}.</p>
    {#each config.notes as n (n)}<p class="note">{n}</p>{/each}
    {#each config.zones as z (z.id)}
      <details>
        <summary><strong>{z.name}</strong> <span class="hint">({z.channelIds.length} {tr('Kanäle', 'channels')})</span></summary>
        <ul class="channels">
          {#each z.channelIds as cid (cid)}
            {@const c = config.channels.find((x) => x.id === cid)!}
            <li>{#if isD890}<span class="hint mono">{pad(c.number ?? 0)}</span> {/if}<span class="mono">{c.name.padEnd(dev.nameLength, ' ')}</span>
              <span class="hint mono">{c.rxMHz.toFixed(4)}{c.txMHz == null ? ' RX' : c.txMHz !== c.rxMHz ? ` ${(c.txMHz - c.rxMHz > 0 ? '+' : '')}${(c.txMHz - c.rxMHz).toFixed(1)}` : ''}</span></li>
          {/each}
        </ul>
      </details>
    {/each}
    {#if !isD890}
      <FileExport {config} answers={eff} {dev} repeaters={data.repeaters} regions={data.regions} />
      <p style="margin-top: 1rem"><button onclick={download}>{tr('Konfiguration speichern (.json)', 'Save configuration (.json)')}</button></p>
    {:else}
    <div class="row" style="margin-top: 1rem">
      <button onclick={download}>{tr('Konfiguration speichern (.json)', 'Save configuration (.json)')}</button>
      <button class="primary" disabled={radio.state !== 'connected' || radio.busy} onclick={writeToRadio}>
        {tr('Ins Funkgerät schreiben', 'Write to radio')}
      </button>
      {#if radio.state !== 'connected'}<span class="hint">{tr('Zuerst oben rechts mit dem Funkgerät verbinden.', 'First connect to the radio at the top right.')}</span>
      {:else if radio.busy}<span class="hint">{tr('Ein Lese- oder Schreibvorgang läuft noch.', 'A read or write is still running.')}</span>{/if}
    </div>
    {#each writeNotes as n (n)}<p class="note">{n}</p>{/each}
    <WriteStatus kind="config" what={tr('Kanäle und Zonen', 'channels and zones')} done={tr('Kanäle und Zonen stehen vollständig im Funkgerät.', 'Channels and zones are completely in the radio.')} />
    {/if}
  {/if}
</section>


<style>
  .devices { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: 0.6rem; margin: 0.6rem 0 1.2rem; }
  .device { display: flex; flex-direction: column; gap: 0.15rem; padding: 0.7rem 0.9rem; border: 1px solid var(--border);
            border-radius: var(--radius); cursor: pointer; }
  .device.on { border-color: var(--accent-line); box-shadow: inset 0 0 0 1px var(--accent-line); }
  .device input { position: absolute; opacity: 0; pointer-events: none; }
  .device:focus-within { outline: 2px solid var(--accent-line); outline-offset: 2px; }
  .txgroups { display: grid; gap: 0.4rem; margin: 0.6rem 0 0.9rem; padding: 0.6rem 0.9rem; border: 1px solid var(--border); border-radius: var(--radius); }
  .txgroups p { margin: 0; }
  .txgroups label { display: flex; gap: 0.8rem; align-items: center; flex-wrap: wrap; }
  .txgroups select { max-width: 22rem; }
  .hear { text-align: center; }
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
  .zones tr.off td, .scroll tr.off td { color: var(--off); }
  .zones .move { white-space: nowrap; text-align: right; }
  .zones .move button { padding: 0.1em 0.55em; }
  h3 { margin: 0.8rem 0 0.4rem; font-size: 1rem; }
  .tgsection { margin-top: 0.8rem; }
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
