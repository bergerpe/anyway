// Schreiben in den AT-D890UV nach den Regeln aus den Schreibtests (docs/memory-map.md, „Schreiben“):
//  - jede Tabelle vollständig ab ihrem Anfang schreiben; einzelne Blöcke verwirft das Gerät
//  - nur die Haupttabellen (X), nie die Plätze X ± 0x40000 – die verwaltet das Gerät selbst
//  - vorher einmal 0x04F80020 lesen, wie die Original-Software
//  - übernommen wird erst beim Verlassen des Programmiermodus (END); Zurücklesen vorher zeigt den alten Stand

import { BLOCK, MAX_READ } from '../radio/protocol';
import type { Region } from './backup';
import { ADDR } from './codeplug';
import { CONTACT_SECTION, INDEX_SECTION, MAX_CONTACTS, contactDataAddr, contactIndexAddr, encodeContacts, type ContactInput } from './contacts';
import { tr } from '../i18n.svelte';

/** Was die Schreibfunktion vom Gerät braucht (AnytoneLink oder ein Testdouble). */
export interface BlockDevice {
  readBlock(addr: number, len?: number): Promise<Uint8Array>;
  writeBlock(addr: number, data: Uint8Array): Promise<void>;
}

const PRE_WRITE_READ = 0x04f80020;

/** Liegt `addr` in einem Reserveplatz (X ± 0x40000), den das Gerät selbst verwaltet? */
export function isReserveSlot(addr: number): boolean {
  return addr >= 0x01000000 && addr < 0x08000000 && addr % 0x80000 >= 0x40000;
}

export function checkRegions(regions: Region[]): void {
  for (const r of regions) {
    const where = `0x${r.addr.toString(16).padStart(8, '0')}`;
    if (r.addr % BLOCK || r.data.length % BLOCK || !r.data.length) throw new RangeError(tr(`${where}: nicht auf 16 Bytes ausgerichtet`, `${where}: not aligned to 16 bytes`));
    if (isReserveSlot(r.addr) || isReserveSlot(r.addr + r.data.length - 1)) throw new RangeError(tr(`${where}: liegt in einem Reserveplatz`, `${where}: lies in a reserve slot`));
  }
}

const abortCheck = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
};

/** Liest die Bereiche, die gleich überschrieben werden – für eine Rückgängig-Datei. */
export async function readRegions(dev: BlockDevice, regions: Region[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Region[]> {
  const total = regions.reduce((s, r) => s + r.data.length, 0);
  let done = 0, calls = 0;
  const out: Region[] = [];
  for (const r of regions) {
    const data = new Uint8Array(r.data.length);
    for (let o = 0; o < data.length; o += MAX_READ) {
      abortCheck(signal);
      const n = Math.min(MAX_READ, data.length - o);
      data.set(await dev.readBlock(r.addr + o, n), o);
      done += n;
      if (++calls % 32 === 0) onProgress?.(done, total);
    }
    out.push({ addr: r.addr, data });
  }
  onProgress?.(total, total);
  return out;
}

/** Schreibt die Bereiche vollständig, jeweils ab ihrem Anfang. Danach muss der Programmiermodus verlassen werden. */
export async function writeRegions(dev: BlockDevice, regions: Region[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<void> {
  checkRegions(regions);
  const total = regions.reduce((s, r) => s + r.data.length, 0);
  let done = 0;
  await dev.readBlock(PRE_WRITE_READ, BLOCK);
  for (const r of regions) {
    for (let o = 0; o < r.data.length; o += BLOCK) {
      abortCheck(signal);
      await dev.writeBlock(r.addr + o, r.data.subarray(o, o + BLOCK));
      done += BLOCK;
      if ((done / BLOCK) % 256 === 0) onProgress?.(done, total);
    }
  }
  onProgress?.(total, total);
}

/** Vergleicht nach dem Neustart, ob das Gerät alles übernommen hat. Liefert die erste abweichende Adresse oder null. */
export async function verifyRegions(dev: BlockDevice, regions: Region[], onProgress?: (done: number, total: number) => void): Promise<number | null> {
  const got = await readRegions(dev, regions, onProgress);
  for (let i = 0; i < regions.length; i++) {
    const a = regions[i].data, b = got[i].data;
    for (let o = 0; o < a.length; o++) if (a[o] !== b[o]) return regions[i].addr + o;
  }
  return null;
}

const pad16 = (b: Uint8Array) => {
  const out = new Uint8Array(Math.ceil(b.length / BLOCK) * BLOCK);
  out.set(b);
  return out;
};

/**
 * Die Kontaktbereiche so, wie die Original-Software sie schreibt (byte-gleich geprüft mit 116 236 Kontakten,
 * Runde 10): Kopf auf 16 Bytes aufgefüllt; Index in Abschnitten zu 32 000 Einträgen; Datensätze in Abschnitten zu
 * 200 000 Bytes, am Ende mit 00 bis zur nächsten 16-Byte-Grenze plus 0xA0 (Runde 2: 0x70 → 0x110).
 */
export function contactRegions(contacts: ContactInput[]): Region[] {
  const enc = encodeContacts(contacts);
  const dataLen = enc.data.length + (-enc.data.length & 0xf) + 0xa0;
  const data = new Uint8Array(dataLen);
  data.set(enc.data);
  if (contacts.length > MAX_CONTACTS) throw new RangeError(tr('Zu viele Kontakte (höchstens 500 000)', 'Too many contacts (at most 500,000)'));
  const out: Region[] = [{ addr: ADDR.contactHeader, data: pad16(enc.header) }];
  for (let off = 0; off < enc.index.length; off += INDEX_SECTION) {
    out.push({ addr: contactIndexAddr(off / 8), data: pad16(enc.index.slice(off, off + INDEX_SECTION)) });
  }
  // Datensätze in Abschnitte zu 200 000 Bytes (16-Byte-ausgerichtet), jeder an seiner Tabellenadresse.
  for (let off = 0; off < data.length; off += CONTACT_SECTION) {
    const addr = contactDataAddr(off);
    out.push({ addr, data: data.slice(off, off + CONTACT_SECTION) });
  }
  return out;
}
