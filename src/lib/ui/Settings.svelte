<script lang="ts">
  // Einstellungen, nach Gruppen. Geschrieben wird nur die Einstellungs-Tabelle; Kanäle, Zonen usw. bleiben.
  import { AUTO_OFF, BLUETOOTH_MODES, COLOR_CSS, GPS_SYSTEMS, POWER_SAVE, STARTUP_SCREEN, STARTUP_TEXT_MAX, TIME_ZONES, BACKLIGHT, CALL_DISPLAY, DIGI_IDLE, DIGI_MONITOR, STEPS_KHZ, STE_CTCSS, STE_NO_SIGNAL, TBST_HZ, TOT_MAX_INDEX, MIC_GAIN, TALK_PERMIT, COLOR_PACKAGES, KEYS, KEY_FUNCTIONS, KEY_HINT, LAST_CALLER, applyAllSettings, settingsTables, defaultSettings as baseDefaults, type RadioSettings } from '../d890/settingswrite';
  import { SLOT, planRegions, usedRegions } from '../d890/configwrite';
  import { AM_MAX, FM_MAX } from '../d890/broadcast';
  import { startTableWrite, writeBusy } from '../d890/writejob.svelte';
  import { radio } from '../radio/connection.svelte';
  import WriteStatus from './WriteStatus.svelte';
  import LcdPreview from './LcdPreview.svelte';
  import { WIZARD_KEY } from './storage';

  const KEY = 'anyway.settings.v1';
  // Ohne APRS im Assistenten: PF2 kurz Talk Around statt APRS senden
  function defaultSettings(): RadioSettings {
    let d = baseDefaults();
    try {
      const w = JSON.parse(localStorage.getItem(WIZARD_KEY) ?? 'null');
      if (w?.callsign) d = baseDefaults(String(w.callsign).trim());
      if (w && !w.features?.aprs) d.keys.keys.PF2[0] = 3;
    } catch { /* Standard */ }
    return d;
  }
  const load = (): RadioSettings => {
    const d = defaultSettings();
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (s?.display) return {
        ...d, ...s,
        display: { ...d.display, ...s.display, dmrInfo: { ...d.display.dmrInfo, ...s.display.dmrInfo } },
        audio: { ...d.audio, ...s.audio },
        operation: { ...d.operation, ...s.operation },
        startup: { ...d.startup, ...s.startup },
        gps: { ...d.gps, ...s.gps },
        power: { ...d.power, ...s.power },
        broadcast: { ...d.broadcast, ...s.broadcast },
        keys: { ...d.keys, ...s.keys, keys: { ...d.keys.keys, ...s.keys?.keys } },
        bluetooth: { ...d.bluetooth, ...s.bluetooth },
      };
    } catch { /* Standard */ }
    return d;
  };
  let s = $state<RadioSettings>(load());
  $effect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* egal */ } });

  const d = $derived(s.display);
  const pkg = $derived(COLOR_PACKAGES.find((p) => p.id === d.colors) ?? COLOR_PACKAGES[0]);
  function choosePackage(id: string) {
    s.display.colors = id;
    const p = COLOR_PACKAGES.find((x) => x.id === id);
    // Nachtpaket dimmt; beim Wechsel weg davon wieder normal (Vorgaben)
    if (p?.night) { s.display.nightMode = true; s.display.brightness = 1; }
    else if (s.display.nightMode) { s.display.nightMode = false; s.display.brightness = baseDefaults().display.brightness; }
  }

  const seconds = Array.from({ length: 30 }, (_, i) => i + 1);

  async function write() {
    const snap = $state.snapshot(s) as RadioSettings;
    if (!confirm('Einstellungen ins Funkgerät schreiben?\n\nNur die Einstellungs-Tabelle wird geändert; Kanäle, Zonen, '
      + 'Kontakte und APRS bleiben. Vorher wird der bisherige Stand als Rückgängig-Datei gespeichert. Danach startet das Funkgerät neu.')) return;
    await startTableWrite('settings', settingsTables(snap), SLOT,
      (old) => planRegions(applyAllSettings(old, snap), old),
      (old) => [...old].flatMap(([a, t]) => usedRegions(a, t)),
      'd890uv-einstellungen-vorher');
  }
</script>

<h2>Einstellungen</h2>
<p class="hint">Nur, was im Amateurfunk zählt. Alles, was hier nicht steht, bleibt im Funkgerät, wie es ist.</p>

<section class="card">
  <h3>Anzeige</h3>
  <div class="cols">
    <div>
      <span class="label">Farben</span>
      <div class="packages">
        {#each COLOR_PACKAGES as p (p.id)}
          <label class="pkg" class:active={d.colors === p.id}>
            <input type="radio" name="colors" checked={d.colors === p.id} onchange={() => choosePackage(p.id)} />
            <span class="swatches">
              {#each [p.channel[0], p.zone[0], p.channel[1], p.zone[1]] as c, i (i)}<i style="background:{COLOR_CSS[c]}"></i>{/each}
            </span>
            <span><strong>{p.label}</strong><span class="hint">{p.hint}</span></span>
          </label>
        {/each}
      </div>
    </div>

    <!-- Vorschau nach dem Bild der Bedienungsanleitung (4.1 LCD) -->
    <div class="preview"><LcdPreview d={s.display} {pkg} gps={s.gps.on} bluetooth={s.bluetooth.mode > 0} /></div>
  </div>

  <div class="grid">
    <label class="field"><span>Helligkeit</span>
      <select bind:value={s.display.brightness}>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>Beleuchtung aus nach</span>
      <select bind:value={s.display.backlight}>{#each BACKLIGHT as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Nachleuchten beim Senden</span>
      <select bind:value={s.display.txBacklightS}><option value={0}>aus</option>{#each seconds as v (v)}<option value={v}>{v} s</option>{/each}</select></label>
    <label class="field"><span>Nachleuchten beim Empfang</span>
      <select bind:value={s.display.rxBacklightS}><option value={0}>immer</option>{#each seconds as v (v)}<option value={v}>{v} s</option>{/each}</select></label>
    <label class="field"><span>Anrufer bei DMR</span>
      <select bind:value={s.display.lastCaller}>{#each LAST_CALLER as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Anrufer anzeigen</span>
      <select bind:value={s.display.callDisplay}>{#each CALL_DISPLAY as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
  </div>
  <div class="checks">
    <label><input type="checkbox" bind:checked={s.display.nightMode} /> Nachtmodus (im Standby gedimmt)</label>
    <label><input type="checkbox" bind:checked={s.display.subChannel} /> Seite B anzeigen <span class="hint">(für APRS auf B nötig)</span></label>
    <label><input type="checkbox" bind:checked={s.display.showFrequency} /> Frequenz statt Kanalname</label>
    <label><input type="checkbox" bind:checked={s.display.showTime} /> Uhrzeit anzeigen</label>
    <label><input type="checkbox" bind:checked={s.display.dmrInfo.type} /> Kanaltyp (DMR/ANA)</label>
    <label><input type="checkbox" bind:checked={s.display.dmrInfo.slot} /> Zeitschlitz</label>
    <label><input type="checkbox" bind:checked={s.display.dmrInfo.colorCode} /> Color Code</label>
  </div>
</section>

<section class="card">
  <h3>Funkbetrieb</h3>
  <div class="grid">
    <label class="field"><span>Rauschsperre A</span>
      <select bind:value={s.operation.squelchA}><option value={0}>aus</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>Rauschsperre B</span>
      <select bind:value={s.operation.squelchB}><option value={0}>aus</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>Kanalraster im VFO</span>
      <select bind:value={s.operation.step}>{#each STEPS_KHZ as l, i (i)}<option value={i}>{l} kHz</option>{/each}</select></label>
    <label class="field"><span>Sendezeitbegrenzung</span>
      <select bind:value={s.operation.tot}>{#each Array.from({ length: TOT_MAX_INDEX + 1 }, (_, i) => i) as i (i)}<option value={i}>{i ? `${i * 30} s` : 'aus'}</option>{/each}</select></label>
    <label class="field"><span>Tonruf</span>
      <select bind:value={s.operation.tbst}>{#each TBST_HZ as hz, i (i)}<option value={i}>{hz} Hz</option>{/each}</select></label>
    <label class="field"><span>Digital Monitor</span>
      <select bind:value={s.operation.digitalMonitor}>{#each DIGI_MONITOR as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>STE bei CTCSS</span>
      <select bind:value={s.operation.steCtcss}>{#each STE_CTCSS as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>STE ohne Subton</span>
      <select bind:value={s.operation.steNoSignal}>{#each STE_NO_SIGNAL as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
  </div>
  <div class="checks">
    <label><input type="checkbox" bind:checked={s.operation.totWarning} /> Warnton vor Ablauf der Sendezeit</label>
    <label><input type="checkbox" bind:checked={s.operation.txPowerAgc} /> Sendeleistung automatisch senken (TX Power AGC)</label>
  </div>
  <p class="hint">STE (Squelch Tail Elimination) verhindert das Rauschen nach einer Aussendung: bei CTCSS schließt die Rauschsperre
    mit dem Wegfall des Subtons, ohne Subton hängt das Gerät einen kurzen Ton an, auf den Gegenstationen stumm schalten.
    Den Rauschschwanz eines Repeaters selbst kann STE nicht entfernen.</p>
</section>

<section class="card">
  <h3>Töne und Lautstärke</h3>
  <div class="grid">
    <label class="field"><span>Höchstlautstärke</span>
      <select bind:value={s.audio.maxVolume}>{#each [1, 2, 3, 4, 5, 6, 7, 8] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>Höchstlautstärke Kopfhörer</span>
      <select bind:value={s.audio.maxHeadphone}>{#each [1, 2, 3, 4, 5, 6, 7, 8] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>Sprecherlaubnis-Ton</span>
      <select bind:value={s.audio.talkPermit}>{#each TALK_PERMIT as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Kanal-frei-Ton digital</span>
      <select bind:value={s.audio.digitalIdleTone}>{#each DIGI_IDLE as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Mikrofon DMR</span>
      <select bind:value={s.audio.micDmr}>{#each MIC_GAIN as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Mikrofon analog</span>
      <select bind:value={s.audio.micAnalog}>{#each MIC_GAIN as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Rauschunterdrückung RX</span>
      <select bind:value={s.audio.rxNoiseReduction}><option value={0}>aus</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>Rauschunterdrückung TX</span>
      <select bind:value={s.audio.txNoiseReduction}><option value={0}>aus</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
  </div>
  <div class="checks">
    <label><input type="checkbox" bind:checked={s.audio.keyTone} /> Tastenton</label>
    <label><input type="checkbox" bind:checked={s.audio.startupSound} /> Einschaltton</label>
    <label><input type="checkbox" bind:checked={s.audio.analogIdleTone} /> Kanal-frei-Ton analog</label>
    <label><input type="checkbox" bind:checked={s.audio.smsRing} /> Ton bei SMS</label>
    <label><input type="checkbox" bind:checked={s.audio.callRing} /> Ton bei Anruf</label>
    <label><input type="checkbox" bind:checked={s.audio.drc} /> Lautheitsausgleich RX (DRC)</label>
  </div>
  <p class="hint">Rauschunterdrückung: je höher die Stufe, desto mehr verzerrt die Sprache.</p>
</section>

<section class="card">
  <h3>Tasten</h3>
  <table class="keys">
    <thead><tr><th>Taste</th><th>kurz drücken</th><th>lang drücken</th></tr></thead>
    <tbody>
      {#each KEYS as k (k)}
        <tr>
          <td><strong>{k}</strong> <span class="hint">{KEY_HINT[k]}</span></td>
          {#each [0, 1] as i (i)}
            <td><select bind:value={s.keys.keys[k][i]} aria-label="{k} {i ? 'lang' : 'kurz'}">
              {#each KEY_FUNCTIONS as [n, label] (n)}<option value={n}>{label}</option>{/each}
            </select></td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
  {#each KEYS.filter((k) => s.keys.keys[k][0] === 18 && s.keys.keys[k][1] !== 0) as k (k)}
    <p class="hint">{k}: Monitor wirkt, solange die Taste gedrückt ist – der lange Druck kommt daher nicht zum Zug.</p>
  {/each}
  <div class="grid">
    <label class="field"><span>Langer Druck ab</span>
      <select bind:value={s.keys.longPressS}>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v} s</option>{/each}</select></label>
    <label class="field"><span>Tastensperre</span>
      <select bind:value={s.keys.autoLock}><option value={false}>von Hand</option><option value={true}>automatisch</option></select></label>
  </div>
</section>

<section class="card">
  <h3>Sicherheit</h3>
  <label><input type="checkbox" bind:checked={s.gpsReply} /> Andere DMR-Stationen dürfen meine Position abfragen</label>
  <p class="hint">Fernabschaltung (Remote Kill) und Fernüberwachung (Remote Monitor) aus dem Betriebsfunk schaltet
    Anyway immer ab.</p>
</section>

<section class="card">
  <h3>Einschalten</h3>
  <div class="grid">
    <label class="field"><span>Anzeige beim Einschalten</span>
      <select bind:value={s.startup.screen}>{#each STARTUP_SCREEN as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Text Zeile 1</span>
      <input type="text" bind:value={s.startup.text[0]} maxlength={STARTUP_TEXT_MAX} /></label>
    <label class="field"><span>Text Zeile 2</span>
      <input type="text" bind:value={s.startup.text[1]} maxlength={STARTUP_TEXT_MAX} /></label>
  </div>
  <p class="hint">„Eigenes Bild“ zeigt das Bild von der Seite „Startbild“. Text: je Zeile bis {STARTUP_TEXT_MAX} Zeichen, ohne Umlaute.</p>
</section>

<section class="card">
  <h3>GPS und Zeit</h3>
  <div class="grid">
    <label class="field"><span>Satellitensysteme</span>
      <select bind:value={s.gps.systems}>{#each GPS_SYSTEMS as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Zeitzone</span>
      <select bind:value={s.gps.timeZone}>{#each TIME_ZONES as [v, l] (v)}<option value={v}>{l}</option>{/each}</select></label>
  </div>
  <div class="checks"><label><input type="checkbox" bind:checked={s.gps.on} /> GPS an</label></div>
  <p class="hint">Die Uhrzeit kommt vom GPS. Auf Sommerzeit stellt das Gerät nicht selbst um – dafür die Zeitzone wechseln.</p>
</section>

<section class="card">
  <h3>Bluetooth</h3>
  <div class="grid">
    <label class="field"><span>Bluetooth</span>
      <select bind:value={s.bluetooth.mode}>{#each BLUETOOTH_MODES as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
  </div>
  {#if s.bluetooth.mode === 2}
    <p class="hint">KISS-TNC: Eine App auf dem Smartphone (z. B. APRSdroid, Einstellung „Bluetooth TNC“, Protokoll KISS) koppelt sich
      mit dem Funkgerät und sendet und empfängt APRS-Nachrichten und Baken über dessen Sender. Die APRS-Frequenz kommt aus dem
      Kanal; Seite B auf „APRS“ (Assistent) passt dafür. Koppeln am Gerät: Menü → Bluetooth.</p>
  {:else}
    <p class="hint">Aus spart Strom. „An“ für Headsets und Lautsprecher-Mikrofone, „KISS-TNC“ für APRS-Apps am Smartphone.</p>
  {/if}
</section>

<section class="card">
  <h3>Strom sparen</h3>
  <div class="grid">
    <label class="field"><span>Automatisch ausschalten</span>
      <select bind:value={s.power.autoOff}>{#each AUTO_OFF as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
    <label class="field"><span>Stromsparmodus</span>
      <select bind:value={s.power.powerSave}>{#each POWER_SAVE as l, i (i)}<option value={i}>{l}</option>{/each}</select></label>
  </div>
  <p class="hint">Im Stromsparmodus schläft der Empfänger in Pausen; bei 2:1 kann der Anfang einer Durchsage verloren gehen.</p>
</section>

<section class="card">
  <h3>UKW-Radio und Flugfunk <span class="hint">(optional, kein Amateurfunk)</span></h3>
  <label><input type="checkbox" bind:checked={s.broadcast.enabled} /> Senderlisten ins Funkgerät schreiben</label>
  {#if s.broadcast.enabled}
    <div class="lists">
      {#each [['fm', 'UKW-Sender', FM_MAX, '99.0'], ['am', 'Flugfunk', AM_MAX, '118.100']] as [kind, title, max, ph] (kind)}
        {@const list = s.broadcast[kind as 'fm' | 'am']}
        <div>
          <span class="label">{title} ({list.length}/{max})</span>
          {#each list as st, i (i)}
            <div class="station">
              <input type="number" step="any" bind:value={st.mhz} aria-label="Frequenz MHz" style="width: 7em" />
              <input type="text" bind:value={st.name} maxlength="16" aria-label="Name" />
              <button onclick={() => list.splice(i, 1)} aria-label="Entfernen" disabled={kind === 'am' && list.length === 1}>✕</button>
            </div>
          {/each}
          {#if list.length < Number(max)}
            <button onclick={() => list.push({ mhz: Number(ph), name: '' })}>+ hinzufügen</button>
          {/if}
        </div>
      {/each}
    </div>
    <div class="checks"><label><input type="checkbox" bind:checked={s.broadcast.fmMonitor} /> Funkverkehr hören, während das UKW-Radio läuft</label></div>
    <p class="hint">Ein- und ausschalten am Gerät über eine Taste mit „UKW-Radio/Flugfunk“. Leere UKW-Liste: die Sender im Gerät bleiben.
      Flugfunk: alle Frequenzen landen in der AM-Zone „FLUGFUNK“ (Suchlauf); 8,33-kHz-Kanäle gehen, z. B. 118.105.
      121.5 MHz ist die internationale Notfrequenz.</p>
  {/if}
</section>

<div class="row">
  <button onclick={() => (s = defaultSettings())}>Vorschläge wiederherstellen</button>
  <button class="primary" disabled={radio.state !== 'connected' || writeBusy()} onclick={write}>Ins Funkgerät schreiben</button>
  {#if radio.state !== 'connected'}<span class="hint">Zuerst oben rechts mit dem Funkgerät verbinden.</span>
  {:else if writeBusy()}<span class="hint">Ein Schreib- oder Prüfvorgang läuft noch.</span>{/if}
</div>
<WriteStatus kind="settings" what="die Einstellungen" done="Die Einstellungen stehen vollständig im Funkgerät." />

<style>
  h3 { margin-top: 0; }
  .cols { display: flex; flex-wrap: wrap; gap: 1.5rem; align-items: flex-start; }
  .cols > div:first-child { flex: 1 1 18rem; }
  .packages { display: grid; gap: 0.4rem; margin-top: 0.3rem; }
  .pkg { display: flex; gap: 0.6rem; align-items: center; padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer; }
  .pkg.active { border-color: var(--accent-line); }
  .pkg input { margin: 0; }
  .pkg .hint { display: block; }
  .swatches { display: grid; grid-template-columns: repeat(2, 0.9rem); gap: 2px; padding: 3px; background: #000; border-radius: 3px; }
  .swatches i { width: 0.9rem; height: 0.55rem; border-radius: 1px; }
  .preview { flex: 0 1 20rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: 0.4rem 1.2rem; margin-top: 1rem; }
  .checks { display: flex; flex-wrap: wrap; gap: 0.4rem 1.2rem; margin-top: 0.8rem; }
  .row { display: flex; gap: 0.6rem; margin: 1rem 0; }
  .card + .card { margin-top: 1rem; }
  .keys td { padding: 0.25rem 0.6rem 0.25rem 0; }
  .keys select { width: 100%; }
  .lists { display: flex; flex-wrap: wrap; gap: 1.5rem; margin-top: 0.6rem; }
  .station { display: flex; gap: 0.4rem; margin: 0.25rem 0; }
</style>
