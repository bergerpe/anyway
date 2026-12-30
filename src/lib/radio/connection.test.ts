import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlannedWrite, writeJob } from '../d890/writejob.svelte';
import { connect, disconnect, radio, withLink } from './connection.svelte';
import { checksum } from './protocol';

/** Fake serial port that answers like the radio; `silent` simulates a pulled cable. */
function fakePort() {
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const log: string[] = [];
  let lost = () => {};
  const port = {
    silent: false,
    addEventListener: (_: string, f: () => void) => (lost = f),
    open: async () => {}, close: async () => {},
    readable: new ReadableStream<Uint8Array>({ start: (c) => { out = c; } }),
    writable: new WritableStream<Uint8Array>({ write(d) {
      const text = new TextDecoder().decode(d);
      const cmd = text === 'PROGRAM' || text === 'END' ? text : d[0] === 0x02 ? 'ID' : String.fromCharCode(d[0]);
      log.push(cmd);
      if (port.silent) return;
      const ident = new Uint8Array(16);
      ident.set(new TextEncoder().encode('ID890UV'));
      ident[8] = 3; ident.set(new TextEncoder().encode('V100'), 9); ident[15] = 6;
      const read = () => { const body = [...d.subarray(1, 6), ...new Uint8Array(d[5])]; return new Uint8Array([0x57, ...body, checksum(body), 6]); };
      const reply = cmd === 'PROGRAM' ? new Uint8Array([0x51, 0x58, 6]) : cmd === 'ID' ? ident : cmd === 'R' ? read() : new Uint8Array([6]);
      setTimeout(() => { try { out.enqueue(reply); } catch { /* stream already closed */ } }, 0);
    } }),
  };
  return { port, log, pull: () => { port.silent = true; lost(); } };
}

describe('exclusive use of the cable', () => {
  let f: ReturnType<typeof fakePort>;
  const regions = [{ addr: 0x01000000, data: new Uint8Array(0x2000) }]; // 512 blocks
  const count = (c: string) => f.log.filter((x) => x === c).length;

  beforeEach(async () => {
    f = fakePort();
    vi.stubGlobal('navigator', { serial: { requestPort: async () => f.port } });
    Object.assign(radio, { link: null, identity: null, state: 'disconnected', busy: false, error: null });
    await connect();
    expect(radio.error).toBeNull();
    expect(radio.identity?.model).toBe('D890UV');
  });

  it('refuses to disconnect or to start a second operation during a write', async () => {
    const job = startPlannedWrite('restore', regions);
    await vi.waitFor(() => expect(count('W')).toBeGreaterThan(5));
    await disconnect();
    expect(count('END')).toBe(0);
    expect(await withLink(async () => 'second')).toBeUndefined();
    await job;
    expect(count('W')).toBe(512);
    expect(f.log.at(-1)).toBe('END');
    expect(writeJob).toMatchObject({ phase: 'restart', error: null, incomplete: false });
    expect(radio).toMatchObject({ busy: false, state: 'restarting' });
  });

  it('reports an incomplete write when the cable is pulled', async () => {
    const job = startPlannedWrite('restore', regions);
    await vi.waitFor(() => expect(count('W')).toBeGreaterThan(5));
    f.pull();
    await job;
    expect(count('END')).toBe(0);
    expect(writeJob).toMatchObject({ phase: 'idle', incomplete: true });
    expect(writeJob.error).toBeTruthy();
    expect(radio).toMatchObject({ busy: false, state: 'disconnected', link: null });
    expect(radio.error).toBeTruthy();
  });
});
