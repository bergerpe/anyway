// Startbild des AT-D890UV (docs/memory-map.md, „Startbild“).
// 160 × 128 Pixel, RGB565 Big Endian, spaltenweise (x außen, y innen), ohne Kopf.
// Gefunden über das Bild im Gerät: alle 20 480 Pixel stimmen mit abgeschnittenen RGB565-Werten überein.

import type { MemoryImage } from './backup';

export const BOOT_IMAGE = {
  addr: 0x03f80000, // Kopie bei 0x03FC0000 (wie die anderen Tabellen)
  width: 160,
  height: 128,
  size: 160 * 128 * 2, // 0xA000
} as const;

const { width: W, height: H, size } = BOOT_IMAGE;

/** Gerätebild → RGBA (zeilenweise, wie ImageData). */
export function decodeBootImage(raw: Uint8Array): Uint8ClampedArray {
  if (raw.length < size) throw new Error(`Startbild braucht ${size} Bytes, hat ${raw.length}`);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      const i = (x * H + y) * 2;
      const v = (raw[i] << 8) | raw[i + 1];
      const o = (y * W + x) * 4;
      // obere Bits in die unteren wiederholen, damit Weiß wirklich 255 ist
      const r = v >> 11, g = (v >> 5) & 63, b = v & 31;
      out[o] = (r << 3) | (r >> 2);
      out[o + 1] = (g << 2) | (g >> 4);
      out[o + 2] = (b << 3) | (b >> 2);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** RGBA mit 160 × 128 Pixeln (z. B. aus einem Canvas) → Gerätebild. Transparenz wird auf Schwarz gelegt. */
export function encodeBootImage(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  if (rgba.length !== W * H * 4) throw new Error(`Startbild muss ${W} × ${H} Pixel haben`);
  const out = new Uint8Array(size);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const a = rgba[o + 3] / 255;
      const r = Math.round(rgba[o] * a), g = Math.round(rgba[o + 1] * a), b = Math.round(rgba[o + 2] * a);
      const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3); // abschneiden wie die Original-Software
      const i = (x * H + y) * 2;
      out[i] = v >> 8;
      out[i + 1] = v & 0xff;
    }
  }
  return out;
}

/** Startbild aus einer Sicherung, oder null, wenn der Bereich fehlt oder leer ist. */
export function readBootImage(mem: MemoryImage): Uint8ClampedArray | null {
  const raw = mem.read(BOOT_IMAGE.addr, size);
  if (!raw || raw.every((x) => x === 0xff)) return null;
  return decodeBootImage(raw);
}

/**
 * Beliebiges Bild (PNG, JPEG, BMP …) im Browser auf 160 × 128 bringen.
 * `fit = 'cover'` füllt das Feld und schneidet ab, `'contain'` zeigt alles mit Rand.
 */
export async function imageToBootRgba(file: Blob, fit: 'cover' | 'contain' = 'cover', background = '#000'): Promise<Uint8ClampedArray> {
  const bmp = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);
  const scale = (fit === 'cover' ? Math.max : Math.min)(W / bmp.width, H / bmp.height);
  const w = bmp.width * scale, h = bmp.height * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
  bmp.close();
  return ctx.getImageData(0, 0, W, H).data;
}
