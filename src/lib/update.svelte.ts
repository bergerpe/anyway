// Update check: when online, compare the running program with the one on the server.
// The build writes version.json with the file name of the entry script (vite.config.ts); that name carries a
// content hash and changes only when the code changes – not with the daily repeater data.
export const update = $state<{ available: boolean; version: string }>({ available: false, version: '' });

/** File name of the running entry script, e.g. index-AbC123.js (null in the dev server). */
function runningEntry(): string | null {
  const src = document.querySelector<HTMLScriptElement>('script[type="module"][src*="assets/"]')?.src;
  return src ? new URL(src).pathname.split('/').pop() ?? null : null;
}

export async function checkForUpdate(): Promise<void> {
  const mine = runningEntry();
  if (!mine || !navigator.onLine) return; // offline: keep using the stored version
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (!res.ok) return;
    const j = (await res.json()) as { entry?: string; version?: string };
    if (j.entry && j.entry !== mine) Object.assign(update, { available: true, version: j.version ?? '' });
  } catch {
    // no network or server not reachable: nothing to do
  }
}

/** Check at start, every 30 minutes, when the tab becomes visible again and when the network returns. */
export function startUpdateCheck(): void {
  if (!import.meta.env.PROD) return;
  void checkForUpdate();
  setInterval(checkForUpdate, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void checkForUpdate(); });
  window.addEventListener('online', () => void checkForUpdate());
}
