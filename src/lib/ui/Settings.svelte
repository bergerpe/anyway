<script lang="ts">
  // Settings in groups. Only the settings table is written; channels, zones etc. stay.
  import { AUTO_OFF, BLUETOOTH_MODES, COLOR_CSS, GPS_SYSTEMS, POWER_SAVE, STARTUP_SCREEN, STARTUP_TEXT_MAX, TIME_ZONES, BACKLIGHT, CALL_DISPLAY, DIGI_IDLE, DIGI_MONITOR, STEPS_KHZ, STE_CTCSS, STE_NO_SIGNAL, TBST_HZ, TOT_MAX_INDEX, MIC_GAIN, TALK_PERMIT, COLOR_PACKAGES, KEYS, KEY_FUNCTIONS, KEY_HINT, LAST_CALLER, applyAllSettings, settingsTables, defaultSettings as baseDefaults, type RadioSettings } from '../d890/settingswrite';
  import { SLOT, planRegions, usedRegions } from '../d890/configwrite';
  import { AM_MAX, FM_MAX } from '../d890/broadcast';
  import { startTableWrite } from '../d890/writejob.svelte';
  import { radio } from '../radio/connection.svelte';
  import WriteStatus from './WriteStatus.svelte';
  import LcdPreview from './LcdPreview.svelte';
  import { WIZARD_KEY } from './storage';
  import { opt, tr } from '../i18n.svelte';

  const KEY = 'anyway.settings.v1';
  // Without APRS in the wizard: PF2 short press is Talk Around instead of sending APRS
  function defaultSettings(): RadioSettings {
    let d = baseDefaults();
    try {
      const w = JSON.parse(localStorage.getItem(WIZARD_KEY) ?? 'null');
      if (w?.callsign) d = baseDefaults(String(w.callsign).trim());
      if (w && !w.features?.aprs) d.keys.keys.PF2[0] = 3;
    } catch { /* defaults */ }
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
    } catch { /* defaults */ }
    return d;
  };
  let s = $state<RadioSettings>(load());
  $effect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } });

  const d = $derived(s.display);
  const pkg = $derived(COLOR_PACKAGES.find((p) => p.id === d.colors) ?? COLOR_PACKAGES[0]);
  function choosePackage(id: string) {
    s.display.colors = id;
    const p = COLOR_PACKAGES.find((x) => x.id === id);
    // The night set dims the display; switching away from it restores the defaults
    if (p?.night) { s.display.nightMode = true; s.display.brightness = 1; }
    else if (s.display.nightMode) { s.display.nightMode = false; s.display.brightness = baseDefaults().display.brightness; }
  }

  const seconds = Array.from({ length: 30 }, (_, i) => i + 1);

  async function write() {
    const snap = $state.snapshot(s) as RadioSettings;
    if (!confirm(tr('Einstellungen ins Funkgerät schreiben?\n\nNur die Einstellungs-Tabelle wird geändert; Kanäle, Zonen, '
      + 'Kontakte und APRS bleiben. Vorher wird der bisherige Stand als Rückgängig-Datei gespeichert. Danach startet das Funkgerät neu.',
      'Write settings to the radio?\n\nOnly the settings table is changed; channels, zones, contacts and APRS stay. '
      + 'The previous state is saved as an undo file first. The radio restarts afterwards.'))) return;
    await startTableWrite('settings', settingsTables(snap), SLOT,
      (old) => planRegions(applyAllSettings(old, snap), old),
      (old) => [...old].flatMap(([a, t]) => usedRegions(a, t)),
      'd890uv-einstellungen-vorher');
  }
</script>

<h2>{tr('Einstellungen', 'Settings')}</h2>
<p class="hint">{tr('Nur, was im Amateurfunk zählt. Alles, was hier nicht steht, bleibt im Funkgerät, wie es ist.', 'Only what matters in amateur radio. Everything not listed here stays in the radio as it is.')}</p>

<section class="card">
  <h3>{tr('Anzeige', 'Display')}</h3>
  <div class="cols">
    <div>
      <span class="label">{tr('Farben', 'Colours')}</span>
      <div class="packages">
        {#each COLOR_PACKAGES as p (p.id)}
          <label class="pkg" class:active={d.colors === p.id}>
            <input type="radio" name="colors" checked={d.colors === p.id} onchange={() => choosePackage(p.id)} />
            <span class="swatches">
              {#each [p.channel[0], p.zone[0], p.channel[1], p.zone[1]] as c, i (i)}<i style="background:{COLOR_CSS[c]}"></i>{/each}
            </span>
            <span><strong>{opt(p.label)}</strong><span class="hint">{opt(p.hint)}</span></span>
          </label>
        {/each}
      </div>
    </div>

    <!-- Preview after the picture in the manual (4.1 LCD) -->
    <div class="preview"><LcdPreview d={s.display} {pkg} gps={s.gps.on} bluetooth={s.bluetooth.mode > 0} /></div>
  </div>

  <div class="grid">
    <label class="field"><span>{tr('Helligkeit', 'Brightness')}</span>
      <select bind:value={s.display.brightness}>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>{tr('Beleuchtung aus nach', 'Backlight off after')}</span>
      <select bind:value={s.display.backlight}>{#each BACKLIGHT as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Nachleuchten beim Senden', 'Backlight when transmitting')}</span>
      <select bind:value={s.display.txBacklightS}><option value={0}>{tr('aus', 'off')}</option>{#each seconds as v (v)}<option value={v}>{v} s</option>{/each}</select></label>
    <label class="field"><span>{tr('Nachleuchten beim Empfang', 'Backlight when receiving')}</span>
      <select bind:value={s.display.rxBacklightS}><option value={0}>{tr('immer', 'always')}</option>{#each seconds as v (v)}<option value={v}>{v} s</option>{/each}</select></label>
    <label class="field"><span>{tr('Anrufer bei DMR', 'Caller on DMR')}</span>
      <select bind:value={s.display.lastCaller}>{#each LAST_CALLER as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Anrufer anzeigen', 'Show caller')}</span>
      <select bind:value={s.display.callDisplay}>{#each CALL_DISPLAY as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
  </div>
  <div class="checks">
    <label><input type="checkbox" bind:checked={s.display.nightMode} /> {tr('Nachtmodus (im Standby gedimmt)', 'Night mode (dimmed in standby)')}</label>
    <label><input type="checkbox" bind:checked={s.display.subChannel} /> {tr('Seite B anzeigen', 'Show side B')} <span class="hint">{tr('(für APRS auf B nötig)', '(needed for APRS on B)')}</span></label>
    <label><input type="checkbox" bind:checked={s.display.showFrequency} /> {tr('Frequenz statt Kanalname', 'Frequency instead of channel name')}</label>
    <label><input type="checkbox" bind:checked={s.display.showTime} /> {tr('Uhrzeit anzeigen', 'Show time')}</label>
    <label><input type="checkbox" bind:checked={s.display.dmrInfo.type} /> {tr('Kanaltyp (DMR/ANA)', 'Channel type (DMR/ANA)')}</label>
    <label><input type="checkbox" bind:checked={s.display.dmrInfo.slot} /> {tr('Zeitschlitz', 'Time slot')}</label>
    <label><input type="checkbox" bind:checked={s.display.dmrInfo.colorCode} /> Color Code</label>
  </div>
</section>

<section class="card">
  <h3>{tr('Funkbetrieb', 'Operation')}</h3>
  <div class="grid">
    <label class="field"><span>{tr('Rauschsperre A', 'Squelch A')}</span>
      <select bind:value={s.operation.squelchA}><option value={0}>{tr('aus', 'off')}</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>{tr('Rauschsperre B', 'Squelch B')}</span>
      <select bind:value={s.operation.squelchB}><option value={0}>{tr('aus', 'off')}</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>{tr('Kanalraster im VFO', 'VFO channel step')}</span>
      <select bind:value={s.operation.step}>{#each STEPS_KHZ as l, i (i)}<option value={i}>{opt(l)} kHz</option>{/each}</select></label>
    <label class="field"><span>{tr('Sendezeitbegrenzung', 'Transmit time limit')}</span>
      <select bind:value={s.operation.tot}>{#each Array.from({ length: TOT_MAX_INDEX + 1 }, (_, i) => i) as i (i)}<option value={i}>{i ? `${i * 30} s` : tr('aus', 'off')}</option>{/each}</select></label>
    <label class="field"><span>{tr('Tonruf', 'Tone burst')}</span>
      <select bind:value={s.operation.tbst}>{#each TBST_HZ as hz, i (i)}<option value={i}>{hz} Hz</option>{/each}</select></label>
    <label class="field"><span>Digital Monitor</span>
      <select bind:value={s.operation.digitalMonitor}>{#each DIGI_MONITOR as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('STE bei CTCSS', 'STE with CTCSS')}</span>
      <select bind:value={s.operation.steCtcss}>{#each STE_CTCSS as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('STE ohne Subton', 'STE without subtone')}</span>
      <select bind:value={s.operation.steNoSignal}>{#each STE_NO_SIGNAL as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
  </div>
  <div class="checks">
    <label><input type="checkbox" bind:checked={s.operation.totWarning} /> {tr('Warnton vor Ablauf der Sendezeit', 'Warning tone before the transmit time runs out')}</label>
    <label><input type="checkbox" bind:checked={s.operation.txPowerAgc} /> {tr('Sendeleistung automatisch senken (TX Power AGC)', 'Reduce transmit power automatically (TX Power AGC)')}</label>
  </div>
  <p class="hint">{tr('STE (Squelch Tail Elimination) verhindert das Rauschen nach einer Aussendung: bei CTCSS schließt die Rauschsperre mit dem Wegfall des Subtons, ohne Subton hängt das Gerät einen kurzen Ton an, auf den Gegenstationen stumm schalten. Den Rauschschwanz eines Repeaters selbst kann STE nicht entfernen.', 'STE (squelch tail elimination) prevents the noise burst after a transmission: with CTCSS the squelch closes when the subtone stops; without subtone the radio appends a short tone on which other stations mute. STE cannot remove the squelch tail of a repeater itself.')}</p>
</section>

<section class="card">
  <h3>{tr('Töne und Lautstärke', 'Tones and volume')}</h3>
  <div class="grid">
    <label class="field"><span>{tr('Höchstlautstärke', 'Maximum volume')}</span>
      <select bind:value={s.audio.maxVolume}>{#each [1, 2, 3, 4, 5, 6, 7, 8] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>{tr('Höchstlautstärke Kopfhörer', 'Maximum volume headphones')}</span>
      <select bind:value={s.audio.maxHeadphone}>{#each [1, 2, 3, 4, 5, 6, 7, 8] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>{tr('Sprecherlaubnis-Ton', 'Talk permit tone')}</span>
      <select bind:value={s.audio.talkPermit}>{#each TALK_PERMIT as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Kanal-frei-Ton digital', 'Channel idle tone digital')}</span>
      <select bind:value={s.audio.digitalIdleTone}>{#each DIGI_IDLE as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Mikrofon DMR', 'Microphone DMR')}</span>
      <select bind:value={s.audio.micDmr}>{#each MIC_GAIN as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Mikrofon analog', 'Microphone analog')}</span>
      <select bind:value={s.audio.micAnalog}>{#each MIC_GAIN as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Rauschunterdrückung RX', 'Noise reduction RX')}</span>
      <select bind:value={s.audio.rxNoiseReduction}><option value={0}>{tr('aus', 'off')}</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
    <label class="field"><span>{tr('Rauschunterdrückung TX', 'Noise reduction TX')}</span>
      <select bind:value={s.audio.txNoiseReduction}><option value={0}>{tr('aus', 'off')}</option>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v}</option>{/each}</select></label>
  </div>
  <div class="checks">
    <label><input type="checkbox" bind:checked={s.audio.keyTone} /> {tr('Tastenton', 'Key tone')}</label>
    <label><input type="checkbox" bind:checked={s.audio.startupSound} /> {tr('Einschaltton', 'Power-on tone')}</label>
    <label><input type="checkbox" bind:checked={s.audio.analogIdleTone} /> {tr('Kanal-frei-Ton analog', 'Channel idle tone analog')}</label>
    <label><input type="checkbox" bind:checked={s.audio.smsRing} /> {tr('Ton bei SMS', 'Tone on SMS')}</label>
    <label><input type="checkbox" bind:checked={s.audio.callRing} /> {tr('Ton bei Anruf', 'Tone on call')}</label>
    <label><input type="checkbox" bind:checked={s.audio.drc} /> {tr('Lautheitsausgleich RX (DRC)', 'Loudness compensation RX (DRC)')}</label>
  </div>
  <p class="hint">{tr('Rauschunterdrückung: je höher die Stufe, desto mehr verzerrt die Sprache.', 'Noise reduction: the higher the level, the more the voice is distorted.')}</p>
</section>

<section class="card">
  <h3>{tr('Tasten', 'Keys')}</h3>
  <div class="wide">
  <table class="keys">
    <thead><tr><th>{tr('Taste', 'Key')}</th><th>{tr('kurz drücken', 'short press')}</th><th>{tr('lang drücken', 'long press')}</th></tr></thead>
    <tbody>
      {#each KEYS as k (k)}
        <tr>
          <td><strong>{k}</strong> <span class="hint">{opt(KEY_HINT[k])}</span></td>
          {#each [0, 1] as i (i)}
            <td><select bind:value={s.keys.keys[k][i]} aria-label="{k} {i ? tr('lang', 'long') : tr('kurz', 'short')}">
              {#each KEY_FUNCTIONS as [n, label] (n)}<option value={n}>{opt(label)}</option>{/each}
            </select></td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
  </div>
  {#each KEYS.filter((k) => s.keys.keys[k][0] === 18 && s.keys.keys[k][1] !== 0) as k (k)}
    <p class="hint">{k}: {tr('Monitor wirkt, solange die Taste gedrückt ist – der lange Druck kommt daher nicht zum Zug.', 'Monitor acts while the key is held – so the long press never takes effect.')}</p>
  {/each}
  <div class="grid">
    <label class="field"><span>{tr('Langer Druck ab', 'Long press from')}</span>
      <select bind:value={s.keys.longPressS}>{#each [1, 2, 3, 4, 5] as v (v)}<option value={v}>{v} s</option>{/each}</select></label>
    <label class="field"><span>{tr('Tastensperre', 'Key lock')}</span>
      <select bind:value={s.keys.autoLock}><option value={false}>{tr('von Hand', 'manual')}</option><option value={true}>{tr('automatisch', 'automatic')}</option></select></label>
  </div>
</section>

<section class="card">
  <h3>{tr('Sicherheit', 'Security')}</h3>
  <label><input type="checkbox" bind:checked={s.gpsReply} /> {tr('Andere DMR-Stationen dürfen meine Position abfragen', 'Other DMR stations may query my position')}</label>
  <p class="hint">{tr('Fernabschaltung (Remote Kill) und Fernüberwachung (Remote Monitor) aus dem Betriebsfunk schaltet Anyway immer ab.', 'Anyway always switches off remote kill and remote monitor, which are meant for commercial radio.')}</p>
</section>

<section class="card">
  <h3>{tr('Einschalten', 'Power-on')}</h3>
  <div class="grid">
    <label class="field"><span>{tr('Anzeige beim Einschalten', 'Power-on display')}</span>
      <select bind:value={s.startup.screen}>{#each STARTUP_SCREEN as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Text Zeile 1', 'Text line 1')}</span>
      <input type="text" bind:value={s.startup.text[0]} maxlength={STARTUP_TEXT_MAX} /></label>
    <label class="field"><span>{tr('Text Zeile 2', 'Text line 2')}</span>
      <input type="text" bind:value={s.startup.text[1]} maxlength={STARTUP_TEXT_MAX} /></label>
  </div>
  <p class="hint">{tr(`„Eigenes Bild“ zeigt das Bild von der Seite „Startbild“. Text: je Zeile bis ${STARTUP_TEXT_MAX} Zeichen, ohne Umlaute.`, `"Own picture" shows the picture from the page "Boot image". Text: up to ${STARTUP_TEXT_MAX} characters per line, no accented letters.`)}</p>
</section>

<section class="card">
  <h3>{tr('GPS und Zeit', 'GPS and time')}</h3>
  <div class="grid">
    <label class="field"><span>{tr('Satellitensysteme', 'Satellite systems')}</span>
      <select bind:value={s.gps.systems}>{#each GPS_SYSTEMS as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Zeitzone', 'Time zone')}</span>
      <select bind:value={s.gps.timeZone}>{#each TIME_ZONES as [v, l] (v)}<option value={v}>{opt(l)}</option>{/each}</select></label>
  </div>
  <div class="checks"><label><input type="checkbox" bind:checked={s.gps.on} /> {tr('GPS an', 'GPS on')}</label></div>
  <p class="hint">{tr('Die Uhrzeit kommt vom GPS. Auf Sommerzeit stellt das Gerät nicht selbst um – dafür die Zeitzone wechseln.', 'The time comes from GPS. The radio does not switch to summer time by itself – change the time zone for that.')}</p>
</section>

<section class="card">
  <h3>Bluetooth</h3>
  <div class="grid">
    <label class="field"><span>Bluetooth</span>
      <select bind:value={s.bluetooth.mode}>{#each BLUETOOTH_MODES as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
  </div>
  {#if s.bluetooth.mode === 2}
    <p class="hint">{tr('KISS-TNC: Eine App auf dem Smartphone (z. B. APRSdroid, Einstellung „Bluetooth TNC“, Protokoll KISS) koppelt sich mit dem Funkgerät und sendet und empfängt APRS-Nachrichten und Baken über dessen Sender. Die APRS-Frequenz kommt aus dem Kanal; Seite B auf „APRS“ (Assistent) passt dafür. Koppeln am Gerät: Menü → Bluetooth.', 'KISS TNC: an app on your smartphone (e.g. APRSdroid, setting "Bluetooth TNC", protocol KISS) pairs with the radio and sends and receives APRS messages and beacons via its transmitter. The APRS frequency comes from the channel; side B on "APRS" (wizard) fits. Pairing on the radio: Menu → Bluetooth.')}</p>
  {:else}
    <p class="hint">{tr('Aus spart Strom. „An“ für Headsets und Lautsprecher-Mikrofone, „KISS-TNC“ für APRS-Apps am Smartphone.', 'Off saves power. "On" for headsets and speaker microphones, "KISS TNC" for APRS apps on a smartphone.')}</p>
  {/if}
</section>

<section class="card">
  <h3>{tr('Strom sparen', 'Power saving')}</h3>
  <div class="grid">
    <label class="field"><span>{tr('Automatisch ausschalten', 'Auto power off')}</span>
      <select bind:value={s.power.autoOff}>{#each AUTO_OFF as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
    <label class="field"><span>{tr('Stromsparmodus', 'Power save mode')}</span>
      <select bind:value={s.power.powerSave}>{#each POWER_SAVE as l, i (i)}<option value={i}>{opt(l)}</option>{/each}</select></label>
  </div>
  <p class="hint">{tr('Im Stromsparmodus schläft der Empfänger in Pausen; bei 2:1 kann der Anfang einer Durchsage verloren gehen.', 'In power save mode the receiver sleeps during pauses; with 2:1 the start of a transmission may be lost.')}</p>
</section>

<section class="card">
  <h3>{tr('UKW-Radio und Flugfunk', 'FM radio and airband')} <span class="hint">{tr('(optional, kein Amateurfunk)', '(optional, not amateur radio)')}</span></h3>
  <label><input type="checkbox" bind:checked={s.broadcast.enabled} /> {tr('Senderlisten ins Funkgerät schreiben', 'Write station lists to the radio')}</label>
  {#if s.broadcast.enabled}
    <div class="lists">
      {#each [['fm', tr('UKW-Sender', 'FM stations'), FM_MAX, '99.0'], ['am', tr('Flugfunk', 'Airband'), AM_MAX, '118.100']] as [kind, title, max, ph] (kind)}
        {@const list = s.broadcast[kind as 'fm' | 'am']}
        <div>
          <span class="label">{title} ({list.length}/{max})</span>
          {#each list as st, i (i)}
            <div class="station">
              <input type="number" step="any" bind:value={st.mhz} aria-label={tr('Frequenz MHz', 'Frequency MHz')} style="width: 7em" />
              <input type="text" bind:value={st.name} maxlength="16" aria-label="Name" />
              <button onclick={() => list.splice(i, 1)} aria-label={tr('Entfernen', 'Remove')} disabled={kind === 'am' && list.length === 1}>✕</button>
            </div>
          {/each}
          {#if list.length < Number(max)}
            <button onclick={() => list.push({ mhz: Number(ph), name: '' })}>+ {tr('hinzufügen', 'add')}</button>
          {/if}
        </div>
      {/each}
    </div>
    <div class="checks"><label><input type="checkbox" bind:checked={s.broadcast.fmMonitor} /> {tr('Funkverkehr hören, während das UKW-Radio läuft', 'Hear radio traffic while the FM radio is on')}</label></div>
    <p class="hint">{tr('Ein- und ausschalten am Gerät über eine Taste mit „UKW-Radio/Flugfunk“. Leere UKW-Liste: die Sender im Gerät bleiben. Flugfunk: alle Frequenzen landen in der AM-Zone „FLUGFUNK“ (Suchlauf); 8,33-kHz-Kanäle gehen, z. B. 118.105. 121.5 MHz ist die internationale Notfrequenz.', 'Switch on and off on the radio with a key set to "FM radio/airband". Empty FM list: the stations in the radio stay. Airband: all frequencies go into the AM zone "FLUGFUNK" (scan); 8.33 kHz channels work, e.g. 118.105. 121.5 MHz is the international emergency frequency.')}</p>
  {/if}
</section>

<div class="row">
  <button onclick={() => (s = defaultSettings())}>{tr('Vorschläge wiederherstellen', 'Restore suggestions')}</button>
  <button class="primary" disabled={radio.state !== 'connected' || radio.busy} onclick={write}>{tr('Ins Funkgerät schreiben', 'Write to radio')}</button>
  {#if radio.state !== 'connected'}<span class="hint">{tr('Zuerst oben rechts mit dem Funkgerät verbinden.', 'First connect to the radio at the top right.')}</span>
  {:else if radio.busy}<span class="hint">{tr('Ein Lese- oder Schreibvorgang läuft noch.', 'A read or write is still running.')}</span>{/if}
</div>
<WriteStatus kind="settings" what={tr('die Einstellungen', 'the settings')} done={tr('Die Einstellungen stehen vollständig im Funkgerät.', 'The settings are completely in the radio.')} />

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
