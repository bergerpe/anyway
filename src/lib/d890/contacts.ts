// Creates digital contacts for the AT-D890UV (counterpart of decodeContacts in codeplug.ts).
//
// Layout (docs/memory-map.md, "Digitaler Kontakt"):
//   0x07000000  header: u32 count, u32 end address of the records
//   0x07080000  index, sorted by key, 8 bytes each: u32 (BCD ID << 1), u32 offset from 0x07900000
//   0x07900000  records packed one after another: call type, call alert, 4 bytes BCD ID,
//               then 6 null-terminated UTF-16 texts: name, city, call sign, state, country, remarks
//
// Length limit (round 8): every text has at most 15 UTF-16 characters + null terminator. The original software reads
// the records one after another and at most 16 units per text; a longer text shifts all following
// fields and records. It shows only 8 characters of the call sign.
//
// Sections (round 9): the records are stored in sections of 200,000 bytes at 0x07900000, 0x07980000, … (0x80000
// apart). Offsets in the index and the padding count continuously across all sections; a record may cross
// a section boundary. The header holds the real memory address of the end.
//
// The index is split likewise: 32,000 entries (256,000 bytes) at 0x07080000, 0x07100000, … – 16 sections
// are enough for 500,000 contacts below 0x07900000. The data continues beyond 0x08000000 (round 10).
//
// Open (see aenderungsliste.md, "Noch zu testen"): meaning of the lowest index bit (group call?).

/** Size of a data section and distance of the sections in memory. */
export const CONTACT_SECTION = 200000;
export const CONTACT_SECTION_STEP = 0x80000;
export const INDEX_SECTION = 256000;
export const MAX_CONTACTS = 500000;

/** Memory address of index entry i (0-based). */
export function contactIndexAddr(i: number): number {
  const per = INDEX_SECTION / 8;
  return ADDR.contactIndex + Math.floor(i / per) * CONTACT_SECTION_STEP + (i % per) * 8;
}

/** Memory address for the continuous offset in the data area. */
export function contactDataAddr(offset: number): number {
  return ADDR.contactData + Math.floor(offset / CONTACT_SECTION) * CONTACT_SECTION_STEP + (offset % CONTACT_SECTION);
}

import { ADDR } from './codeplug';
import { tr } from '../i18n.svelte';

export interface ContactInput {
  id: number;
  callsign: string;
  name?: string;
  city?: string;
  state?: string;
  country?: string;
  remarks?: string;
  callType?: number; // 0 = private call (this is how the original software stores its contacts)
  callAlert?: number; // 0 = off
}

export interface EncodedContacts {
  header: Uint8Array; // an ADDR.contactHeader
  index: Uint8Array; // an ADDR.contactIndex
  data: Uint8Array; // an ADDR.contactData
}

export const MAX_TEXT = 15;
export const MAX_CALLSIGN = 8;

/** Shortens to at most `max` UTF-16 units without splitting a surrogate pair. */
export function clip(t: string | undefined, max = MAX_TEXT): string {
  let s = (t ?? '').trim();
  if (s.length <= max) return s;
  s = s.slice(0, max);
  if (/[\ud800-\udbff]$/.test(s)) s = s.slice(0, -1);
  return s.trimEnd();
}

/** The six texts of a contact in memory order, shortened as the radio requires. */
export function contactTexts(c: ContactInput): string[] {
  return [clip(c.name), clip(c.city), clip(c.callsign, MAX_CALLSIGN), clip(c.state), clip(c.country), clip(c.remarks)];
}

const toBcd = (n: number) => {
  const s = String(n).padStart(8, '0');
  return Uint8Array.from({ length: 4 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));
};
const putU32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);

export function contactRecord(c: ContactInput): Uint8Array {
  const texts = contactTexts(c);
  const len = 6 + texts.reduce((s, t) => s + (t.length + 1) * 2, 0);
  const r = new Uint8Array(len);
  r[0] = c.callType ?? 0;
  r[1] = c.callAlert ?? 0;
  r.set(toBcd(c.id), 2);
  let p = 6;
  for (const t of texts) {
    for (let i = 0; i < t.length; i++, p += 2) {
      const v = t.charCodeAt(i);
      r[p] = v & 0xff;
      r[p + 1] = v >> 8;
    }
    p += 2; // null terminator
  }
  return r;
}

export function encodeContacts(contacts: ContactInput[]): EncodedContacts {
  const sorted = [...contacts].sort((a, b) => a.id - b.id);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].id === sorted[i - 1].id) throw new Error(tr(`Kontakt-ID ${sorted[i].id} doppelt`, `Contact ID ${sorted[i].id} appears twice`));

  const records = sorted.map(contactRecord);
  const data = new Uint8Array(records.reduce((s, r) => s + r.length, 0));
  const index = new Uint8Array(records.length * 8);
  let off = 0;
  records.forEach((r, i) => {
    data.set(r, off);
    const bcd = toBcd(sorted[i].id);
    const key = ((bcd[0] << 24) | (bcd[1] << 16) | (bcd[2] << 8) | bcd[3]) >>> 0;
    putU32(index, i * 8, key * 2); // << 1 without sign overflow
    putU32(index, i * 8 + 4, off);
    off += r.length;
  });

  const header = new Uint8Array(8);
  putU32(header, 0, records.length);
  putU32(header, 4, contactDataAddr(data.length));
  return { header, index, data };
}

/** Memory needed in bytes (index + records), to judge the selection before writing. */
export function contactsSize(contacts: ContactInput[]): number {
  return contacts.reduce((s, c) => s + 8 + 6 + contactTexts(c).reduce((t, x) => t + (x.length + 1) * 2, 0), 0);
}

/**
 * Contacts in the CSV format of the original software ("DMRDigitalContactList.CSV"), for importing there.
 * Columns, quotes and CRLF as in the export of the original software (round 2).
 */
export function contactsToCpsCsv(contacts: ContactInput[]): string {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ['No.', 'Radio ID', 'Callsign', 'Name', 'City', 'State', 'Country', 'Remarks', 'Call Type', 'Call Alert'];
  const rows = [...contacts].sort((a, b) => a.id - b.id).map((c, i) => {
    const [name, city, callsign, state, country, remarks] = contactTexts(c);
    return [i + 1, c.id, callsign, name, city, state, country, remarks,
      c.callType === 1 ? 'Group Call' : 'Private Call', 'None'].map(q).join(',');
  });
  return [head.map(q).join(','), ...rows].join('\r\n') + '\r\n';
}
