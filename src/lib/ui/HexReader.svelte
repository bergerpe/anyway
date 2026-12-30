<script lang="ts">
  import { tr } from '../i18n.svelte';
  import { radio, withLink } from '../radio/connection.svelte';

  let addrHex = $state('01000000');
  let lengthHex = $state('400');
  let busy = $state(false);
  let error = $state<string | null>(null);
  let result = $state<{ addr: number; bytes: Uint8Array } | null>(null);

  async function read() {
    if (!radio.link || radio.busy) return;
    const addr = parseInt(addrHex, 16), len = parseInt(lengthHex, 16);
    if (!Number.isFinite(addr) || !Number.isFinite(len) || len <= 0) { error = tr('Adresse und Länge als Hex-Zahl angeben.', 'Enter address and length as hex numbers.'); return; }
    busy = true; error = null;
    try { result = { addr, bytes: (await withLink((link) => link.readRange(addr, len)))! }; }
    catch (e) { error = e instanceof Error ? e.message : String(e); }
    finally { busy = false; }
  }

  function save() {
    if (!result) return;
    const name = `d890uv-${result.addr.toString(16).padStart(8, '0')}-${result.bytes.length.toString(16)}.bin`;
    const url = URL.createObjectURL(new Blob([result.bytes as BlobPart]));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
  }

  function dump(addr: number, b: Uint8Array, max = 1024): string {
    const lines: string[] = [];
    for (let i = 0; i < Math.min(b.length, max); i += 16) {
      const row = b.subarray(i, i + 16);
      const hx = Array.from(row, (x) => x.toString(16).padStart(2, '0')).join(' ');
      const asc = Array.from(row, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('');
      lines.push(`${(addr + i).toString(16).padStart(8, '0')}  ${hx.padEnd(47)}  |${asc}|`);
    }
    if (b.length > max) lines.push(tr(`… ${b.length - max} weitere Bytes (Datei speichern für alles)`, `… ${b.length - max} more bytes (save the file for everything)`));
    return lines.join('\n');
  }
</script>

<div class="row">
  <label class="field"><span>{tr('Adresse (hex)', 'Address (hex)')}</span><input type="text" bind:value={addrHex} style="width: 9em" /></label>
  <label class="field"><span>{tr('Länge (hex)', 'Length (hex)')}</span><input type="text" bind:value={lengthHex} style="width: 7em" /></label>
  <button onclick={read} disabled={radio.busy}>{busy ? tr('Lese …', 'Reading …') : tr('Lesen', 'Read')}</button>
</div>
{#if error}<p class="note">{error}</p>{/if}
{#if result}
  <pre class="dump">{dump(result.addr, result.bytes)}</pre>
  <button onclick={save}>{tr('Als .bin speichern', 'Save as .bin')}</button>
{/if}

<style>
  .row { display: flex; gap: 0.75rem; align-items: flex-end; flex-wrap: wrap; margin-top: 0.8rem; }
  .dump { font-size: 0.85em; background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.75rem; overflow-x: auto; }
</style>
