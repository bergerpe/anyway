<script lang="ts">
  import Wizard from './lib/ui/Wizard.svelte';
  import Device from './lib/ui/Device.svelte';
  import Sources from './lib/ui/Sources.svelte';
  import Contacts from './lib/ui/Contacts.svelte';
  import BootImage from './lib/ui/BootImage.svelte';
  import Settings from './lib/ui/Settings.svelte';
  import Satellites from './lib/ui/Satellites.svelte';
  import { connect, disconnect, radio, serialSupported } from './lib/radio/connection.svelte';
  import { unsupportedReason } from './lib/radio/protocol';
  import { i18n, setLang, tr } from './lib/i18n.svelte';
  import { update } from './lib/update.svelte';
  import { current } from './lib/ui/current.svelte';
  import { deviceOf } from './lib/devices';

  type Page = 'wizard' | 'settings' | 'satellites' | 'contacts' | 'bootimage' | 'device';
  let page = $state<Page>('wizard');

  // Two areas: the channel wizard works for every radio; the other pages belong to the AT-D890UV and only
  // appear once it is chosen in the wizard. Nothing is chosen on the first visit.
  const dev = $derived(current.device ? deviceOf(current.device) : null);
  const isD890 = $derived(dev?.id === 'd890');
  const d890Page = $derived(page !== 'wizard');
  // An open cable connection stays visible, so it can be closed even after choosing another radio
  const showCable = $derived(isD890 || radio.state !== 'disconnected');
  $effect(() => { if (!isD890) page = 'wizard'; });

  type Area = { id: string; label: string; sub: string; pages: { id: Page; label: string; hint: string }[] };
  const areas: Area[] = $derived([
    { id: 'all', label: tr('Für alle Geräte', 'For all radios'), sub: tr('AnyTone, Icom, CHIRP', 'AnyTone, Icom, CHIRP'), pages: [
      { id: 'wizard', label: tr('Kanäle & Zonen', 'Channels & zones'), hint: tr('Assistent: Repeater, Simplex, Zonen bzw. Gruppen', 'Wizard: repeaters, simplex, zones or groups') },
    ] },
    ...(isD890 ? [<Area>{ id: 'd890', label: 'AnyTone AT-D890UV', sub: tr('Nur für dieses Gerät, per USB-Kabel', 'This radio only, via USB cable'), pages: [
      { id: 'settings', label: tr('Einstellungen', 'Settings'), hint: tr('Anzeige, Töne, Tasten, GPS, Bluetooth', 'Display, tones, keys, GPS, Bluetooth') },
      { id: 'contacts', label: tr('Kontakte', 'Contacts'), hint: tr('DMR-Rufzeichen aus radioid.net', 'DMR call signs from radioid.net') },
      { id: 'satellites', label: tr('Satelliten', 'Satellites'), hint: tr('Bahndaten für die Überflugvorhersage', 'Orbital data for pass prediction') },
      { id: 'bootimage', label: tr('Startbild', 'Boot image'), hint: tr('Eigenes Bild beim Einschalten', 'Your own picture at power-on') },
      { id: 'device', label: tr('Sicherung', 'Backup'), hint: tr('Gerät auslesen, Sicherung ansehen', 'Read the radio, view a backup') },
    ] }] : []),
  ]);
  $effect(() => { document.documentElement.lang = i18n.lang; });

  const status = $derived(
    radio.state === 'connected' ? `${tr('Verbunden', 'Connected')} (${radio.identity?.model} ${radio.identity?.hardware})`
    : radio.state === 'connecting' ? tr('Verbinde …', 'Connecting …')
    : radio.state === 'restarting' ? tr('Funkgerät startet neu …', 'Radio is restarting …')
    : tr('Nicht verbunden', 'Not connected'),
  );
</script>

<!-- Closing or reloading the page would cut off a running read or write -->
<svelte:window onbeforeunload={(e) => { if (radio.busy) e.preventDefault(); }} />

<div class="shell">
  <aside>
    <div class="brand">
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
        <rect x="8" y="9" width="16" height="22" rx="3" fill="none" stroke="currentColor" stroke-width="2.2" />
        <path d="M19 9V2" stroke="var(--accent-line)" stroke-width="2.6" stroke-linecap="round" />
        <rect x="12" y="13" width="8" height="5" rx="1" fill="var(--accent-line)" />
      </svg>
      <div>
        <strong>Anyway</strong>
        <span class="label">{tr('HT einrichten', 'HT setup')}</span>
      </div>
    </div>

    <nav>
      {#each areas as g (g.id)}
        <div class="area" role="group" aria-labelledby="area-{g.id}">
          <strong id="area-{g.id}">{g.label}</strong>
          <span class="hint">{g.sub}</span>
          <div class="pages">
          {#each g.pages as p (p.id)}
            <button class:active={page === p.id} aria-current={page === p.id ? 'page' : undefined} onclick={() => (page = p.id)} title={p.hint}>{p.label}</button>
          {/each}
          </div>
        </div>
      {/each}
    </nav>

    <div class="lang" role="group" aria-label="Sprache / Language">
      <button class:active={i18n.lang === 'de'} lang="de" onclick={() => setLang('de')}>Deutsch</button>
      <button class:active={i18n.lang === 'en'} lang="en" onclick={() => setLang('en')}>English</button>
    </div>
  </aside>

  <div class="main">
    <header>
      <div class="bar">
      {#if !showCable}
      <span class="status">{!dev ? tr('Noch kein Funkgerät gewählt', 'No radio chosen yet') : dev.transfer === 'sd-card' ? `${dev.maker} ${dev.name} · ${tr('Dateien für die microSD-Karte', 'files for the microSD card')}` : tr('Analoges Gerät · CHIRP-CSV', 'Analogue radio · CHIRP CSV')}</span>
      {:else}
      <span class="status" class:on={radio.state === 'connected'} class:busy={radio.state === 'connecting' || radio.state === 'restarting'}>
        <i></i><span>AT-D890UV · {status}</span>
      </span>
      {#if radio.state === 'connected'}
        <button onclick={disconnect} disabled={radio.busy}
                title={radio.busy ? tr('Erst nach dem laufenden Lese- oder Schreibvorgang', 'Only after the current read or write') : ''}>{tr('Trennen', 'Disconnect')}</button>
      {:else}
        <button class="primary" onclick={connect} disabled={!serialSupported || radio.state !== 'disconnected'}
                title={serialSupported ? '' : tr('Dieser Browser kann kein Web Serial – bitte Firefox, Chrome, Edge oder Chromium verwenden', 'This browser has no Web Serial – please use Firefox, Chrome, Edge or Chromium')}>
          {tr('Mit Kabel verbinden', 'Connect with cable')}
        </button>
      {/if}
      {/if}
      </div>
    </header>

    {#if update.available}
      <p class="note update">{tr(`Eine neue Version von Anyway${update.version ? ` (${update.version})` : ''} ist verfügbar.`, `A new version of Anyway${update.version ? ` (${update.version})` : ''} is available.`)}
        <button class="primary" onclick={() => location.reload()} disabled={radio.busy}
                title={radio.busy ? tr('Erst nach dem laufenden Lese- oder Schreibvorgang', 'Only after the current read or write') : ''}>{tr('Jetzt laden', 'Load now')}</button>
        <span class="hint">{tr('Die Antworten im Assistenten bleiben erhalten; die Kabelverbindung und eine geöffnete Sicherung müssen danach neu hergestellt bzw. geöffnet werden.', 'Your wizard answers are kept; the cable connection and an opened backup have to be set up or opened again afterwards.')}</span></p>
    {/if}
    {#if radio.error}<p class="note error">{radio.error}</p>{/if}
    {#if radio.state === 'connected' && unsupportedReason(radio.identity)}
      <p class="note error">{tr(`Dieses Funkgerät meldet sich als „${radio.identity?.model}“. Anyway ist nur für das AT-D890UV gebaut: Lesen geht, Schreiben ist gesperrt.`,
        `This radio identifies itself as "${radio.identity?.model}". Anyway is built for the AT-D890UV only: reading works, writing is blocked.`)}</p>
    {/if}

    <main>
      {#if d890Page}<p class="only"><strong>{tr('Nur für AnyTone AT-D890UV', 'AnyTone AT-D890UV only')}</strong></p>{/if}
      {#if page === 'wizard'}
        <Wizard />
      {:else if page === 'settings'}
        <Settings />
      {:else if page === 'satellites'}
        <Satellites />
      {:else if page === 'contacts'}
        <Contacts />
      {:else if page === 'bootimage'}
        <BootImage />
      {:else}
        <Device />
      {/if}
    </main>

    <footer>
      <Sources />
      <p class="hint">Anyway {__APP_VERSION__} · PolyForm Noncommercial 1.0.0 · © 2026 Peter Berger, OE2PDR</p>
    </footer>
  </div>
</div>

<style>
  .shell { display: grid; grid-template-columns: 220px 1fr; min-height: 100vh; }

  aside {
    border-right: 1px solid var(--border);
    background: var(--panel);
    padding: 1.1rem 0.9rem;
    position: sticky;
    top: 0;
    height: 100vh;
  }
  .brand { display: flex; gap: 0.6rem; align-items: center; padding: 0 0.4rem 1.4rem; }
  .brand strong { display: block; font-size: 1.2rem; line-height: 1.1; letter-spacing: 0.02em; }
  .brand .label { font-size: 0.68rem; letter-spacing: 0.2em; }

  nav { display: flex; flex-direction: column; gap: 1rem; }
  .area { display: flex; flex-direction: column; padding: 0.7rem 0.6rem 0.6rem; border: 1px solid var(--border); border-radius: var(--radius); }
  .area > strong { font-size: 0.9rem; line-height: 1.3; }
  .area > .hint { font-size: 0.75rem; line-height: 1.4; margin: 0.15rem 0 0.5rem; }
  .pages { display: flex; flex-direction: column; gap: 0.15rem; margin: 0 -0.6rem; }
  .only { display: inline-block; margin: 0 0 1rem; padding: 0.2em 0.7em; font-size: 0.85em; border: 1px solid var(--border); border-radius: var(--radius); background: var(--panel); }
  nav button {
    text-align: left;
    border: 0;
    border-left: 3px solid transparent;
    border-radius: 0 var(--radius) var(--radius) 0;
    background: none;
    padding: 0.45em 0.75em;
  }
  nav button:hover { background: var(--bg); }
  nav button.active { border-left-color: var(--accent-line); background: var(--bg); color: var(--accent); font-weight: 600; }

  .lang { display: flex; gap: 0.3rem; margin: 1.6rem 0.4rem 0; }
  .lang button { font-size: 0.8rem; padding: 0.25em 0.6em; color: var(--muted); }
  .lang button.active { color: var(--accent); border-color: var(--accent-line); font-weight: 600; }

  .main { display: flex; flex-direction: column; min-width: 0; }
  header {
    padding: 0.7rem 0;
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 0;
    background: var(--bg);
    z-index: 1;
  }
  /* same width as the content: the connect button sits above "Next" */
  .bar { display: flex; justify-content: space-between; align-items: center; gap: 1rem; max-width: 980px; padding: 0 1.5rem; }
  .status { display: flex; align-items: center; gap: 0.55rem; font-weight: 500; }
  .status i { width: 9px; height: 9px; border-radius: 50%; background: var(--off); }
  .status.on i { background: var(--ok); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 25%, transparent); }
  .status.busy i { background: var(--accent-line); animation: blink 1s infinite; }
  @keyframes blink { 50% { opacity: 0.3; } }

  .error { margin: 1rem 1.5rem 0; }
  main { width: 100%; max-width: 980px; padding: 1.5rem; }
  footer { max-width: 980px; padding: 2rem 1.5rem 1.5rem; margin-top: auto; }

  @media (max-width: 760px) {
    .shell { grid-template-columns: 1fr; }
    aside { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--border); padding: 0.7rem; }
    .brand { padding-bottom: 0.6rem; }
    nav { gap: 0.6rem; }
    .pages { flex-direction: row; flex-wrap: wrap; margin: 0; }
    .lang { margin: 0.6rem 0 0; }
    header { position: static; }
  }
</style>
