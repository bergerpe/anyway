<script lang="ts">
  import { data, ensureData } from '../data/store.svelte';
  import { NET_SOURCES } from '../talkgroups';
  import { regionById } from '../model/regions';
  import { i18n, opt, tr } from '../i18n.svelte';

  $effect(() => { void ensureData(); });
  const sources = $derived(Object.entries(data.index?.sources ?? {}));
</script>

{#if sources.length}
  <details>
    <summary class="hint">{tr('Datenquellen', 'Data sources')} ({tr('Stand', 'as of')} {new Date(data.index!.generated).toLocaleDateString(i18n.lang === 'en' ? 'en-GB' : 'de-AT')}) – {tr('aufbereitet mit dem', 'prepared with the')}
      <a href="https://gitlab.com/oe3lrt/memory-channels-processor">Memory Channels Processor</a> {tr('von', 'by')} OE3LRT</summary>
    <ul class="hint">
      {#each sources as [id, s] (id)}
        <li>
          {#if s.source_url}<a href={s.source_url}>{s.source_name ?? id}</a>{:else}{s.source_name ?? id}{/if}
          {#if s.source_provider} – {s.source_provider}{/if}
          {#if s.source_license} ({s.source_license}){/if}
        </li>
      {/each}
      {#each Object.entries(data.index?.countries ?? {}).filter(([, c]) => c.asOf) as [cc3, c] (cc3)}
        <li>{tr(`${regionById(cc3)?.name ?? cc3}: ältere Liste vom`, `${opt(regionById(cc3)?.name ?? cc3)}: older list of`)} {new Date(c.asOf!).toLocaleDateString(i18n.lang === 'en' ? 'en-GB' : 'de-AT')}</li>
      {/each}
      {#if data.index?.missing?.length}
        <li>{tr('Derzeit ohne Repeaterliste', 'Currently without a repeater list')}: {data.index.missing.map((c) => opt(regionById(c)?.name ?? c)).join(', ')}</li>
      {/if}
      <li>{tr('DMR-Sprechgruppen', 'DMR talk groups')}: {#each Object.values(NET_SOURCES) as n, i (n.href)}{i ? ', ' : ''}<a href={n.href}>{n.text}</a>{/each}</li>
    </ul>
  </details>
{/if}
