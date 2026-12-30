// AnyTone cable protocol – pure functions without input or output, hence testable.
// Confirmed on the AT-D890UV: PROGRAM, identification (0x02), read (R), END. See docs/protocol.md.
import { tr } from '../i18n.svelte';

export const BLOCK = 16;
/** Largest read length per command, tested on the D890UV (0x80 works, 0xFF does not). */
export const MAX_READ = 0x80;

const enc = new TextEncoder();
export const CMD_PROGRAM = enc.encode('PROGRAM');
export const CMD_IDENT = new Uint8Array([0x02]);
export const CMD_END = enc.encode('END');
export const ACK = 0x06;
export const PROGRAM_REPLY = new Uint8Array([0x51, 0x58, ACK]); // "QX" ACK

export const IDENT_REPLY_LEN = 16;
export const readReplyLen = (len: number) => 1 + 4 + 1 + len + 1 + 1;

export class ProtocolError extends Error {}

export function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
}

export function equal(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function addrBytes(addr: number): number[] {
  return [(addr >>> 24) & 0xff, (addr >>> 16) & 0xff, (addr >>> 8) & 0xff, addr & 0xff];
}

/** "R" addr(4, big endian) len(1) */
export function encodeRead(addr: number, len = BLOCK): Uint8Array {
  return new Uint8Array([0x52, ...addrBytes(addr), len]);
}

/** Sum over address, length and data, modulo 256. */
export function checksum(bytes: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < bytes.length; i++) s += bytes[i];
  return s & 0xff;
}

/**
 * Write command "W" addr(4) 0x10 data[16] csum ACK – 24 bytes; the radio answers with ACK.
 * From the USB capture of the original software (docs/memory-map.md, "Schreiben").
 */
export function encodeWrite(addr: number, data: Uint8Array): Uint8Array {
  if (data.length !== BLOCK) throw new RangeError(tr(`Schreiben nur in ${BLOCK}-Byte-Blöcken`, `Writing only in ${BLOCK}-byte blocks`));
  if (addr % BLOCK) throw new RangeError(tr(`Adresse 0x${addr.toString(16)} nicht auf ${BLOCK} Bytes ausgerichtet`, `Address 0x${addr.toString(16)} not aligned to ${BLOCK} bytes`));
  const body = new Uint8Array([...addrBytes(addr), BLOCK, ...data]);
  return new Uint8Array([0x57, ...body, checksum(body), ACK]);
}

/** Reply: "W" addr(4) len(1) data[len] csum ACK */
export function decodeReadReply(reply: Uint8Array, addr: number, len = BLOCK): Uint8Array {
  const where = `${tr('Lesen', 'Read')} 0x${addr.toString(16).padStart(8, '0')}`;
  if (reply.length !== readReplyLen(len)) {
    throw new ProtocolError(tr(`${where}: ${reply.length} statt ${readReplyLen(len)} Bytes (${hex(reply) || 'nichts'})`, `${where}: ${reply.length} instead of ${readReplyLen(len)} bytes (${hex(reply) || 'nothing'})`));
  }
  const head = reply.subarray(1, 6);
  if (reply[0] !== 0x57 || !equal(head, new Uint8Array([...addrBytes(addr), len])) || reply[reply.length - 1] !== ACK) {
    throw new ProtocolError(tr(`${where}: unerwarteter Kopf oder fehlendes ACK (${hex(reply)})`, `${where}: unexpected header or missing ACK (${hex(reply)})`));
  }
  const data = reply.subarray(6, 6 + len);
  const expected = checksum(reply.subarray(1, 6 + len));
  if (reply[6 + len] !== expected) {
    throw new ProtocolError(tr(`${where}: Prüfsumme 0x${reply[6 + len].toString(16)} statt 0x${expected.toString(16)}`, `${where}: checksum 0x${reply[6 + len].toString(16)} instead of 0x${expected.toString(16)}`));
  }
  return data.slice();
}

export interface Identity {
  model: string; // e.g. "D890UV"
  variant: number; // 0x03 on the test radio
  hardware: string; // e.g. "V100"
  raw: string;
}

/** Anyway writes to this model only. Older AnyTone radios (AT-D878UV, AT-D578UV …) report the same USB chip
 *  but have a different memory layout – writing would leave them with an unusable configuration. */
export const SUPPORTED_MODEL = 'D890UV';

/** Error text if the connected radio must not be written to, otherwise null. */
export function unsupportedReason(id: Identity | null): string | null {
  if (!id) return tr('Kein Funkgerät verbunden.', 'No radio connected.');
  if (id.model !== SUPPORTED_MODEL) return tr(`Verbunden ist ein AnyTone „${id.model || '?'}“. Anyway schreibt nur ins AT-D890UV – Schreiben abgebrochen, am Gerät wurde nichts geändert.`, `The connected radio is an AnyTone "${id.model || '?'}". Anyway writes only to the AT-D890UV – writing cancelled, nothing was changed on the radio.`);
  return null;
}

/** Reply to 0x02: "I" model(7, null-terminated) variant(1) HW(5) .. ACK – 16 bytes */
export function decodeIdent(reply: Uint8Array): Identity {
  if (reply.length !== IDENT_REPLY_LEN || reply[0] !== 0x49 || reply[15] !== ACK) {
    throw new ProtocolError(tr(`Kennung: unerwartete Antwort (${hex(reply) || 'nichts'})`, `Identification: unexpected response (${hex(reply) || 'nothing'})`));
  }
  const text = (b: Uint8Array) => new TextDecoder('ascii').decode(b).split('\0')[0];
  return {
    model: text(reply.subarray(1, 8)),
    variant: reply[8],
    hardware: text(reply.subarray(9, 14)),
    raw: hex(reply),
  };
}
