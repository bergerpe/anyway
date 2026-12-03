// Connection to the radio via Web Serial (Firefox, Chrome, Edge, Chromium; not Safari).
// Schreiben nur über src/lib/d890/write.ts (ganze Bereiche, Regeln aus Runde 7).

import {
  BLOCK, MAX_READ, CMD_END, CMD_IDENT, CMD_PROGRAM, IDENT_REPLY_LEN, PROGRAM_REPLY, ProtocolError,
  decodeIdent, decodeReadReply, encodeRead, encodeWrite, ACK, equal, hex, readReplyLen, type Identity,
} from './protocol';
import { tr } from '../i18n.svelte';

/** USB-Kennung des AT-D890UV (STM32 Virtual ComPort). */
export const D890UV_USB = { usbVendorId: 0x0483, usbProductId: 0x5740 };

export const webSerialSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;

/** Gepufferter Leser: sammelt alles, was vom Gerät kommt, und liefert genau n Bytes. */
class ByteStream {
  private buf = new Uint8Array(0);
  private wake: (() => void) | null = null;
  private closed = false;

  constructor(private reader: ReadableStreamDefaultReader<Uint8Array>) {
    void this.pump();
  }

  private async pump() {
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value?.length) {
          const next = new Uint8Array(this.buf.length + value.length);
          next.set(this.buf);
          next.set(value, this.buf.length);
          this.buf = next;
          this.wake?.();
        }
      }
    } catch {
      // Gerät getrennt oder Port geschlossen
    } finally {
      this.closed = true;
      this.wake?.();
    }
  }

  discard() {
    this.buf = new Uint8Array(0);
  }

  async take(n: number, timeoutMs: number): Promise<Uint8Array> {
    const deadline = Date.now() + timeoutMs;
    while (this.buf.length < n && !this.closed) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, left);
        this.wake = () => { clearTimeout(t); resolve(); };
      });
      this.wake = null;
    }
    const out = this.buf.slice(0, Math.min(n, this.buf.length));
    this.buf = this.buf.slice(out.length);
    return out;
  }

  async cancel() {
    try { await this.reader.cancel(); } catch { /* egal */ }
    this.reader.releaseLock();
  }
}

export class AnytoneLink {
  private stream: ByteStream | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private inProgram = false;
  /** Nach einer zu kurzen Antwort (Zeitüberschreitung) ist die Zuordnung Befehl ↔ Antwort nicht mehr sicher. */
  private broken = false;

  private constructor(private port: SerialPort) {}

  /** Fragt den Browser nach dem Gerät (Dialog). Muss aus einem Klick heraus aufgerufen werden. */
  static async request(): Promise<AnytoneLink> {
    if (!webSerialSupported()) throw new Error(tr('Dieser Browser kann nicht auf serielle Geräte zugreifen. Bitte Firefox, Chrome, Edge oder Chromium verwenden.', 'This browser cannot access serial devices. Please use Firefox, Chrome, Edge or Chromium.'));
    const port = await navigator.serial.requestPort({ filters: [D890UV_USB] });
    return new AnytoneLink(port);
  }

  async open() {
    await this.port.open({ baudRate: 115200 }); // bei USB-CDC ohne Bedeutung
    this.stream = new ByteStream(this.port.readable!.getReader());
    this.writer = this.port.writable!.getWriter();
  }

  private async xfer(data: Uint8Array, replyLen: number, timeoutMs = 1000, force = false): Promise<Uint8Array> {
    if (!this.stream || !this.writer) throw new Error(tr('Nicht verbunden', 'Not connected'));
    if (this.broken && !force) throw new ProtocolError(tr('Verbindung gestört (Antwort blieb aus) – bitte trennen und neu verbinden.', 'Connection disturbed (no response) – please disconnect and connect again.'));
    // Reste einer verspäteten Antwort dürfen nie als Antwort auf diesen Befehl gelten
    this.stream.discard();
    await this.writer.write(data);
    const r = await this.stream.take(replyLen, timeoutMs);
    if (r.length < replyLen) this.broken = true;
    return r;
  }

  async enterProgramMode() {
    this.stream?.discard();
    const r = await this.xfer(CMD_PROGRAM, PROGRAM_REPLY.length);
    if (!equal(r, PROGRAM_REPLY)) throw new ProtocolError(tr(`Gerät antwortet nicht auf PROGRAM (${hex(r) || 'nichts'})`, `Radio does not respond to PROGRAM (${hex(r) || 'nothing'})`));
    this.inProgram = true;
  }

  async identify(): Promise<Identity> {
    return decodeIdent(await this.xfer(CMD_IDENT, IDENT_REPLY_LEN));
  }

  /** Liest `len` Bytes (16 … 128) ab `addr`. */
  async readBlock(addr: number, len = BLOCK): Promise<Uint8Array> {
    if (len < 1 || len > MAX_READ) throw new RangeError(tr(`Leselänge ${len} außerhalb 1…${MAX_READ}`, `Read length ${len} outside 1…${MAX_READ}`));
    return decodeReadReply(await this.xfer(encodeRead(addr, len), readReplyLen(len)), addr, len);
  }

  /** Schreibt genau 16 Bytes. Das Gerät übernimmt sie erst beim Verlassen des Programmiermodus. */
  async writeBlock(addr: number, data: Uint8Array): Promise<void> {
    const r = await this.xfer(encodeWrite(addr, data), 1);
    if (r.length !== 1 || r[0] !== ACK) {
      throw new ProtocolError(tr(`Schreiben 0x${addr.toString(16).padStart(8, '0')}: Antwort ${hex(r) || 'nichts'} statt 06`, `Write 0x${addr.toString(16).padStart(8, '0')}: response ${hex(r) || 'nothing'} instead of 06`));
    }
  }

  /** Liest einen Bereich in 16-Byte-Blöcken; `onProgress` bekommt gelesene und gesamte Bytes. */
  async readRange(addr: number, length: number, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
    const total = Math.ceil(length / BLOCK) * BLOCK;
    const out = new Uint8Array(total);
    for (let off = 0; off < total; off += MAX_READ) {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      const n = Math.min(MAX_READ, total - off);
      out.set(await this.readBlock(addr + off, n), off);
      if (onProgress && (off / MAX_READ) % 16 === 0) onProgress(off + n, total);
    }
    onProgress?.(total, total);
    return out;
  }

  /** Verlässt den Programmiermodus. Das Gerät startet danach neu und trennt die USB-Verbindung. */
  async close() {
    try {
      if (this.inProgram) await this.xfer(CMD_END, 1, 500, true);
    } catch { /* Gerät evtl. schon weg */ }
    this.inProgram = false;
    try { this.writer?.releaseLock(); } catch { /* egal */ }
    await this.stream?.cancel();
    try { await this.port.close(); } catch { /* egal */ }
    this.stream = null;
    this.writer = null;
  }
}
