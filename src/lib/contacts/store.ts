// Die heruntergeladene user.csv im Browser behalten (IndexedDB), damit sie offline und nach einem
// Neuladen wieder da ist. Schlägt das fehl (privates Fenster usw.), muss die Datei neu gewählt werden.

const DB = 'anyway', STORE = 'files', KEY = 'radioid-user.csv';

export interface StoredList { text: string; fileName: string; fileDate: number; loadedAt: number }

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  }).finally(() => db.close()) as Promise<T>;
}

export async function loadList(): Promise<StoredList | null> {
  try { return (await tx<StoredList | undefined>('readonly', (s) => s.get(KEY))) ?? null; } catch { return null; }
}
export async function saveList(l: StoredList): Promise<void> {
  try { await tx('readwrite', (s) => s.put(l, KEY)); } catch { /* nur Komfort */ }
}
export async function clearList(): Promise<void> {
  try { await tx('readwrite', (s) => s.delete(KEY)); } catch { /* egal */ }
}
