import { deflateSync } from "node:zlib";

/**
 * Renders the Piliin radar icon to PNG bytes at runtime.
 *
 * Why not static PNG files? The deployment pipeline for this project ships
 * source as text, and 26 KB of base64 icon data was the single biggest file.
 * The icon is three flat shapes, so rasterizing it here is small, exact, and
 * keeps one source of truth (mirrors app/icon.svg).
 */

const BG: [number, number, number] = [17, 17, 16]; // #111110
const DOT: [number, number, number] = [208, 16, 111]; // #d0106f
const RING: [number, number, number] = [247, 247, 245]; // #f7f7f5

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * width * 4, width * 4).copy(raw, y * (1 + width * 4) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: truecolor with alpha
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

type IconSpec = { size: number; rounded: boolean; innerScale: number };

function rasterize({ size, rounded, innerScale }: IconSpec): Uint8Array {
  const SS = 2; // supersample for antialiasing
  const px = size * SS;
  const big = new Uint8Array(px * px * 4);
  const inner = px * innerScale;
  const off = (px - inner) / 2;
  const cx = px / 2;
  const cy = px / 2;
  const radius = rounded ? px * (14 / 64) : 0;

  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      // Outside the (optionally rounded) tile: use the bg colour — iOS and
      // launchers mask the corners themselves, and maskable icons are square.
      let inside = true;
      if (rounded) {
        const dx = Math.max(radius - x, x - (px - radius), 0);
        const dy = Math.max(radius - y, y - (px - radius), 0);
        inside = dx * dx + dy * dy <= radius * radius || (x >= radius && x < px - radius) || (y >= radius && y < px - radius);
        if (!inside) {
          // corner outside both slabs: test against nearest corner centre
          const nx = x < radius ? radius : px - radius;
          const ny = y < radius ? radius : px - radius;
          inside = (x - nx) * (x - nx) + (y - ny) * (y - ny) <= radius * radius;
        }
      }

      let color: [number, number, number] = BG;
      if (inside) {
        const distC = Math.hypot(x - cx, y - cy);
        const ringR = inner * (15 / 64);
        const ringW = inner * (3 / 64);
        const dotR = inner * (7 / 64);
        const onTickX = Math.abs(x - cx) <= ringW / 2 && ((y >= off + inner * (3 / 64) && y <= off + inner * (13 / 64)) || (y >= off + inner * (51 / 64) && y <= off + inner * (61 / 64)));
        const onTickY = Math.abs(y - cy) <= ringW / 2 && ((x >= off + inner * (3 / 64) && x <= off + inner * (13 / 64)) || (x >= off + inner * (51 / 64) && x <= off + inner * (61 / 64)));
        if (distC <= dotR) color = DOT;
        else if (Math.abs(distC - ringR) <= ringW / 2) color = RING;
        else if (onTickX || onTickY) color = RING;
      }

      const i = (y * px + x) * 4;
      big[i] = color[0];
      big[i + 1] = color[1];
      big[i + 2] = color[2];
      big[i + 3] = inside ? 255 : 0; // rounded corners are transparent
    }
  }

  // Box-downscale SS x SS -> 1
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * px + (x * SS + sx)) * 4;
          r += big[i]; g += big[i + 1]; b += big[i + 2]; a += big[i + 3];
        }
      }
      const o = (y * size + x) * 4;
      out[o] = r / (SS * SS);
      out[o + 1] = g / (SS * SS);
      out[o + 2] = b / (SS * SS);
      out[o + 3] = a / (SS * SS);
    }
  }
  return out;
}

const SPECS: Record<string, IconSpec> = {
  "icon-192.png": { size: 192, rounded: true, innerScale: 1 },
  "icon-512.png": { size: 512, rounded: true, innerScale: 1 },
  "icon-maskable-512.png": { size: 512, rounded: false, innerScale: 0.8 },
  "apple-touch-icon.png": { size: 180, rounded: false, innerScale: 1 },
};

const cache = new Map<string, Buffer>();

export function iconPng(name: string): Buffer | null {
  const spec = SPECS[name];
  if (!spec) return null;
  const hit = cache.get(name);
  if (hit) return hit;
  const png = encodePng(spec.size, spec.size, rasterize(spec));
  cache.set(name, png);
  return png;
}
