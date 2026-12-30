// The backup currently loaded – kept when changing pages.
import { MemoryImage, createBackup, parseBackup, serializeBackup, type Backup, type Phase } from './backup';
import { decodeCodeplug, type D890Codeplug } from './codeplug';
import { withLink } from '../radio/connection.svelte';
import { tr } from '../i18n.svelte';

export interface Loaded {
  backup: Backup;
  image: MemoryImage;
  codeplug: D890Codeplug;
  source: 'radio' | 'file';
  fileName?: string;
  saved: boolean;
}

export const loaded = $state<{ current: Loaded | null }>({ current: null });

export function setBackup(backup: Backup, source: Loaded['source'], fileName?: string) {
  const image = new MemoryImage(backup.regions);
  loaded.current = { backup, image, codeplug: decodeCodeplug(image), source, fileName, saved: source === 'file' };
}

export async function openBackupFile(file: File) {
  setBackup(parseBackup(await file.text()), 'file', file.name);
}

export function downloadBackup() {
  const l = loaded.current;
  if (!l) return;
  const stamp = l.backup.createdAt.slice(0, 16).replace(/[:T]/g, '-');
  const url = URL.createObjectURL(new Blob([serializeBackup(l.backup)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: `d890uv-sicherung-${stamp}.json` }).click();
  URL.revokeObjectURL(url);
  l.saved = true;
}

/** Running full backup; kept here so that progress and result survive a page change. */
export const backupJob = $state<{ progress: { phase: Phase; done: number; total: number } | null; error: string | null }>({ progress: null, error: null });
let abort: AbortController | null = null;
export const cancelBackup = () => abort?.abort();

export const readBackup = () => withLink(async (link, identity) => {
  const signal = (abort = new AbortController()).signal;
  Object.assign(backupJob, { error: null, progress: { phase: 'scan', done: 0, total: 1 } });
  try {
    setBackup(await createBackup(link, identity, (phase, done, total) => (backupJob.progress = { phase, done, total }), signal), 'radio');
  } catch (e) {
    backupJob.error = e instanceof DOMException && e.name === 'AbortError' ? tr('Abgebrochen.', 'Cancelled.') : e instanceof Error ? e.message : String(e);
  } finally {
    backupJob.progress = null;
    abort = null;
  }
});
