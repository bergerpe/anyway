<script lang="ts">
  import { connect, radio, serialSupported } from '../radio/connection.svelte';
  import { createBackup, type Phase } from '../d890/backup';
  import { downloadBackup, loaded, openBackupFile, setBackup } from '../d890/state.svelte';
  import HexReader from './HexReader.svelte';
  import CodeplugView from './CodeplugView.svelte';

  let busy = $state(false);
  let error = $state<string | null>(null);
  let progress = $state<{ phase: Phase; done: number; total: number; started: number } | null>(null);
  let abort = $state<AbortController | null>(null);

  const phaseLabel = { scan: 'Speicher abtasten', read: 'Belegte Bereiche lesen' };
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
      error = e instanceof DOMException && e.name === 'AbortError' ? 'Abgebrochen.' : e instanceof Error ? e.message : String(e);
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

  const kb = (n: number) => `${Math.round(n / 1024).toLocaleString('de-AT')} KB`;
</script>

<h2>Sicherung</h2>
<p class="hint">Den ganzen Speicher des Funkgeräts lesen und als Datei aufheben – oder eine gespeicherte Sicherung ansehen.</p>

<div class="grid">
  {#if radio.state !== 'connected'}
    <section class="card">
      <span class="label">Funkgerät verbinden</span>
      <p class="hint">Gerät mit dem USB-Kabel anstecken, einschalten, dann verbinden und im Dialog
        <em>STM32 Virtual ComPort</em> wählen.</p>
      <button class="option" onclick={connect} disabled={!serialSupported || radio.state !== 'disconnected'}>
        <strong>Kabel</strong>
        <span>{serialSupported
          ? 'USB-Programmierkabel: lesen und schreiben.'
          : 'Dieser Browser kann nicht auf serielle Geräte zugreifen: Chrome, Edge oder Chromium verwenden.'}</span>
      </button>
      {#if radio.state === 'restarting'}<p class="hint">Das Funkgerät startet nach dem Trennen neu – ca. 15 Sekunden.</p>{/if}
      <p class="hint">Linux: Zugriff auf <code>/dev/ttyACM*</code> über die Gruppe <code>uucp</code> bzw. <code>dialout</code>.
        Eine VM mit der Original-Software muss das Gerät freigeben.</p>
    </section>
  {:else}
    <section class="card">
      <span class="label">Gerät</span>
      <dl class="ident">
        <dt>Modell</dt><dd>AT-{radio.identity?.model}</dd>
        <dt>Hardware</dt><dd>{radio.identity?.hardware} · Variante 0x{radio.identity?.variant.toString(16).padStart(2, '0')}</dd>
      </dl>
      <p class="hint">Liest den gesamten Speicher, nichts wird verändert. Dauer etwa 3 Minuten.</p>
      {#if !busy}
        <button class="primary" onclick={readBackup}>Komplette Sicherung lesen</button>
      {:else if progress}
        <div class="progress">
          <div class="row"><span>{phaseLabel[progress.phase]} · {progress.phase === 'scan' ? 1 : 2}/2</span><span>{percent} %</span></div>
          <progress max={progress.total} value={progress.done}></progress>
          <button onclick={() => abort?.abort()}>Abbrechen</button>
        </div>
      {/if}
    </section>
  {/if}

  <section class="card">
    <span class="label">Sicherungsdatei</span>
    <p class="hint">Eine gespeicherte Sicherung ansehen – funktioniert auch ohne Funkgerät und offline.</p>
    <label class="file">
      <input type="file" accept=".json,application/json" onchange={onFile} />
      <span>Sicherung öffnen …</span>
    </label>
  </section>
</div>

{#if error}<p class="note">{error}</p>{/if}

{#if loaded.current}
  {@const l = loaded.current}
  <section class="card result">
    <div class="row head">
      <div>
        <span class="label">{l.source === 'radio' ? 'Aus dem Funkgerät gelesen' : `Datei ${l.fileName ?? ''}`}</span>
        <p class="hint">AT-{l.backup.radio.model} {l.backup.radio.hardware} · {new Date(l.backup.createdAt).toLocaleString('de-AT')}
          · {l.backup.regions.length} Bereiche, {kb(l.image.size)}</p>
      </div>
      <button class={l.saved ? '' : 'primary'} onclick={downloadBackup}>{l.saved ? 'Erneut speichern' : 'Sicherung speichern'}</button>
    </div>
    {#if !l.saved}<p class="note">Bitte die Sicherung als Datei speichern – sie ist die Grundlage, um später zum jetzigen Stand zurückzukehren.</p>{/if}
    <CodeplugView codeplug={l.codeplug} />
  </section>
{/if}

{#if radio.state === 'connected'}
  <details class="card expert">
    <summary class="label">Für Experten: Speicher als Hex lesen</summary>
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
