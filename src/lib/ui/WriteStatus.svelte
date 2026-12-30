<script lang="ts">
  // Progress, restart notice and verification of a write (writejob.svelte.ts).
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
      <button onclick={() => verifyWrite(what)} disabled={radio.state !== 'connected' || radio.busy}>{tr('Prüfen', 'Verify')}</button></p>
  {:else if writeJob.phase === 'ok'}
    <p class="note">{tr('Geprüft', 'Verified')}: {done}</p>
  {/if}
  {#if writeJob.info}<p class="note">{writeJob.info}</p>{/if}
  {#if writeJob.error}<p class="note error">{writeJob.error}</p>{/if}
  {#if writeJob.incomplete}<p class="note error">{tr('Das Schreiben ist mittendrin abgebrochen, der Stand im Funkgerät kann unvollständig sein. Trenne oben die Verbindung (oder schalte das Gerät aus und ein), verbinde neu und schreibe noch einmal. Zum bisherigen Stand kommst du mit der Rückgängig-Datei aus deinen Downloads zurück: Seite „Sicherung“, Datei öffnen, zurückschreiben.',
    'Writing stopped halfway, so the state in the radio may be incomplete. Disconnect at the top (or switch the radio off and on), connect again and write once more. To return to the previous state, use the undo file in your downloads: page "Backup", open the file, restore it.')}</p>{/if}
{/if}
