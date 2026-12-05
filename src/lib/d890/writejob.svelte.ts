// Gemeinsamer Ablauf zum Schreiben ins Funkgerät (Regeln: write.ts) und sein Zustand.
// Der Zustand überdauert den Seitenwechsel und den Neustart des Funkgeräts, damit nach dem
// erneuten Verbinden geprüft werden kann.
import { radio, disconnect } from '../radio/connection.svelte';
import { serializeBackup, type Region } from './backup';
import { unsupportedReason } from '../radio/protocol';
import { checkRegions, readRegions, verifyRegions, writeRegions } from './write';
import { tr } from '../i18n.svelte';

export type WriteKind = 'contacts' | 'bootimage' | 'config' | 'settings' | 'satellites' | 'restore';

export const writeJob = $state<{
  kind: WriteKind | null;
  phase: 'idle' | 'undo' | 'write' | 'restart' | 'verify' | 'ok';
  progress: number;
  regions: Region[] | null;
  error: string | null;
  info: string | null;
}>({ kind: null, phase: 'idle', progress: 0, regions: null, error: null, info: null });

export const writeBusy = () => ['undo', 'write', 'verify'].includes(writeJob.phase);

export function saveFile(name: string, text: string) {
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
  Object.assign(writeJob, { kind, regions, error: null, info: null, progress: 0 });
  const bad = unsupportedReason(radio.identity);
  if (bad) { writeJob.error = bad; return; }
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

/**
 * Tabellen ganz lesen, ändern, belegte Blöcke schreiben (configwrite.ts). `plan` bekommt die gelesenen Tabellen
 * und liefert die zu schreibenden Bereiche; die Rückgängig-Datei enthält die belegten Blöcke des alten Stands.
 */
export async function startTableWrite(
  kind: WriteKind, tables: number[], slot: number,
  plan: (old: Map<number, Uint8Array>) => Region[], undoOf: (old: Map<number, Uint8Array>) => Region[], undoPrefix: string,
): Promise<void> {
  const link = radio.link;
  if (!link || !radio.identity || writeBusy()) return;
  Object.assign(writeJob, { kind, regions: null, error: null, info: null, progress: 0 });
  const bad = unsupportedReason(radio.identity);
  if (bad) { writeJob.error = bad; return; }
  try {
    writeJob.phase = 'undo';
    const read = await readRegions(link, tables.map((addr) => ({ addr, data: new Uint8Array(slot) })), (d, t) => (writeJob.progress = d / t));
    const old = new Map(read.map((r) => [r.addr, r.data]));
    const regions = plan(old);
    if (!regions.length) {
      writeJob.phase = 'idle';
      writeJob.info = tr('Das Funkgerät hat diesen Stand schon – es gibt nichts zu schreiben.', 'The radio already has this state – there is nothing to write.');
      return;
    }
    checkRegions(regions);
    writeJob.regions = regions;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    saveFile(`${undoPrefix}-${stamp}.json`, serializeBackup({
      createdAt: new Date().toISOString(),
      radio: { model: radio.identity.model, variant: radio.identity.variant, hardware: radio.identity.hardware },
      regions: undoOf(old),
    }));
    writeJob.phase = 'write';
    writeJob.progress = 0;
    await writeRegions(link, regions, (d, t) => (writeJob.progress = d / t));
    writeJob.phase = 'restart';
    await disconnect();
  } catch (e) {
    writeJob.phase = 'idle';
    writeJob.error = (e as Error).message;
  }
}

/** Writes regions whose undo file was already saved (restore: full backup of the previous state). */
export async function startPlannedWrite(kind: WriteKind, regions: Region[]): Promise<void> {
  const link = radio.link;
  if (!link || !radio.identity || writeBusy()) return;
  Object.assign(writeJob, { kind, regions, error: null, info: null, progress: 0 });
  const bad = unsupportedReason(radio.identity);
  if (bad) { writeJob.error = bad; return; }
  try {
    checkRegions(regions);
    writeJob.phase = 'write';
    await writeRegions(link, regions, (d, t) => (writeJob.progress = d / t));
    writeJob.phase = 'restart';
    await disconnect();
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
    if (bad != null) writeJob.error = tr(`Abweichung bei 0x${bad.toString(16).padStart(8, '0')} – das Funkgerät hat ${what} nicht vollständig übernommen.`,
      `Mismatch at 0x${bad.toString(16).padStart(8, '0')} – the radio did not fully apply ${what}.`);
  } catch (e) {
    writeJob.phase = 'restart';
    writeJob.error = (e as Error).message;
  }
}
