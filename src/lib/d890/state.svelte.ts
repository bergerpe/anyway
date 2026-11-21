// Die aktuell geladene Sicherung – bleibt beim Seitenwechsel erhalten.
import { MemoryImage, parseBackup, serializeBackup, type Backup } from './backup';
import { decodeCodeplug, type D890Codeplug } from './codeplug';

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
