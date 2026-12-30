// Shared procedure for writing to the radio (rules: write.ts) and its state.
// The state survives page changes and the restart of the radio, so the result can be verified after
// connecting again.
import { endSession, radio, withLink } from '../radio/connection.svelte';
import type { AnytoneLink } from '../radio/serial';
import { serializeBackup, type Region } from './backup';
import { unsupportedReason, type Identity } from '../radio/protocol';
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
  /** The last write stopped halfway: the radio may hold an incomplete state. */
  incomplete: boolean;
}>({ kind: null, phase: 'idle', progress: 0, regions: null, error: null, info: null, incomplete: false });

export function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

const progress = (done: number, total: number) => (writeJob.progress = done / total);

function saveUndo(prefix: string, identity: Identity, regions: Region[]) {
  const createdAt = new Date().toISOString();
  const { model, variant, hardware } = identity;
  saveFile(`${prefix}-${createdAt.slice(0, 16).replace(/[:T]/g, '-')}.json`, serializeBackup({ createdAt, radio: { model, variant, hardware }, regions }));
}

/**
 * Common frame of all writes: `prepare` saves the undo file and returns the regions to write (null = nothing to do).
 * Afterwards the session is ended (END), so that the radio applies the data when it restarts.
 */
async function run(kind: WriteKind, prepare: (link: AnytoneLink, identity: Identity) => Promise<Region[] | null>): Promise<void> {
  await withLink(async (link, identity) => {
    Object.assign(writeJob, { kind, phase: 'idle', regions: null, error: null, info: null, incomplete: false, progress: 0 });
    const bad = unsupportedReason(identity);
    if (bad) { writeJob.error = bad; return; }
    try {
      const regions = await prepare(link, identity);
      if (!regions) { writeJob.phase = 'idle'; return; }
      checkRegions(regions);
      writeJob.regions = regions;
      writeJob.phase = 'write';
      writeJob.progress = 0;
      await writeRegions(link, regions, progress);
      writeJob.phase = 'restart';
      await endSession(); // END: only now the radio applies the data
    } catch (e) {
      writeJob.incomplete = writeJob.phase === 'write';
      writeJob.phase = 'idle';
      writeJob.error = (e as Error).message;
    }
  });
}

/** Saves the previous state of the regions as an undo file, then writes them. */
export const startWrite = (kind: WriteKind, regions: Region[], undoPrefix: string): Promise<void> =>
  run(kind, async (link, identity) => {
    checkRegions(regions);
    writeJob.phase = 'undo';
    saveUndo(undoPrefix, identity, await readRegions(link, regions, progress));
    return regions;
  });

/**
 * Reads whole tables, changes them and writes the used blocks (configwrite.ts). `plan` receives the tables as read
 * and returns the regions to write; the undo file holds the used blocks of the old state.
 */
export const startTableWrite = (
  kind: WriteKind, tables: number[], slot: number,
  plan: (old: Map<number, Uint8Array>) => Region[], undoOf: (old: Map<number, Uint8Array>) => Region[], undoPrefix: string,
): Promise<void> =>
  run(kind, async (link, identity) => {
    writeJob.phase = 'undo';
    const read = await readRegions(link, tables.map((addr) => ({ addr, data: new Uint8Array(slot) })), progress);
    const old = new Map(read.map((r) => [r.addr, r.data]));
    const regions = plan(old);
    if (!regions.length) {
      writeJob.info = tr('Das Funkgerät hat diesen Stand schon – es gibt nichts zu schreiben.', 'The radio already has this state – there is nothing to write.');
      return null;
    }
    checkRegions(regions);
    saveUndo(undoPrefix, identity, undoOf(old));
    return regions;
  });

/** Writes regions whose undo file was already saved (restore: full backup of the previous state). */
export const startPlannedWrite = (kind: WriteKind, regions: Region[]): Promise<void> => run(kind, async () => regions);

/** Reads back after the restart and compares. */
export async function verifyWrite(what: string): Promise<void> {
  const regions = writeJob.regions;
  if (!regions) return;
  await withLink(async (link) => {
    writeJob.phase = 'verify';
    writeJob.progress = 0;
    writeJob.error = null;
    try {
      const bad = await verifyRegions(link, regions, progress);
      writeJob.phase = bad == null ? 'ok' : 'idle';
      if (bad != null) writeJob.error = tr(`Abweichung bei 0x${bad.toString(16).padStart(8, '0')} – das Funkgerät hat ${what} nicht vollständig übernommen.`,
        `Mismatch at 0x${bad.toString(16).padStart(8, '0')} – the radio did not fully apply ${what}.`);
    } catch (e) {
      writeJob.phase = 'restart';
      writeJob.error = (e as Error).message;
    }
  });
}
