// Digitale Kontakte für den AT-D890UV erzeugen (Gegenstück zu decodeContacts in codeplug.ts).
//
// Aufbau (docs/memory-map.md, „Digitaler Kontakt“):
//   0x07000000  Kopf: u32 Anzahl, u32 Endadresse der Datensätze
//   0x07080000  Index, nach Schlüssel sortiert, je 8 Bytes: u32 (BCD-ID « 1), u32 Offset ab 0x07900000
//   0x07900000  Datensätze dicht hintereinander: Rufart, Rufton, 4 Bytes BCD-ID,
//               dann 6 nullterminierte UTF-16-Texte: Name, Stadt, Rufzeichen, Bundesland, Land, Bemerkung
//
// Längengrenze (Runde 8): Jeder Text hat höchstens 15 UTF-16-Zeichen + Nullterminator. Die Original-Software liest
// die Datensätze hintereinander und je Text höchstens 16 Einheiten; ein längerer Text verschiebt alle folgenden
// Felder und Datensätze. Das Rufzeichen zeigt sie nur mit 8 Zeichen an.
//
// Abschnitte (Runde 9): Die Datensätze liegen in Abschnitten zu 200 000 Bytes bei 0x07900000, 0x07980000, … (0x80000
// Abstand). Offsets im Index und das Auffüllen zählen fortlaufend über alle Abschnitte; ein Datensatz darf über eine
// Abschnittsgrenze laufen. Der Kopf enthält die echte Speicheradresse des Endes.
//
// Der Index liegt ebenso in Abschnitten: 32 000 Einträge (256 000 Bytes) bei 0x07080000, 0x07100000, … – 16 Abschnitte
// reichen für 500 000 Kontakte bis vor 0x07900000. Die Daten laufen über 0x08000000 hinaus weiter (Runde 10).
//
// Offen (siehe aenderungsliste.md, „Noch zu testen“): Bedeutung des untersten Index-Bits (Gruppenruf?).

/** Größe eines Datenabschnitts und Abstand der Abschnitte im Speicher. */
export const CONTACT_SECTION = 200000;
export const CONTACT_SECTION_STEP = 0x80000;
export const INDEX_SECTION = 256000;
export const MAX_CONTACTS = 500000;

/** Speicheradresse von Index-Eintrag i (0-basiert). */
export function contactIndexAddr(i: number): number {
  const per = INDEX_SECTION / 8;
  return ADDR.contactIndex + Math.floor(i / per) * CONTACT_SECTION_STEP + (i % per) * 8;
}

/** Speicheradresse zum fortlaufenden Offset im Datenbereich. */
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
  callType?: number; // 0 = Einzelruf (so speichert die Original-Software ihre Kontakte)
  callAlert?: number; // 0 = aus
}

export interface EncodedContacts {
  header: Uint8Array; // an ADDR.contactHeader
  index: Uint8Array; // an ADDR.contactIndex
  data: Uint8Array; // an ADDR.contactData
}

export const MAX_TEXT = 15;
export const MAX_CALLSIGN = 8;

/** Auf höchstens `max` UTF-16-Einheiten kürzen, ohne ein Ersatzzeichenpaar zu teilen. */
export function clip(t: string | undefined, max = MAX_TEXT): string {
  let s = (t ?? '').trim();
  if (s.length <= max) return s;
  s = s.slice(0, max);
  if (/[\ud800-\udbff]$/.test(s)) s = s.slice(0, -1);
  return s.trimEnd();
}

/** Die sechs Texte eines Kontakts in Speicherreihenfolge, gekürzt wie das Funkgerät sie verlangt. */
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
    p += 2; // Nullterminator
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
    putU32(index, i * 8, key * 2); // « 1 ohne Vorzeichenüberlauf
    putU32(index, i * 8 + 4, off);
    off += r.length;
  });

  const header = new Uint8Array(8);
  putU32(header, 0, records.length);
  putU32(header, 4, contactDataAddr(data.length));
  return { header, index, data };
}

/** Speicherbedarf in Bytes (Index + Datensätze), um die Auswahl vor dem Schreiben einzuschätzen. */
export function contactsSize(contacts: ContactInput[]): number {
  return contacts.reduce((s, c) => s + 8 + 6 + contactTexts(c).reduce((t, x) => t + (x.length + 1) * 2, 0), 0);
}

/**
 * Kontakte im CSV-Format der Original-Software („DMRDigitalContactList.CSV“), zum Import dort.
 * Spalten, Anführungszeichen und CRLF wie im Export der Original-Software (Runde 2).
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
