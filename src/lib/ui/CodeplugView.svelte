<script lang="ts">
  import type { D890Codeplug } from '../d890/codeplug';

  let { codeplug }: { codeplug: D890Codeplug } = $props();
  let tab = $state<'channels' | 'talkgroups'>('channels');

  const f = (x: number) => x.toFixed(5).replace(/0{1,2}$/, '');
  const offset = (rx: number, tx: number) => {
    const d = Math.round((tx - rx) * 1e4) / 1e4;
    return d === 0 ? '' : `${d > 0 ? '+' : ''}${d.toFixed(d % 1 ? 3 : 1).replace(/0+$/, '').replace(/\.$/, '')}`;
  };
  const isDigital = (t: string) => t !== 'Analog';
</script>

<div class="tabs">
  <button class:active={tab === 'channels'} onclick={() => (tab = 'channels')}>Kanäle <b>{codeplug.channels.length}</b></button>
  <button class:active={tab === 'talkgroups'} onclick={() => (tab = 'talkgroups')}>Sprechgruppen <b>{codeplug.talkgroups.length}</b></button>
  {#if codeplug.radioId}<span class="hint id">Radio-ID {codeplug.radioId.id} · {codeplug.radioId.name}</span>{/if}
</div>

<div class="scroll">
  {#if tab === 'channels'}
    <table>
      <thead><tr>
        <th class="num">Nr</th><th>Name</th><th class="num">RX MHz</th><th class="num">Ablage</th><th>Art</th>
        <th>Leistung</th><th class="num">kHz</th><th>Ton</th><th>DMR</th>
      </tr></thead>
      <tbody>
        {#each codeplug.channels as c (c.number)}
          <tr>
            <td class="num">{c.number}</td>
            <td>{c.name}</td>
            <td class="num">{f(c.rxMHz)}</td>
            <td class="num">{offset(c.rxMHz, c.txMHz)}</td>
            <td>{c.type}</td>
            <td>{c.power}</td>
            <td class="num">{c.bandwidthKHz}</td>
            <td>{c.toneEncode ?? ''}{c.toneDecode && c.toneDecode !== c.toneEncode ? ` / ${c.toneDecode}` : ''}</td>
            <td>{#if isDigital(c.type)}CC{c.colorCode} · TS{c.timeslot} · {codeplug.talkgroups[c.talkgroupIndex]?.name ?? `#${c.talkgroupIndex}`}{/if}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <table>
      <thead><tr><th class="num">Nr</th><th class="num">ID</th><th>Name</th></tr></thead>
      <tbody>
        {#each codeplug.talkgroups as t (t.index)}
          <tr><td class="num">{t.index + 1}</td><td class="num">{t.id}</td><td>{t.name}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>
<p class="hint">Noch nicht dekodiert: Zonen, Scanlisten, Kontakte, Einstellungen, APRS – sie sind in der Sicherung
  enthalten und werden angezeigt, sobald ihr Aufbau bekannt ist.</p>

<style>
  .tabs { display: flex; gap: 0.25rem; align-items: center; border-bottom: 1px solid var(--border); margin: 1rem 0 0.75rem; }
  .tabs button { border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: none; color: var(--muted); margin-bottom: -1px; }
  .tabs button.active { color: var(--accent); border-bottom-color: var(--accent-line); font-weight: 600; }
  .tabs b { font-weight: 500; color: var(--off); margin-left: 0.3em; }
  .tabs .id { margin-left: auto; }
  .scroll { max-height: 30rem; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius); margin-bottom: 0.75rem; }
  .scroll thead th { position: sticky; top: 0; background: var(--panel); }
</style>
