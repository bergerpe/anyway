<script lang="ts">
  import { connect, radio, serialSupported } from '../radio/connection.svelte';
  import { createBackup, type Phase } from '../d890/backup';
  import { downloadBackup, loaded, openBackupFile, setBackup } from '../d890/state.svelte';
  import HexReader from './HexReader.svelte';
  import CodeplugView from './CodeplugView.svelte';
  import Restore from './Restore.svelte';
  import { i18n, tr } from '../i18n.svelte';

  let busy = $state(false);
  let error = $state<string | null>(null);
  let progress = $state<{ phase: Phase; done: number; total: number; started: number } | null>(null);
  let abort = $state<AbortController | null>(null);

  const phaseLabel = $derived({ scan: tr('Speicher abtasten', 'Scanning memory'), read: tr('Belegte Bereiche lesen', 'Reading used areas') });
  const percent = $derived(progress ? Math.round((progress.done / Math.max(progress.total, 1)) * 100) : 0);

  async function readBackup() {
    const link = radio.link, id = radio.identity;
    if (!link || !id) return;
    busy = true; error = null;
    abort = new AbortController();
    const started = Date.now();
    progress = { phase: 'scan', done: 0, total: 1, started };
    try {
      const b = await createBackup(link, id, (phase, done, total) => (progress = { phase, done, total, started }), abort.signal);
      setBackup(b, 'radio');
    } catch (e) {
      error = e instanceof DOMException && e.name === 'AbortError' ? tr('Abgebrochen.', 'Cancelled.') : e instanceof Error ? e.message : String(e);
    } finally {
      busy = false; abort = null; progress = null;
    }
  }

  async function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement; // nach dem await ist currentTarget null
    const f = input.files?.[0];
    if (!f) return;
    error = null;
    try { await openBackupFile(f); } catch (err) { error = err instanceof Error ? err.message : String(err); }
    input.value = ''; // dieselbe Datei kann erneut gewählt werden
  }

  const locale = $derived(i18n.lang === 'en' ? 'en-GB' : 'de-AT');
  const kb = (n: number) => `${Math.round(n / 1024).toLocaleString(locale)} KB`;
</script>

<h2>{tr('Sicherung', 'Backup')}</h2>
<p class="hint">{tr('Den ganzen Speicher des Funkgeräts lesen und als Datei aufheben – oder eine gespeicherte Sicherung ansehen und ins Funkgerät zurückschreiben.', 'Read the entire memory of the radio and keep it as a file – or view a saved backup and restore it to the radio.')}</p>

<div class="grid">
  {#if radio.state !== 'connected'}
    <section class="card">
      <span class="label">{tr('Funkgerät verbinden', 'Connect the radio')}</span>
      <p class="hint">{tr('Gerät mit dem USB-Kabel anstecken, einschalten, dann verbinden und im Dialog', 'Connect the radio with the USB cable, switch it on, then connect and select')}
        <em>STM32 Virtual ComPort</em> {tr('wählen.', 'in the dialog.')}</p>
      <button class="option" onclick={connect} disabled={!serialSupported || radio.state !== 'disconnected'}>
        <strong>{tr('Kabel', 'Cable')}</strong>
        <span>{serialSupported
          ? tr('USB-Programmierkabel: lesen und schreiben.', 'USB programming cable: read and write.')
          : tr('Dieser Browser kann nicht auf serielle Geräte zugreifen: Firefox, Chrome, Edge oder Chromium verwenden.', 'This browser cannot access serial devices: use Firefox, Chrome, Edge or Chromium.')}</span>
      </button>
      {#if radio.state === 'restarting'}<p class="hint">{tr('Das Funkgerät startet nach dem Trennen neu – ca. 15 Sekunden.', 'The radio restarts after disconnecting – about 15 seconds.')}</p>{/if}
      <p class="hint">{tr('Linux: Zugriff auf', 'Linux: access to')} <code>/dev/ttyACM*</code> {tr('über die Gruppe', 'via the group')} <code>uucp</code> {tr('bzw.', 'or')} <code>dialout</code>.
        {tr('Eine VM mit der Original-Software muss das Gerät freigeben.', 'A VM running the original software must release the device.')}</p>
    </section>
  {:else}
    <section class="card">
      <span class="label">{tr('Gerät', 'Radio')}</span>
      <dl class="ident">
        <dt>{tr('Modell', 'Model')}</dt><dd>AT-{radio.identity?.model}</dd>
        <dt>Hardware</dt><dd>{radio.identity?.hardware} · {tr('Variante', 'variant')} 0x{radio.identity?.variant.toString(16).padStart(2, '0')}</dd>
      </dl>
      <p class="hint">{tr('Liest den gesamten Speicher, nichts wird verändert. Dauer etwa 3 Minuten.', 'Reads the entire memory, nothing is changed. Takes about 3 minutes.')}</p>
      {#if !busy}
        <button class="primary" onclick={readBackup}>{tr('Komplette Sicherung lesen', 'Read full backup')}</button>
      {:else if progress}
        <div class="progress">
          <div class="row"><span>{phaseLabel[progress.phase]} · {progress.phase === 'scan' ? 1 : 2}/2</span><span>{percent} %</span></div>
          <progress max={progress.total} value={progress.done}></progress>
          <button onclick={() => abort?.abort()}>{tr('Abbrechen', 'Cancel')}</button>
        </div>
      {/if}
    </section>
  {/if}

  <section class="card">
    <span class="label">{tr('Sicherungsdatei', 'Backup file')}</span>
    <p class="hint">{tr('Eine gespeicherte Sicherung oder Rückgängig-Datei öffnen – ansehen geht auch ohne Funkgerät und offline.', 'Open a saved backup or undo file – viewing also works without the radio and offline.')}</p>
    <label class="file">
      <input type="file" accept=".json,application/json" onchange={onFile} />
      <span>{tr('Sicherung öffnen …', 'Open backup …')}</span>
    </label>
  </section>
</div>

{#if error}<p class="note">{error}</p>{/if}

{#if loaded.current}
  {@const l = loaded.current}
  <section class="card result">
    <div class="row head">
      <div>
        <span class="label">{l.source === 'radio' ? tr('Aus dem Funkgerät gelesen', 'Read from the radio') : `${tr('Datei', 'File')} ${l.fileName ?? ''}`}</span>
        <p class="hint">AT-{l.backup.radio.model} {l.backup.radio.hardware} · {new Date(l.backup.createdAt).toLocaleString(locale)}
          · {l.backup.regions.length} {tr('Bereiche', 'areas')}, {kb(l.image.size)}</p>
      </div>
      <button class={l.saved ? '' : 'primary'} onclick={downloadBackup}>{l.saved ? tr('Erneut speichern', 'Save again') : tr('Sicherung speichern', 'Save backup')}</button>
    </div>
    {#if !l.saved}<p class="note">{tr('Bitte die Sicherung als Datei speichern – sie ist die Grundlage, um später zum jetzigen Stand zurückzukehren.', 'Please save the backup as a file – it lets you return to the current state later.')}</p>{/if}
    <CodeplugView codeplug={l.codeplug} />
    <Restore backup={l.backup} />
  </section>
{/if}

{#if radio.state === 'connected'}
  <details class="card expert">
    <summary class="label">{tr('Für Experten: Speicher als Hex lesen', 'For experts: read memory as hex')}</summary>
    <HexReader />
  </details>
{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr)); gap: 1rem; align-items: start; }
  .option { display: block; width: 100%; text-align: left; padding: 0.8rem 1rem; margin: 0.6rem 0; background: var(--panel); }
  .option strong { display: block; color: var(--accent); margin-bottom: 0.2rem; }
  .option:disabled strong { color: var(--muted); }
  .option span { color: var(--muted); font-size: 0.92em; }
  .ident { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1.5rem; margin: 0.6rem 0 0.8rem; }
  .ident dt { color: var(--muted); }
  .ident dd { margin: 0; font-weight: 600; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .progress { display: grid; gap: 0.5rem; }
  .progress progress { width: 100%; }
  .progress button { justify-self: start; }
  .file input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .file span { display: inline-block; padding: 0.45em 1em; border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer; }
  .file:hover span { border-color: var(--accent-line); }
  .file:focus-within span { outline: 2px solid var(--accent-line); outline-offset: 2px; }
  .result, .expert { margin-top: 1rem; }
  .head { align-items: flex-start; }
  .expert summary { cursor: pointer; }
</style>
