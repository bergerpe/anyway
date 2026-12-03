<script lang="ts">
  import { data, ensureData } from '../data/store.svelte';
  import { NET_SOURCES } from '../talkgroups';

  $effect(() => { void ensureData(); });
  const sources = $derived(Object.entries(data.index?.sources ?? {}));
</script>

{#if sources.length}
  <details>
    <summary class="hint">Datenquellen (Stand {new Date(data.index!.generated).toLocaleDateString('de-AT')}) – aufbereitet mit dem
      <a href="https://gitlab.com/oe3lrt/memory-channels-processor">Memory Channels Processor</a> von OE3LRT</summary>
    <ul class="hint">
      {#each sources as [id, s] (id)}
        <li>
          {#if s.source_url}<a href={s.source_url}>{s.source_name ?? id}</a>{:else}{s.source_name ?? id}{/if}
          {#if s.source_provider} – {s.source_provider}{/if}
          {#if s.source_license} ({s.source_license}){/if}
        </li>
      {/each}
      <li>DMR-Sprechgruppen: {#each Object.values(NET_SOURCES) as n, i (n.href)}{i ? ', ' : ''}<a href={n.href}>{n.text}</a>{/each}</li>
    </ul>
  </details>
{/if}
