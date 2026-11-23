// Zustand eines Schreibvorgangs – überdauert den Seitenwechsel und den Neustart des Funkgeräts,
// damit nach dem erneuten Verbinden geprüft werden kann.
import type { Region } from './backup';

export const writeJob = $state<{
  phase: 'idle' | 'undo' | 'write' | 'restart' | 'verify' | 'ok';
  progress: number;
  regions: Region[] | null;
  error: string | null;
}>({ phase: 'idle', progress: 0, regions: null, error: null });
