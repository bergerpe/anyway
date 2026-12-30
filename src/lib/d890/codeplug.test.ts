import { describe, expect, it } from 'vitest';
import { MemoryImage, createBackup, isEmptyProbe, parseBackup, serializeBackup, BLOCK_SIZE, SCAN_END, SCAN_START } from './backup';
import { channelAddr, dcs, decodeCodeplug, utf16 } from './codeplug';
import type { AnytoneLink } from '../radio/serial';

// Extract from a real AT-D890UV (FW 1.05), created with tools/dump_to_backup.py
import fixture from './fixtures/sample-backup.json?raw';
// After change round 1 (channels 1–3 changed, 2049 and 4000 new, see d890/runde-1/Channel.CSV)
import round1 from './fixtures/round1-backup.json?raw';
// After round 1b: exactly one change per channel (d890/runde-1b)
import round1b from './fixtures/round1b-backup.json?raw';
// After round 2: zones, scan list, radio ID, contacts, RX group list (d890/runde-2)
import round2 from './fixtures/round2-backup.json?raw';


// Expected values from the CSV export of the original software (Channel.CSV, DMRTalkGroups.CSV)
const expected: [number, string, number, number, string, string, number, number | null, number, 1 | 2, string][] = [
  // no., name, RX, TX, type, power, bandwidth, CTCSS, CC, TS, talk group
  [1, 'Channel 1', 435.525, 435.525, 'Analog', 'Turbo', 25, null, 1, 1, 'Disconnect'],
  [2, 'Channel 2', 436.325, 436.325, 'Digital', 'Turbo', 25, null, 1, 1, 'Disconnect'],
  [3, 'Channel 3', 437.575, 437.575, 'A+D TX A', 'Turbo', 25, null, 1, 1, 'Disconnect'],
  [4, 'Channel 4', 438.875, 438.875, 'D+A TX D', 'Turbo', 25, null, 1, 1, 'Disconnect'],
  [8, 'Channel 8', 145.875, 145.875, 'D+A TX D', 'Turbo', 12.5, null, 1, 1, 'Disconnect'],
  [9, 'Channel 9', 440.0, 440.0, 'Digital', 'High', 12.5, null, 1, 1, 'Disconnect'],
  [10, 'OE2XZR 2m', 145.6875, 145.0875, 'Analog', 'High', 12.5, 88.5, 1, 1, 'Disconnect'],
  [11, 'OE2XZR OE-L', 438.4, 430.8, 'Analog', 'High', 12.5, 88.5, 1, 1, 'Disconnect'],
  [12, 'OE2XZR DMR1', 438.6, 431.0, 'Digital', 'High', 12.5, null, 1, 1, 'Austria'],
  [13, 'OE2XZR DMR2', 438.6, 431.0, 'Digital', 'High', 12.5, null, 1, 2, 'Salzburg'],
  [14, 'APRS', 144.8, 144.8, 'Analog', 'High', 25, null, 1, 1, 'Disconnect'],
  [15, 'Hotspot', 432.6, 430.375, 'Digital', 'Low', 12.5, 88.5, 1, 1, 'Austria'],
];

describe('AT-D890UV Codeplug', () => {
  const backup = parseBackup(fixture);
  const cp = decodeCodeplug(new MemoryImage(backup.regions));

  it('findet alle 15 Kanäle', () => {
    expect(cp.channels.map((c) => c.number)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it.each(expected)('Kanal %i %s', (n, name, rx, tx, type, power, bw, ctcss, cc, ts, tg) => {
    const c = cp.channels.find((x) => x.number === n)!;
    expect(c).toMatchObject({ name, rxMHz: rx, txMHz: tx, type, power, bandwidthKHz: bw, colorCode: cc, timeslot: ts });
    expect(c.ctcssEncode).toBe(ctcss);
    expect(c.toneEncode).toBe(ctcss ? ctcss.toFixed(1) : null);
    expect(c.ctcssDecode).toBe(ctcss);
    expect(cp.talkgroups[c.talkgroupIndex].name).toBe(tg);
  });

  it('liest die 13 Sprechgruppen', () => {
    expect(cp.talkgroups.map((t) => [t.id, t.name])).toEqual([
      [4000, 'Disconnect'], [9, 'Local'], [232, 'Austria'], [2320, 'OE-Master'], [2321, 'Vienna'], [2323, 'NOE'],
      [2324, 'Burgenland'], [2325, 'OOE'], [2326, 'Steiermark'], [2327, 'Tirol'], [2328, 'Kaernten'],
      [2329, 'Vorarlberg'], [2322, 'Salzburg'],
    ]);
  });

  it('liest die Radio-ID', () => {
    expect(cp.radioId).toEqual({ id: 12345678, name: 'My Radio' });
  });

  it('UTF-16 endet an 0 oder ffff', () => {
    expect(utf16(new Uint8Array([0x41, 0, 0x42, 0, 0, 0, 0x43, 0]))).toBe('AB');
    expect(utf16(new Uint8Array([0x41, 0, 0xff, 0xff]))).toBe('A');
  });
});

describe('Änderungsrunde 1', () => {
  const cp = decodeCodeplug(new MemoryImage(parseBackup(round1).regions));
  const ch = (n: number) => cp.channels.find((c) => c.number === n)!;

  it('Kanaladressen in Bänken zu 128', () => {
    expect(channelAddr(1)).toBe(0x01000000);
    expect(channelAddr(2049)).toBe(0x01800000);
    expect(channelAddr(4000)).toBe(0x01f80f80);
    expect(channelAddr(4001)).toBe(0x01f81000); // VFO A
  });

  it('findet Kanäle laut Belegungs-Bitmap, auch 2049 und 4000', () => {
    expect(cp.channels.map((c) => c.number)).toEqual([...Array.from({ length: 15 }, (_, i) => i + 1), 2049, 4000]);
    expect(ch(2049)).toMatchObject({ name: 'TEST 2049', rxMHz: 145.125 });
    expect(ch(4000)).toMatchObject({ name: 'TEST 4000', rxMHz: 433.125 });
  });

  it('Kanal 1: DCS, Squelch, Reverse, eigener CTCSS, Korrektur, keine Scanliste', () => {
    expect(ch(1)).toMatchObject({
      toneDecode: 'D023N', toneEncode: 'D754I', squelchTone: true, reverse: true,
      customCtcssHz: 210, correctHz: 50, scanList: null, pttId: 'Start', optionalSignal: 'DTMF', busyLock: 2,
    });
  });

  it('Kanal 2: Color Codes, Slot, Sprechgruppe, PTT-Sperre, Rufbestätigung', () => {
    expect(ch(2)).toMatchObject({
      colorCode: 5, txColorCode: 9, timeslot: 2, pttProhibit: true, callConfirm: true, bandwidthKHz: 12.5,
      workAlone: true, dmrMode: 'Simplex', smsForbid: true,
    });
    expect(cp.talkgroups[ch(2).talkgroupIndex].name).toBe('Local');
  });

  it('Kanal 3: APRS RX', () => {
    expect(ch(3).aprsRx).toBe(true);
    expect(ch(4).aprsRx).toBe(false);
  });

  it('DCS-Codes', () => {
    expect(dcs(0x13)).toBe('D023N');
    expect(dcs(0x3ec)).toBe('D754I');
  });
});

describe('Änderungsrunde 1b', () => {
  const cp = decodeCodeplug(new MemoryImage(parseBackup(round1b).regions));
  const ch = (n: number) => cp.channels.find((c) => c.number === n)!;

  it.each([
    [1, { talkAround: true, reverse: false }],
    [5, { pttId: 'End' }],
    [7, { busyLock: 1 }], // Different CDT
    [4, { workAlone: true }],
    [6, { idleTx: true }],
    [8, { dmrMode: 'Double Slot' }],
    [9, { smsForbid: true }],
    [2049, { excludeRoaming: true, autoScan: false }],
    [4000, { autoScan: true, excludeRoaming: false }],
  ] as const)('Kanal %i', (n, fields) => {
    expect(ch(n)).toMatchObject(fields);
  });

  it('unveränderte Kanäle behalten ihre Werte', () => {
    expect(ch(12)).toMatchObject({ dmrMode: 'Repeater', workAlone: false, idleTx: false, pttId: 'Off', busyLock: 0 });
  });
});

describe('Änderungsrunde 2', () => {
  const cp = decodeCodeplug(new MemoryImage(parseBackup(round2).regions));

  it('Zonen mit Mitgliedern und A/B-Kanal', () => {
    expect(cp.zones).toEqual([
      { index: 0, name: 'Zone 1', members: [10, 11, 12, 13, 14, 15], channelA: 11, channelB: 14 },
      { index: 1, name: 'ZONE ZWEI', members: [10, 12, 14], channelA: 12, channelB: 14 },
      { index: 2, name: 'ZONE DREI', members: [15], channelA: 15, channelB: 15 },
    ]);
  });

  it('Scanlisten', () => {
    expect(cp.scanLists[0]).toMatchObject({
      name: 'Scan List 1', members: [1, 2, 3, 4, 5, 6, 7, 8], prioritySelect: 0, priorityChannel1: 1, priorityChannel2: 2,
      lookBackA: 1.5, lookBackB: 2.5, dropoutDelay: 2.9, dwellTime: 2.9,
    });
    expect(cp.scanLists[1]).toMatchObject({
      name: 'SCAN ZWEI', members: [10, 11], prioritySelect: 1, priorityChannel1: 10, priorityChannel2: null,
      lookBackA: 1, lookBackB: 3, dropoutDelay: 3.1, dwellTime: 3.5,
    });
  });

  it('Radio-IDs', () => {
    expect(cp.radioIds.map((r) => [r.id, r.name])).toEqual([[12345678, 'My Radio'], [2329999, 'ZWEITE ID']]);
  });

  it('RX-Gruppenliste, bei Kanal 12 eingetragen', () => {
    expect(cp.rxGroupLists).toHaveLength(1);
    expect(cp.rxGroupLists[0].name).toBe('RX Gruppe');
    expect(cp.rxGroupLists[0].talkgroups.map((i) => cp.talkgroups[i].name)).toEqual(['Austria', 'Salzburg']);
    expect(cp.channels.find((c) => c.number === 12)!.rxGroupList).toBe(0);
    expect(cp.channels.find((c) => c.number === 13)!.rxGroupList).toBeNull();
  });

  it('Digitale Kontakte', () => {
    expect(cp.contacts).toEqual([
      { id: 2320001, callsign: 'OE2TST', name: 'Test Eins', city: 'Salzburg', state: '', country: '', remarks: '', callType: 0, callAlert: 0 },
      { id: 2320002, callsign: 'OE2TSU', name: 'Test Zwei', city: '', state: '', country: '', remarks: '', callType: 0, callAlert: 0 },
    ]);
  });
});

describe('Sicherungsdatei', () => {
  it('Speichern und Laden ergibt dieselben Daten', () => {
    const b = parseBackup(fixture);
    const again = parseBackup(serializeBackup(b));
    expect(again.regions.map((r) => r.addr)).toEqual(b.regions.map((r) => r.addr));
    expect(again.regions[0].data).toEqual(b.regions[0].data);
    expect(again.radio.model).toBe('D890UV');
  });

  it('lehnt fremde Dateien ab', () => {
    expect(() => parseBackup('{"format":"etwas anderes"}')).toThrow(/Keine Sicherungsdatei/);
    expect(() => parseBackup('kein json')).toThrow(/kein gültiges JSON/);
  });
});

describe('Sicherung erstellen', () => {
  it('liest belegte 64-KB-Blöcke vollständig, auch Daten hinter leerem Seitenanfang', async () => {
    // Simulated radio: data only at SCAN_START + 0x120 (not at the start of a page) and at 0x01000000
    const mem = new Map<number, number>([[SCAN_START + 0x10, 0x11], [SCAN_START + 0x300, 0x22], [0x01000000, 0x33]]);
    let reads = 0;
    const link = {
      readBlock: async (addr: number, len: number) => {
        reads++;
        const out = new Uint8Array(len).fill(0xff);
        for (const [a, v] of mem) if (a >= addr && a < addr + len) out[a - addr] = v;
        return out;
      },
    } as unknown as AnytoneLink;
    const b = await createBackup(link, { model: 'D890UV', variant: 3, hardware: 'V100', raw: '' });
    expect(b.regions.map((r) => r.addr)).toEqual([SCAN_START, 0x01000000]);
    const img = new MemoryImage(b.regions);
    expect(img.read(SCAN_START + 0x300, 1)?.[0]).toBe(0x22); // was behind an empty 256-byte start
    expect(img.read(SCAN_START + 0x10, 1)?.[0]).toBe(0x11);
    expect(img.size).toBe(2 * BLOCK_SIZE);
    expect(isEmptyProbe(0x00440000, new Uint8Array([...Array(10).fill(0x55), ...Array(6).fill(0xff)]))).toBe(true);
    expect(isEmptyProbe(0x00441000, new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, ...Array(6).fill(0xff)]))).toBe(true);
    expect(isEmptyProbe(0x00441100, new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, ...Array(6).fill(0xff)]))).toBe(false);
    expect(reads).toBeLessThan((SCAN_END - SCAN_START) / 0x100 + 2 * 512); // samples + 2 blocks
  });
});
