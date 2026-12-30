// Data loaded once for the whole app.
import { loadCommon, loadIndex, loadRegions, loadRepeaters, type DataIndex, type NutsRegion, type RepeaterEntry } from './repeaters';

export const data = $state<{
  index: DataIndex | null;
  repeaters: RepeaterEntry[];
  common: RepeaterEntry[];
  regions: Record<string, NutsRegion>;
  error: string | null;
  loading: boolean;
}>({ index: null, repeaters: [], common: [], regions: {}, error: null, loading: false });

let started: Promise<void> | null = null;

/** Loads the index, all countries and the common channels (a few hundred KB in total). */
export function ensureData(): Promise<void> {
  started ??= (async () => {
    data.loading = true;
    try {
      const index = await loadIndex();
      const [repeaters, common, regions] = await Promise.all([loadRepeaters(index, Object.keys(index.countries)), loadCommon(), loadRegions(index)]);
      Object.assign(data, { index, repeaters, common, regions, error: null });
    } catch (e) {
      data.error = e instanceof Error ? e.message : String(e);
      started = null;
    } finally {
      data.loading = false;
    }
  })();
  return started;
}
