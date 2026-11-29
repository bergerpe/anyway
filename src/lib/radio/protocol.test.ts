import { describe, expect, it } from 'vitest';
import { ProtocolError, checksum, decodeIdent, decodeReadReply, encodeRead, unsupportedReason } from './protocol';

const bytes = (s: string) => new Uint8Array(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));

describe('AnyTone-Protokoll', () => {
  it('dekodiert die Kennung des Testgeräts', () => {
    // Echte Antwort des AT-D890UV vom 2026-11-20
    const id = decodeIdent(bytes('49 44 38 39 30 55 56 00 03 56 31 30 30 00 00 06'));
    expect(id).toMatchObject({ model: 'D890UV', variant: 3, hardware: 'V100' });
    expect(unsupportedReason(id)).toBeNull();
  });

  it('sperrt das Schreiben bei anderen Modellen', () => {
    // gleicher Aufbau, Modell „D878UV“
    const id = decodeIdent(bytes('49 44 38 37 38 55 56 00 00 56 31 30 30 00 00 06'));
    expect(id.model).toBe('D878UV');
    expect(unsupportedReason(id)).toMatch(/D878UV/);
    expect(unsupportedReason(null)).toMatch(/Kein Funkgerät/);
  });

  it('baut den Lesebefehl', () => {
    expect(encodeRead(0x02fa0000)).toEqual(bytes('52 02 fa 00 00 10'));
  });

  it('prüft Kopf, Prüfsumme und ACK einer Leseantwort', () => {
    const addr = 0x01000000;
    const data = bytes('43 55 25 00 00 01 00 00 1c 00 15 15 13 00 13 00'); // echte Daten vom Gerät
    const body = new Uint8Array([0x01, 0x00, 0x00, 0x00, 0x10, ...data]);
    const reply = new Uint8Array([0x57, ...body, checksum(body), 0x06]);
    expect(decodeReadReply(reply, addr)).toEqual(data);

    const bad = reply.slice();
    bad[bad.length - 2] ^= 0xff;
    expect(() => decodeReadReply(bad, addr)).toThrow(ProtocolError);
    expect(() => decodeReadReply(reply, addr + 16)).toThrow(/Kopf/);
    expect(() => decodeReadReply(reply.subarray(0, 10), addr)).toThrow(/10 statt 24/);
  });
});
