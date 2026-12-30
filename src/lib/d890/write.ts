// Writing to the AT-D890UV by the rules found in the write tests (docs/memory-map.md, "Schreiben"):
//  - write every table completely from its start; the radio discards single blocks
//  - only the main tables (X), never the slots X ± 0x40000 – the radio manages those itself
//  - read 0x04F80020 once before, like the original software
//  - applied only when leaving program mode (END); reading back before that shows the old state

import { BLOCK, MAX_READ } from '../radio/protocol';
import type { Region } from './backup';
import { ADDR } from './codeplug';
import { CONTACT_SECTION, INDEX_SECTION, MAX_CONTACTS, contactDataAddr, contactIndexAddr, encodeContacts, type ContactInput } from './contacts';
import { tr } from '../i18n.svelte';

/** What the write function needs from the radio (AnytoneLink or a test double). */
export interface BlockDevice {
  readBlock(addr: number, len?: number): Promise<Uint8Array>;
  writeBlock(addr: number, data: Uint8Array): Promise<void>;
}

const PRE_WRITE_READ = 0x04f80020;

/** Is `addr` in a reserve slot (X ± 0x40000) that the radio manages itself? */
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
  if (signal?.aborted) throw new DOMException(tr('Abgebrochen', 'Cancelled'), 'AbortError');
};

/** Reads the regions that are about to be overwritten – for an undo file. */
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

/** Writes the regions completely, each from its start. Program mode must be left afterwards. */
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

/** Compares after the restart whether the radio applied everything. Returns the first differing address or null. */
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
 * The contact regions as the original software writes them (checked byte by byte with 116,236 contacts,
 * round 10): header padded to 16 bytes; index in sections of 32,000 entries; records in sections of
 * 200,000 bytes, at the end 00 up to the next 16-byte boundary plus 0xA0 (round 2: 0x70 → 0x110).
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
  // Records in sections of 200,000 bytes (16-byte aligned), each at its table address.
  for (let off = 0; off < data.length; off += CONTACT_SECTION) {
    const addr = contactDataAddr(off);
    out.push({ addr, data: data.slice(off, off + CONTACT_SECTION) });
  }
  return out;
}
