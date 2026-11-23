import { describe, expect, it } from 'vitest';
import { countriesByDistance, countryCounts, nearestCountries, ownCountry, parseRadioIdCsv, regionOf, selectContacts } from './radioid';
import { encodeContacts, contactsSize } from '../d890/contacts';
import { decodeContacts, ADDR } from '../d890/codeplug';
import { MemoryImage, parseBackup } from '../d890/backup';
import round2 from '../d890/fixtures/round2-backup.json?raw';

const CSV = `RADIO_ID,CALLSIGN,FIRST_NAME,LAST_NAME,CITY,STATE,COUNTRY
2321234,oe2abc,Max,Muster,Salzburg,Salzburg,Austria
2629999,DL1XYZ,"Anna, Maria",,Berlin,Berlin,Germany
3100001,W1AW,Hiram,,Newington,Connecticut,United States
1023007,VA3BOC,Hans Juergen,,Cornwall,Ontario,Canada
2321234,OE2ABC,Doppelt,,,,Austria
5050001,VK2AAA,Bruce,,Sydney,NSW,Australia
`;

describe('radioid.net user.csv', () => {
  const users = parseRadioIdCsv(CSV);

  it('liest Felder, Anführungszeichen und entfernt doppelte IDs', () => {
    expect(users).toHaveLength(5);
    expect(users[0]).toEqual({ id: 2321234, callsign: 'OE2ABC', name: 'Max Muster', city: 'Salzburg', state: 'Salzburg', country: 'Austria' });
    expect(users[1].name).toBe('Anna, Maria');
  });

  it('lehnt fremde Dateien ab', () => {
    expect(() => parseRadioIdCsv('a,b\n1,2')).toThrow(/radioid/);
  });

  it('ordnet Regionen nach der ersten ID-Ziffer zu', () => {
    expect(regionOf(2321234)).toBe('eu');
    expect(regionOf(1023007)).toBe('na');
    expect(regionOf(3100001)).toBe('na');
    expect(regionOf(5050001)).toBe('oc');
  });

  it('wählt nach Region, Land und Präfix', () => {
    expect(selectContacts(users, { regions: ['eu'] }).map((u) => u.callsign)).toEqual(['OE2ABC', 'DL1XYZ']);
    expect(selectContacts(users, { regions: ['na'] }).map((u) => u.id)).toEqual([1023007, 3100001]);
    expect(selectContacts(users, { countries: ['australia'], prefixes: ['oe'] }).map((u) => u.callsign)).toEqual(['OE2ABC', 'VK2AAA']);
    expect(countryCounts(users)[0]).toEqual({ country: 'Austria', region: 'eu', count: 1 });
  });
});

describe('Kontakte schreiben (Format)', () => {
  // Die beiden Kontakte aus Änderungsrunde 2, so wie die Original-Software sie gespeichert hat.
  const mem = new MemoryImage(parseBackup(round2).regions);
  const input = [
    { id: 2320002, callsign: 'OE2TSU', name: 'Test Zwei' },
    { id: 2320001, callsign: 'OE2TST', name: 'Test Eins', city: 'Salzburg' },
  ];
  const enc = encodeContacts(input);

  it('erzeugt byte-genau dieselben Bereiche wie die Original-Software', () => {
    expect([...enc.header]).toEqual([...mem.read(ADDR.contactHeader, 8)!]);
    expect([...enc.index]).toEqual([...mem.read(ADDR.contactIndex, 16)!]);
    expect([...enc.data]).toEqual([...mem.read(ADDR.contactData, enc.data.length)!]);
    // Danach stehen im Gerät bis 0x110 Nullbytes, dann 0xFF – Herkunft offen (aenderungsliste.md).
    expect(contactsSize(input)).toBe(enc.data.length + enc.index.length);
  });

  it('lässt sich wieder lesen', () => {
    const back = decodeContacts(new MemoryImage([
      { addr: ADDR.contactHeader, data: enc.header },
      { addr: ADDR.contactIndex, data: enc.index },
      { addr: ADDR.contactData, data: enc.data },
    ]));
    expect(back.map((c) => [c.id, c.callsign, c.name, c.city])).toEqual([
      [2320001, 'OE2TST', 'Test Eins', 'Salzburg'],
      [2320002, 'OE2TSU', 'Test Zwei', ''],
    ]);
  });

  it('weist doppelte IDs zurück', () => {
    expect(() => encodeContacts([{ id: 1, callsign: 'A' }, { id: 1, callsign: 'B' }])).toThrow(/doppelt/);
  });
});

describe('Länder nach Entfernung', () => {
  const users = parseRadioIdCsv(`RADIO_ID,CALLSIGN,FIRST_NAME,LAST_NAME,CITY,STATE,COUNTRY
2321111,OE2PDR,Peter,,Salzburg,,Austria
2322222,OE9XYZ,A,,Bregenz,,Austria
2621111,DL1AAA,B,,Berlin,,Germany
2281111,HB9AAA,C,,Zürich,,Switzerland
2341111,G4AAA,D,,London,,United Kingdom
3101111,W1AW,E,,Newington,,United States
2999999,XX1XX,F,,,,Atlantis
`);
  const salzburg = { lat: 47.8, lon: 13.04 };

  it('erkennt das eigene Land am Rufzeichen', () => {
    expect(ownCountry(users, 'oe2pdr/p')).toBe('Austria');
    expect(ownCountry(users, 'N0CALL')).toBeNull();
  });

  it('reiht eigenes Land zuerst, dann nach Nähe, unbekannte zuletzt', () => {
    const list = countriesByDistance(users, salzburg, 'Austria');
    expect(list.map((c) => c.country)).toEqual(['Austria', 'Germany', 'Switzerland', 'United Kingdom', 'United States', 'Atlantis']);
    expect(list[0]).toMatchObject({ own: true, count: 2 });
    expect(list[1].km).toBeLessThan(150); // München, nicht die Mitte Deutschlands
    expect(list.at(-1)!.km).toBeNull();
  });

  it('nimmt die nächsten Länder bis zur Grenze', () => {
    const list = countriesByDistance(users, salzburg, 'Austria');
    expect(nearestCountries(list, { contacts: 4 })).toEqual(['Austria', 'Germany', 'Switzerland']);
    expect(nearestCountries(list, { contacts: 100 })).toEqual(['Austria', 'Germany', 'Switzerland', 'United Kingdom']); // USA > 3000 km
    expect(nearestCountries(list, { contacts: 100, maxKm: 20000 })).toContain('United States');
    expect(nearestCountries(list, { bytes: list[0].bytes })).toEqual(['Austria']);
    // zu großes Land wird übersprungen, kleinere dahinter kommen dazu
    const big = list.map((c) => (c.country === 'Germany' ? { ...c, count: 50 } : c));
    expect(nearestCountries(big, { contacts: 10 })).toEqual(['Austria', 'Switzerland', 'United Kingdom']);
  });
});
