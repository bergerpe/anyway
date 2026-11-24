<script lang="ts">
  // Fortschritt, Neustart-Hinweis und Prüfen eines Schreibvorgangs (writejob.svelte.ts).
  import { radio } from '../radio/connection.svelte';
  import { verifyWrite, writeJob, type WriteKind } from '../d890/writejob.svelte';

  let { kind, what, done }: { kind: WriteKind; what: string; done: string } = $props();
  const mine = $derived(writeJob.kind === kind);
</script>

{#if mine}
  {#if writeJob.phase === 'undo' || writeJob.phase === 'write' || writeJob.phase === 'verify'}
    <p>{writeJob.phase === 'undo' ? 'Sichere bisherigen Stand …' : writeJob.phase === 'write' ? 'Schreibe …' : 'Prüfe …'}
      <progress value={writeJob.progress}></progress></p>
  {:else if writeJob.phase === 'restart'}
    <p class="note">Geschrieben. Das Funkgerät übernimmt {what} beim Neustart (ca. 15 Sekunden).
      Danach oben wieder verbinden und
      <button onclick={() => verifyWrite(what)} disabled={radio.state !== 'connected'}>Prüfen</button></p>
  {:else if writeJob.phase === 'ok'}
    <p class="note">Geprüft: {done}</p>
  {/if}
  {#if writeJob.info}<p class="note">{writeJob.info}</p>{/if}
  {#if writeJob.error}<p class="note error">{writeJob.error}</p>{/if}
{/if}
