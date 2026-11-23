/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { BOOT_IMAGE, bootImageRegions, decodeBootImage, encodeBootImage, rgbaToBmp } from './bootimage';
import { checkRegions } from './write';

const W = 160, H = 128;

/** Testbild: Verläufe in allen Kanälen, damit Zeilen und Spalten nicht verwechselbar sind. */
function gradient(): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      px.set([x * 1.6, y * 2, (x + y) & 255, 255], o);
    }
  return px;
}

describe('Startbild', () => {
  it('hat 0xA000 Bytes', () => {
    expect(BOOT_IMAGE.size).toBe(0xa000);
    expect(encodeBootImage(gradient()).length).toBe(0xa000);
  });

  it('speichert spaltenweise RGB565 Big Endian', () => {
    const px = new Uint8ClampedArray(W * H * 4);
    px.set([51, 75, 39, 255], 0); // (0,0): Hintergrund des Testbilds im Gerät → 0x3244
    px.set([255, 255, 255, 255], (1 * W + 0) * 4); // (0,1) liegt direkt dahinter
    px.set([255, 0, 0, 255], (0 * W + 1) * 4); // (1,0) erst nach einer ganzen Spalte
    const raw = encodeBootImage(px);
    expect([...raw.subarray(0, 4)]).toEqual([0x32, 0x44, 0xff, 0xff]);
    expect([...raw.subarray(H * 2, H * 2 + 2)]).toEqual([0xf8, 0x00]);
  });

  it('übersteht Hin- und Rückweg (bis auf die RGB565-Auflösung)', () => {
    const px = gradient();
    const back = decodeBootImage(encodeBootImage(px));
    for (let i = 0; i < px.length; i += 4) {
      expect(Math.abs(back[i] - px[i])).toBeLessThan(8);
      expect(Math.abs(back[i + 1] - px[i + 1])).toBeLessThan(4);
      expect(Math.abs(back[i + 2] - px[i + 2])).toBeLessThan(8);
    }
    expect(encodeBootImage(back)).toEqual(encodeBootImage(px));
  });

  it('schreibt das ganze Bild ab Tabellenanfang', () => {
    const regions = bootImageRegions(encodeBootImage(gradient()));
    expect(regions.map((r) => [r.addr, r.data.length])).toEqual([[0x03f80000, 0xa000]]);
    expect(() => checkRegions(regions)).not.toThrow();
    expect(() => bootImageRegions(new Uint8Array(16))).toThrow();
  });

  it('speichert BMP wie die Original-Software es erwartet (24 Bit, von unten, BGR)', () => {
    const px = gradient();
    const bmp = rgbaToBmp(px);
    expect(bmp.length).toBe(61494); // wie OE2PDR_Screen.bmp
    expect([bmp[0], bmp[1], bmp[28]]).toEqual([0x42, 0x4d, 24]);
    // Pixel (3, 0) liegt in der letzten Zeile der Datei
    const s = 54 + (H - 1) * W * 3 + 3 * 3;
    expect([bmp[s + 2], bmp[s + 1], bmp[s]]).toEqual([px[12], px[13], px[14]]);
  });

  // Gegenprobe mit dem echten Bild aus dem Gerät, nur lokal vorhanden (nicht im Repo, benutzerbezogen).
  const bmpPath = '../d890/OE2PDR_Screen.bmp', backupPath = '../d890/runde-6/nachher.json';
  it.skipIf(!existsSync(bmpPath) || !existsSync(backupPath))('stimmt mit dem Bild im Gerät überein', () => {
    const bmp = readFileSync(bmpPath);
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const s = 54 + ((H - 1 - y) * W + x) * 3; // BMP: unten anfangen, BGR
        px.set([bmp[s + 2], bmp[s + 1], bmp[s], 255], (y * W + x) * 4);
      }
    const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
    const region = backup.regions.find((r: { addr: string }) => parseInt(r.addr, 16) === BOOT_IMAGE.addr);
    const raw = Buffer.from(region.data, 'base64').subarray(0, BOOT_IMAGE.size);
    expect(Buffer.from(encodeBootImage(px)).equals(raw)).toBe(true);
    expect(Buffer.from(rgbaToBmp(px)).subarray(54).equals(bmp.subarray(54))).toBe(true);
  });
});
