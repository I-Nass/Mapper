/**
 * Generate assets/icon.png (256x256) and assets/icon.ico (256x256 PNG-in-ICO)
 * matching assets/logo.svg with zero external image dependencies.
 */

import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const SIZE = 256;
const rgba = new Uint8Array(SIZE * SIZE * 4);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const idx = (y * SIZE + x) * 4;
  rgba[idx] = r;
  rgba[idx + 1] = g;
  rgba[idx + 2] = b;
  rgba[idx + 3] = a;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// Scale 128x128 SVG coordinates by 2x to 256x256
const S = 2;
const BLUE = [71, 125, 175];
const WHITE = [255, 255, 255];
const BG = [246, 248, 251];

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    // Rounded-square background
    const pad = 12;
    const rad = 44;
    const cx = Math.max(pad + rad, Math.min(SIZE - pad - rad, x));
    const cy = Math.max(pad + rad, Math.min(SIZE - pad - rad, y));
    if (x >= pad && x < SIZE - pad && y >= pad && y < SIZE - pad && Math.hypot(x - cx, y - cy) <= rad) {
      setPixel(x, y, BG[0], BG[1], BG[2], 255);
    } else {
      setPixel(x, y, 0, 0, 0, 0);
    }

    // Lines
    const lines = [
      [64 * S, 64 * S, 34 * S, 34 * S],
      [64 * S, 64 * S, 104 * S, 44 * S],
      [64 * S, 64 * S, 74 * S, 102 * S],
    ];
    for (const [x1, y1, x2, y2] of lines) {
      if (distToSegment(x, y, x1, y1, x2, y2) <= 3 * S) {
        setPixel(x, y, BLUE[0], BLUE[1], BLUE[2], 255);
      }
    }

    // Center circle
    if (Math.hypot(x - 64 * S, y - 64 * S) <= 17 * S) {
      setPixel(x, y, BLUE[0], BLUE[1], BLUE[2], 255);
    }

    // Outer nodes (white fill, blue stroke)
    const nodes = [
      [34 * S, 34 * S],
      [104 * S, 44 * S],
      [74 * S, 102 * S],
    ];
    for (const [nx, ny] of nodes) {
      const d = Math.hypot(x - nx, y - ny);
      if (d <= 6 * S) {
        setPixel(x, y, WHITE[0], WHITE[1], WHITE[2], 255);
      } else if (d <= 12 * S) {
        setPixel(x, y, BLUE[0], BLUE[1], BLUE[2], 255);
      }
    }
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, "ascii");
  const crcBuf = Buffer.concat([name, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, name, data, crc]);
}

const rawRows = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (1 + SIZE * 4);
  rawRows[rowStart] = 0;
  Buffer.from(rgba.buffer, y * SIZE * 4, SIZE * 4).copy(rawRows, rowStart + 1);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const idat = deflateSync(rawRows);
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", idat),
  chunk("IEND", Buffer.alloc(0)),
]);

writeFileSync("assets/icon.png", png);

// Wrap 256x256 PNG inside a standard Windows ICO container
const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type 1 = ICO
icoHeader.writeUInt16LE(1, 4); // 1 image

const icoEntry = Buffer.alloc(16);
icoEntry[0] = 0; // 0 means 256
icoEntry[1] = 0; // 0 means 256
icoEntry[2] = 0; // palette
icoEntry[3] = 0; // reserved
icoEntry.writeUInt16LE(1, 4); // color planes
icoEntry.writeUInt16LE(32, 6); // bpp
icoEntry.writeUInt32LE(png.length, 8);
icoEntry.writeUInt32LE(22, 12); // offset = 6 + 16

writeFileSync("assets/icon.ico", Buffer.concat([icoHeader, icoEntry, png]));
console.log("Generated assets/icon.png and assets/icon.ico");
