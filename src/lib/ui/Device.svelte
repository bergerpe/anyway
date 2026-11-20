<script lang="ts">
  import { AnytoneLink, webSerialSupported } from '../radio/serial';
  import type { Identity } from '../radio/protocol';

  let link = $state<AnytoneLink | null>(null);
  let identity = $state<Identity | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let info = $state<string | null>(null);

  let addrHex = $state('01000000');
  let lengthHex = $state('1000');
  let progress = $state<{ done: number; total: number } | null>(null);
  let result = $state<{ addr: number; bytes: Uint8Array } | null>(null);
  let abort = $state<AbortController | null>(null);

  const supported = webSerialSupported();

  async function run(fn: () => Promise<void>) {
    busy = true; error = null; info = null;
    try { await fn(); } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally { busy = false; }
  }

  const connect = () => run(async () => {
    const l = await AnytoneLink.request();
    await l.open();
    try {
      await l.enterProgramMode();
      identity = await l.identify();
      link = l;
    } catch (e) {
      await l.close();
      throw e;
    }
  });

  const disconnect = () => run(async () => {
    await link?.close();
    link = null; identity = null;
    info = 'Programmiermodus beendet. Das Funkgerät startet jetzt neu (ca. 15 Sekunden).';
  });

  const read = () => run(async () => {
    if (!link) return;
    const addr = parseInt(addrHex, 16), len = parseInt(lengthHex, 16);
    if (!Number.isFinite(addr) || !Number.isFinite(len) || len <= 0) throw new Error('Adresse und Länge als Hex-Zahl angeben.');
    abort = new AbortController();
    progress = { done: 0, total: len };
    try {
      const bytes = await link.readRange(addr, len, (done, total) => (progress = { done, total }), abort.signal);
      result = { addr, bytes };
    } finally { abort = null; }
  });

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

<section class="card">
  <h2>Funkgerät</h2>

  {#if !supported}
    <p class="note">Dieser Browser kann nicht auf das Programmierkabel zugreifen. Bitte Chrome, Edge oder Chromium verwenden
      (Firefox und Safari unterstützen Web Serial nicht).</p>
  {:else if !link}
    <p>Funkgerät mit dem USB-Kabel verbinden und einschalten, dann auf „Verbinden“ klicken und im Dialog
      <em>STM32 Virtual ComPort</em> auswählen.</p>
    <p class="hint">Linux: Der Benutzer muss Zugriff auf <code>/dev/ttyACM*</code> haben (Gruppe <code>uucp</code> bzw.
      <code>dialout</code>). Windows und macOS: kein Treiber nötig.</p>
    <button class="primary" onclick={connect} disabled={busy}>{busy ? 'Verbinde …' : 'Verbinden'}</button>
  {:else}
    <dl class="ident">
      <dt>Modell</dt><dd>AT-{identity?.model}</dd>
      <dt>Variante</dt><dd class="mono">0x{identity?.variant.toString(16).padStart(2, '0')}</dd>
      <dt>Hardware</dt><dd>{identity?.hardware}</dd>
    </dl>
    <p class="hint">Das Gerät ist im Programmiermodus. Beim Trennen startet es neu.</p>

    <h3>Speicher lesen (nur lesend)</h3>
    <div class="row">
      <label class="field"><span>Adresse (hex)</span><input type="text" class="mono" bind:value={addrHex} style="width: 9em" /></label>
      <label class="field"><span>Länge (hex)</span><input type="text" class="mono" bind:value={lengthHex} style="width: 7em" /></label>
      <button onclick={read} disabled={busy}>Lesen</button>
      {#if abort}<button onclick={() => abort?.abort()}>Abbrechen</button>{/if}
    </div>
    {#if progress && busy}
      <progress max={progress.total} value={progress.done}></progress>
      <span class="hint">{Math.round((progress.done / progress.total) * 100)} %</span>
    {/if}
    {#if result}
      <pre class="dump">{dump(result.addr, result.bytes)}</pre>
      <button onclick={save}>Als .bin speichern</button>
    {/if}

    <p style="margin-top: 1.5rem"><button onclick={disconnect} disabled={busy}>Trennen</button></p>
  {/if}

  {#if error}<p class="note">{error}</p>{/if}
  {#if info}<p class="hint">{info}</p>{/if}
</section>

<style>
  .ident { display: grid; grid-template-columns: max-content 1fr; gap: 0.2rem 1rem; margin: 0 0 0.75rem; }
  .ident dt { color: var(--muted); }
  .ident dd { margin: 0; font-weight: 600; }
  .row { display: flex; gap: 0.75rem; align-items: flex-end; flex-wrap: wrap; }
  .dump { font-family: var(--mono); font-size: 0.82em; background: var(--bg); border: 1px solid var(--border);
          border-radius: 8px; padding: 0.75rem; overflow-x: auto; }
  progress { width: 100%; max-width: 24rem; }
</style>
