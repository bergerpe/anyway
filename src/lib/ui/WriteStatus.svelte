<script lang="ts">
  // Fortschritt, Neustart-Hinweis und Prüfen eines Schreibvorgangs (writejob.svelte.ts).
  import { radio } from '../radio/connection.svelte';
  import { verifyWrite, writeJob, type WriteKind } from '../d890/writejob.svelte';
  import { tr } from '../i18n.svelte';

  let { kind, what, done }: { kind: WriteKind; what: string; done: string } = $props();
  const mine = $derived(writeJob.kind === kind);
</script>

{#if mine}
  {#if writeJob.phase === 'undo' || writeJob.phase === 'write' || writeJob.phase === 'verify'}
    <p>{writeJob.phase === 'undo' ? tr('Sichere bisherigen Stand …', 'Saving the previous state …') : writeJob.phase === 'write' ? tr('Schreibe …', 'Writing …') : tr('Prüfe …', 'Verifying …')}
      <progress value={writeJob.progress}></progress></p>
  {:else if writeJob.phase === 'restart'}
    <p class="note">{tr(`Geschrieben. Das Funkgerät übernimmt ${what} beim Neustart (ca. 15 Sekunden). Danach oben wieder verbinden und`,
      `Written. The radio applies ${what} when it restarts (about 15 seconds). Then connect again at the top and`)}
      <button onclick={() => verifyWrite(what)} disabled={radio.state !== 'connected'}>{tr('Prüfen', 'Verify')}</button></p>
  {:else if writeJob.phase === 'ok'}
    <p class="note">{tr('Geprüft', 'Verified')}: {done}</p>
  {/if}
  {#if writeJob.info}<p class="note">{writeJob.info}</p>{/if}
  {#if writeJob.error}<p class="note error">{writeJob.error}</p>{/if}
{/if}
