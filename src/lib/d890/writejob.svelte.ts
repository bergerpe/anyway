// Gemeinsamer Ablauf zum Schreiben ins Funkgerät (Regeln: write.ts) und sein Zustand.
// Der Zustand überdauert den Seitenwechsel und den Neustart des Funkgeräts, damit nach dem
// erneuten Verbinden geprüft werden kann.
import { radio, disconnect } from '../radio/connection.svelte';
import { serializeBackup, type Region } from './backup';
import { checkRegions, readRegions, verifyRegions, writeRegions } from './write';

export type WriteKind = 'contacts' | 'bootimage';

export const writeJob = $state<{
  kind: WriteKind | null;
  phase: 'idle' | 'undo' | 'write' | 'restart' | 'verify' | 'ok';
  progress: number;
  regions: Region[] | null;
  error: string | null;
}>({ kind: null, phase: 'idle', progress: 0, regions: null, error: null });

export const writeBusy = () => ['undo', 'write', 'verify'].includes(writeJob.phase);

function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

/**
 * Bisherigen Stand als Rückgängig-Datei speichern, Bereiche schreiben, Verbindung beenden (END),
 * damit das Funkgerät die Daten beim Neustart übernimmt.
 */
export async function startWrite(kind: WriteKind, regions: Region[], undoPrefix: string): Promise<void> {
  const link = radio.link;
  if (!link || !radio.identity || writeBusy()) return;
  Object.assign(writeJob, { kind, regions, error: null, progress: 0 });
  try {
    checkRegions(regions);
    writeJob.phase = 'undo';
    const old = await readRegions(link, regions, (d, t) => (writeJob.progress = d / t));
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    saveFile(`${undoPrefix}-${stamp}.json`, serializeBackup({
      createdAt: new Date().toISOString(),
      radio: { model: radio.identity.model, variant: radio.identity.variant, hardware: radio.identity.hardware },
      regions: old,
    }));
    writeJob.phase = 'write';
    writeJob.progress = 0;
    await writeRegions(link, regions, (d, t) => (writeJob.progress = d / t));
    writeJob.phase = 'restart';
    await disconnect(); // END: erst jetzt übernimmt das Gerät die Daten
  } catch (e) {
    writeJob.phase = 'idle';
    writeJob.error = (e as Error).message;
  }
}

/** Nach dem Neustart zurücklesen und vergleichen. */
export async function verifyWrite(what: string): Promise<void> {
  const link = radio.link;
  if (!link || !writeJob.regions) return;
  writeJob.phase = 'verify';
  writeJob.progress = 0;
  try {
    const bad = await verifyRegions(link, writeJob.regions, (d, t) => (writeJob.progress = d / t));
    writeJob.phase = bad == null ? 'ok' : 'idle';
    if (bad != null) writeJob.error = `Abweichung bei 0x${bad.toString(16).padStart(8, '0')} – das Funkgerät hat ${what} nicht vollständig übernommen.`;
  } catch (e) {
    writeJob.phase = 'restart';
    writeJob.error = (e as Error).message;
  }
}
