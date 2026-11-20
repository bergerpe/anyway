// Einmal geladene Daten für die ganze App.
import { loadCommon, loadIndex, loadRepeaters, type DataIndex, type RepeaterEntry } from './repeaters';

export const data = $state<{
  index: DataIndex | null;
  repeaters: RepeaterEntry[];
  common: RepeaterEntry[];
  error: string | null;
  loading: boolean;
}>({ index: null, repeaters: [], common: [], error: null, loading: false });

let started: Promise<void> | null = null;

/** Lädt Index, alle Länder und die gemeinsamen Kanäle (zusammen einige hundert KB). */
export function ensureData(): Promise<void> {
  started ??= (async () => {
    data.loading = true;
    try {
      const index = await loadIndex();
      const [repeaters, common] = await Promise.all([loadRepeaters(index, Object.keys(index.countries)), loadCommon()]);
      Object.assign(data, { index, repeaters, common, error: null });
    } catch (e) {
      data.error = e instanceof Error ? e.message : String(e);
      started = null;
    } finally {
      data.loading = false;
    }
  })();
  return started;
}
