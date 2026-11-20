<script lang="ts">
  import { connect, radio, serialSupported } from '../radio/connection.svelte';

  let busy = $state(false);
  let error = $state<string | null>(null);
  let addrHex = $state('01000000');
  let lengthHex = $state('1000');
  let progress = $state<{ done: number; total: number } | null>(null);
  let result = $state<{ addr: number; bytes: Uint8Array } | null>(null);
  let abort = $state<AbortController | null>(null);

  async function read() {
    const link = radio.link;
    if (!link) return;
    const addr = parseInt(addrHex, 16), len = parseInt(lengthHex, 16);
    if (!Number.isFinite(addr) || !Number.isFinite(len) || len <= 0) { error = 'Adresse und Länge als Hex-Zahl angeben.'; return; }
    busy = true; error = null;
    abort = new AbortController();
    progress = { done: 0, total: len };
    try {
      result = { addr, bytes: await link.readRange(addr, len, (done, total) => (progress = { done, total }), abort.signal) };
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false; abort = null;
    }
  }

  function save() {
    if (!result) return;
    const name = `d890uv-${result.addr.toString(16).padStart(8, '0')}-${result.bytes.length.toString(16)}.bin`;
    const url = URL.createObjectURL(new Blob([result.bytes as BlobPart]));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
  }

  function dump(addr: number, b: Uint8Array, max = 512): string {
    const lines: string[] = [];
    for (let i = 0; i < Math.min(b.length, max); i += 16) {
      const row = b.subarray(i, i + 16);
      const hx = Array.from(row, (x) => x.toString(16).padStart(2, '0')).join(' ');
      const asc = Array.from(row, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('');
      lines.push(`${(addr + i).toString(16).padStart(8, '0')}  ${hx.padEnd(47)}  |${asc}|`);
    }
    if (b.length > max) lines.push(`… ${b.length - max} weitere Bytes`);
    return lines.join('\n');
  }
</script>

{#if radio.state !== 'connected'}
  <section class="card connect">
    <h2>Funkgerät verbinden</h2>
    <p class="hint">Gerät mit dem USB-Kabel anstecken, einschalten, dann verbinden und im Dialog
      <em>STM32 Virtual ComPort</em> wählen.</p>

    <button class="option" onclick={connect} disabled={!serialSupported || radio.state !== 'disconnected'}>
      <strong>Kabel</strong>
      <span>{serialSupported
        ? 'USB-Programmierkabel. Lesen, später auch Schreiben und Firmware-Updates.'
        : 'Dieser Browser kann nicht auf serielle Geräte zugreifen: Chrome, Edge oder Chromium verwenden.'}</span>
    </button>
    <button class="option" disabled>
      <strong>Bluetooth</strong>
      <span>Noch nicht unterstützt.</span>
    </button>

    {#if radio.state === 'restarting'}<p class="hint">Das Funkgerät startet nach dem Trennen neu – bitte ca. 15 Sekunden warten.</p>{/if}
    <p class="hint">Linux: Zugriff auf <code>/dev/ttyACM*</code> über die Gruppe <code>uucp</code> (Arch) bzw.
      <code>dialout</code> (Debian/Ubuntu). Läuft eine VM mit der Original-Software, muss sie das Gerät freigeben.</p>
  </section>
{:else}
  <section class="card">
    <span class="label">Gerät</span>
    <dl class="ident">
      <dt>Modell</dt><dd>AT-{radio.identity?.model}</dd>
      <dt>Variante</dt><dd>0x{radio.identity?.variant.toString(16).padStart(2, '0')}</dd>
      <dt>Hardware</dt><dd>{radio.identity?.hardware}</dd>
      <dt>Modus</dt><dd>Programmiermodus · beim Trennen startet das Gerät neu</dd>
    </dl>
  </section>

  <section class="card">
    <span class="label">Speicher lesen · nur lesend</span>
    <div class="row">
      <label class="field"><span>Adresse (hex)</span><input type="text" bind:value={addrHex} style="width: 9em" /></label>
      <label class="field"><span>Länge (hex)</span><input type="text" bind:value={lengthHex} style="width: 7em" /></label>
      <button onclick={read} disabled={busy}>Lesen</button>
      {#if abort}<button onclick={() => abort?.abort()}>Abbrechen</button>{/if}
    </div>
    {#if progress && busy}
      <progress max={progress.total} value={progress.done}></progress>
      <span class="hint">{Math.round((progress.done / progress.total) * 100)} %</span>
    {/if}
    {#if error}<p class="note">{error}</p>{/if}
    {#if result}
      <pre class="dump">{dump(result.addr, result.bytes)}</pre>
      <button onclick={save}>Als .bin speichern</button>
    {/if}
  </section>
{/if}

<style>
  section + section { margin-top: 1rem; }
  .connect { max-width: 34rem; }
  .option {
    display: block;
    width: 100%;
    text-align: left;
    padding: 0.8rem 1rem;
    margin-bottom: 0.6rem;
    background: var(--panel);
  }
  .option strong { display: block; color: var(--accent); margin-bottom: 0.2rem; }
  .option:disabled strong { color: var(--muted); }
  .option span { color: var(--muted); font-size: 0.92em; }
  .ident { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1.5rem; margin: 0.6rem 0 0; }
  .ident dt { color: var(--muted); }
  .ident dd { margin: 0; font-weight: 600; }
  .row { display: flex; gap: 0.75rem; align-items: flex-end; flex-wrap: wrap; margin-top: 0.8rem; }
  .dump { font-size: 0.85em; background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
          padding: 0.75rem; overflow-x: auto; }
  progress { width: 100%; max-width: 24rem; }
</style>
