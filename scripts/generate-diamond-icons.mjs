/**
 * Pure-Node Supersampled Rasterizer for Jewel City Live's Official Diamond Logo.
 * Generates:
 *  - src-tauri/icons/icon.ico (multi-resolution: 16, 32, 48, 64, 128, 256 px)
 *  - src-tauri/icons/32x32.png
 *  - src-tauri/icons/128x128.png
 *  - src-tauri/icons/128x128@2x.png (256x256)
 *  - src-tauri/icons/icon.png (256x256)
 *
 * Official Brand Palette: Maroon #6E1220, Gold #C9A24D, Cream #F7F4EB.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(__dirname, "../src-tauri/icons");

function hexToRgba(hex, alpha = 255) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

const C_MAROON = hexToRgba("#6E1220");
const C_MAROON_LIGHT = hexToRgba("#8E1C2D");
const C_MAROON_MID = hexToRgba("#5A0E1A");
const C_MAROON_DARK = hexToRgba("#3D0811");
const C_GOLD = hexToRgba("#C9A24D");
const C_GOLD_HI = hexToRgba("#E6C97A");
const C_CREAM = hexToRgba("#F7F4EB");
const C_CREAM_SOFT = hexToRgba("#EBE2CA");

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function roundedRectSdf(x, y, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(x - cx) - (halfW - r);
  const qy = Math.abs(y - cy) - (halfH - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Diamond geometry in normalized 0..128 coordinate space
const POLY_CROWN_L = [[34, 26], [16, 49], [44, 49]];
const POLY_CROWN_UL = [[34, 26], [64, 26], [44, 49]];
const POLY_CROWN_C = [[64, 26], [84, 49], [44, 49]];
const POLY_CROWN_UR = [[64, 26], [94, 26], [84, 49]];
const POLY_CROWN_R = [[94, 26], [112, 49], [84, 49]];
const POLY_PAV_L = [[16, 49], [44, 49], [64, 106]];
const POLY_PAV_C_L = [[44, 49], [64, 49], [64, 106]];
const POLY_PAV_C_R = [[64, 49], [84, 49], [64, 106]];
const POLY_PAV_R = [[84, 49], [112, 49], [64, 106]];

function lerpColor(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
    255,
  ];
}

const OUTER_EDGES = [
  [34, 26, 94, 26],
  [94, 26, 112, 49],
  [112, 49, 64, 106],
  [64, 106, 16, 49],
  [16, 49, 34, 26],
];

const INNER_EDGES = [
  [16, 49, 112, 49],
  [34, 26, 44, 49],
  [44, 49, 64, 106],
  [94, 26, 84, 49],
  [84, 49, 64, 106],
  [44, 49, 64, 26],
  [64, 26, 84, 49],
];

function sampleColor(u, v, strokeBoost) {
  // Badge rounded square: [4..124] x [4..124], radius 26
  const sdf = roundedRectSdf(u, v, 64, 64, 60, 60, 26);
  if (sdf > 0) return [0, 0, 0, 0];

  // Outer gold border of badge with smooth diagonal gradient
  const rimWidth = 4.0 * strokeBoost;
  if (sdf > -rimWidth) {
    return lerpColor(C_GOLD_HI, C_GOLD, (u + v) / 256);
  }

  let col = C_MAROON;

  // Fill faceted brilliant-cut diamond (maroon #6E1220, gold #C9A24D, cream #F7F4EB)
  if (pointInPoly(u, v, POLY_CROWN_C)) col = C_CREAM;
  else if (pointInPoly(u, v, POLY_CROWN_UL)) col = C_CREAM_SOFT;
  else if (pointInPoly(u, v, POLY_CROWN_UR)) col = lerpColor(C_CREAM_SOFT, C_GOLD_HI, 0.35);
  else if (pointInPoly(u, v, POLY_CROWN_L)) col = C_MAROON_LIGHT;
  else if (pointInPoly(u, v, POLY_CROWN_R)) col = C_MAROON_MID;
  else if (pointInPoly(u, v, POLY_PAV_C_L)) col = C_MAROON_LIGHT;
  else if (pointInPoly(u, v, POLY_PAV_C_R)) col = C_MAROON;
  else if (pointInPoly(u, v, POLY_PAV_L)) col = C_MAROON_MID;
  else if (pointInPoly(u, v, POLY_PAV_R)) col = C_MAROON_DARK;

  // Gold facet lines (slightly thicker at 16px/32px for crisp icon legibility)
  const outerHalf = 2.1 * strokeBoost;
  for (const [ax, ay, bx, by] of OUTER_EDGES) {
    if (distToSegment(u, v, ax, ay, bx, by) <= outerHalf) {
      return lerpColor(C_GOLD_HI, C_GOLD, (v - 26) / 80);
    }
  }
  const innerHalf = 1.35 * strokeBoost;
  for (const [ax, ay, bx, by] of INNER_EDGES) {
    if (distToSegment(u, v, ax, ay, bx, by) <= innerHalf) {
      return C_GOLD;
    }
  }

  return col;
}

function renderRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = size <= 32 ? 4 : size <= 64 ? 3 : 2;
  const strokeBoost = size <= 16 ? 1.85 : size <= 32 ? 1.35 : 1.0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = ((x + (sx + 0.5) / ss) / size) * 128;
          const v = ((y + (sy + 0.5) / ss) / size) * 128;
          const [sr, sg, sb, sa] = sampleColor(u, v, strokeBoost);
          r += sr * sa;
          g += sg * sa;
          b += sb * sa;
          a += sa;
        }
      }
      const samples = ss * ss;
      const outA = Math.round(a / samples);
      const idx = (y * size + x) * 4;
      if (outA > 0) {
        buf[idx] = Math.round(r / a);
        buf[idx + 1] = Math.round(g / a);
        buf[idx + 2] = Math.round(b / a);
        buf[idx + 3] = outA;
      }
    }
  }
  return buf;
}

// CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // palette count
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

const ICO_SIZES = [16, 32, 48, 64, 128, 256];
const pngBySize = new Map();

for (const sz of ICO_SIZES) {
  const rgba = renderRgba(sz);
  const png = encodePng(sz, sz, rgba);
  pngBySize.set(sz, png);
  console.log(`Rendered ${sz}x${sz} PNG (${png.length} bytes)`);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
fs.writeFileSync(path.join(ICONS_DIR, "32x32.png"), pngBySize.get(32));
fs.writeFileSync(path.join(ICONS_DIR, "128x128.png"), pngBySize.get(128));
fs.writeFileSync(path.join(ICONS_DIR, "128x128@2x.png"), pngBySize.get(256));
fs.writeFileSync(path.join(ICONS_DIR, "icon.png"), pngBySize.get(256));

const icoBuf = encodeIco(ICO_SIZES.map((size) => ({ size, png: pngBySize.get(size) })));
fs.writeFileSync(path.join(ICONS_DIR, "icon.ico"), icoBuf);
console.log(`Wrote multi-resolution icon.ico (${icoBuf.length} bytes) with sizes: ${ICO_SIZES.join(", ")}`);
