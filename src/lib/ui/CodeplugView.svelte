<script lang="ts">
  import type { D890Codeplug } from '../d890/codeplug';

  let { codeplug }: { codeplug: D890Codeplug } = $props();
  let tab = $state<'channels' | 'zones' | 'scan' | 'talkgroups' | 'contacts'>('channels');
  const chName = (n: number | null) => (n == null ? '–' : (codeplug.channels.find((c) => c.number === n)?.name ?? `#${n}`));
  const tgName = (i: number) => codeplug.talkgroups[i]?.name ?? `#${i}`;

  const f = (x: number) => x.toFixed(5).replace(/0{1,2}$/, '');
  const offset = (rx: number, tx: number) => {
    const d = Math.round((tx - rx) * 1e4) / 1e4;
    return d === 0 ? '' : `${d > 0 ? '+' : ''}${d.toFixed(d % 1 ? 3 : 1).replace(/0+$/, '').replace(/\.$/, '')}`;
  };
  const isDigital = (t: string) => t !== 'Analog';
</script>

<div class="tabs">
  <button class:active={tab === 'channels'} onclick={() => (tab = 'channels')}>Kanäle <b>{codeplug.channels.length}</b></button>
  <button class:active={tab === 'zones'} onclick={() => (tab = 'zones')}>Zonen <b>{codeplug.zones.length}</b></button>
  <button class:active={tab === 'scan'} onclick={() => (tab = 'scan')}>Scanlisten <b>{codeplug.scanLists.length}</b></button>
  <button class:active={tab === 'talkgroups'} onclick={() => (tab = 'talkgroups')}>Sprechgruppen <b>{codeplug.talkgroups.length}</b></button>
  <button class:active={tab === 'contacts'} onclick={() => (tab = 'contacts')}>Kontakte <b>{codeplug.contacts.length}</b></button>
  {#if codeplug.radioIds.length}<span class="hint id">Radio-ID {codeplug.radioIds.map((r) => `${r.id} · ${r.name}`).join(', ')}</span>{/if}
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
  {:else if tab === 'zones'}
    <table>
      <thead><tr><th class="num">Nr</th><th>Name</th><th>Kanäle</th><th>A</th><th>B</th></tr></thead>
      <tbody>
        {#each codeplug.zones as z (z.index)}
          <tr><td class="num">{z.index + 1}</td><td>{z.name}</td><td>{z.members.map(chName).join(', ')}</td>
            <td>{chName(z.channelA)}</td><td>{chName(z.channelB)}</td></tr>
        {/each}
      </tbody>
    </table>
  {:else if tab === 'scan'}
    <table>
      <thead><tr><th class="num">Nr</th><th>Name</th><th>Kanäle</th><th>Priorität</th><th class="num">Verweilen s</th></tr></thead>
      <tbody>
        {#each codeplug.scanLists as l (l.index)}
          <tr><td class="num">{l.index + 1}</td><td>{l.name}</td><td>{l.members.map(chName).join(', ')}</td>
            <td>{l.prioritySelect ? [l.priorityChannel1, l.priorityChannel2].filter((x) => x != null).map(chName).join(', ') : 'aus'}</td>
            <td class="num">{l.dwellTime}</td></tr>
        {/each}
      </tbody>
    </table>
  {:else if tab === 'talkgroups'}
    <table>
      <thead><tr><th class="num">Nr</th><th class="num">ID</th><th>Name</th></tr></thead>
      <tbody>
        {#each codeplug.talkgroups as t (t.index)}
          <tr><td class="num">{t.index + 1}</td><td class="num">{t.id}</td><td>{t.name}</td></tr>
        {/each}
      </tbody>
    </table>
    {#each codeplug.rxGroupLists as g (g.index)}
      <p class="hint pad">RX-Gruppenliste „{g.name}“: {g.talkgroups.map(tgName).join(', ')}</p>
    {/each}
  {:else}
    <table>
      <thead><tr><th class="num">ID</th><th>Rufzeichen</th><th>Name</th><th>Ort</th></tr></thead>
      <tbody>
        {#each codeplug.contacts as k (k.id)}
          <tr><td class="num">{k.id}</td><td>{k.callsign}</td><td>{k.name}</td><td>{k.city}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>
<p class="hint">Noch nicht dekodiert: Einstellungen, APRS, Roaming, SMS – sie sind in der Sicherung enthalten und
  werden angezeigt, sobald ihr Aufbau bekannt ist.</p>

<style>
  .tabs { display: flex; gap: 0.25rem; align-items: center; border-bottom: 1px solid var(--border); margin: 1rem 0 0.75rem; }
  .tabs button { border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: none; color: var(--muted); margin-bottom: -1px; }
  .tabs button.active { color: var(--accent); border-bottom-color: var(--accent-line); font-weight: 600; }
  .tabs b { font-weight: 500; color: var(--off); margin-left: 0.3em; }
  .tabs { flex-wrap: wrap; }
  .tabs .id { margin-left: auto; }
  .pad { padding: 0 0.75rem; }
  .scroll { max-height: 30rem; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius); margin-bottom: 0.75rem; }
  .scroll thead th { position: sticky; top: 0; background: var(--panel); }
</style>
