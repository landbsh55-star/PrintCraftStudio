import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(buildDir, { recursive: true });

// Pure-Node PNG encoder
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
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
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const s = size;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const radius = s * 0.22;
  const pad = s * 0.05;

  // Isometric cube geometry centered in icon
  const r = s * 0.30;
  const dx = r * 0.866;
  const dy = r * 0.50;
  const topY = cy - r * 0.96;
  const midY = cy - r * 0.06;
  const botY = cy + r * 0.88;

  const topFace = [
    [cx, topY],
    [cx + dx, topY + dy],
    [cx, midY + dy * 0.08],
    [cx - dx, topY + dy],
  ];
  const leftFace = [
    [cx - dx, topY + dy],
    [cx, midY + dy * 0.08],
    [cx, botY],
    [cx - dx, botY - dy],
  ];
  const rightFace = [
    [cx + dx, topY + dy],
    [cx + dx, botY - dy],
    [cx, botY],
    [cx, midY + dy * 0.08],
  ];

  // Build plate subtle diamond beneath cube
  const pr = s * 0.40;
  const pdx = pr * 0.88;
  const pdy = pr * 0.38;
  const plateY = cy + r * 0.42;
  const plate = [
    [cx, plateY - pdy * 0.45],
    [cx + pdx, plateY + pdy * 0.35],
    [cx, plateY + pdy * 1.15],
    [cx - pdx, plateY + pdy * 0.35],
  ];

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      // Rounded square SDF
      const qx = Math.abs(x + 0.5 - cx) - (s * 0.5 - pad - radius);
      const qy = Math.abs(y + 0.5 - cy) - (s * 0.5 - pad - radius);
      const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;

      const idx = (y * s + x) * 4;
      if (dist > 1.0) {
        rgba[idx + 3] = 0;
        continue;
      }
      const alpha = Math.max(0, Math.min(1, 0.5 - dist));

      // Background dark navy-slate gradient
      const t = y / s;
      let R = 14 + t * 10;
      let G = 23 + t * 14;
      let B = 42 + t * 20;

      // Subtle glow in center
      const dCenter = Math.hypot(x - cx, y - cy) / (s * 0.55);
      if (dCenter < 1) {
        const g = (1 - dCenter) * (1 - dCenter);
        R += g * 12;
        G += g * 34;
        B += g * 65;
      }

      // Build plate shadow/base
      if (pointInPoly(x + 0.5, y + 0.5, plate)) {
        R = 30;
        G = 46;
        B = 72;
      }

      // Isometric 3D printed cube with subtle layer lines
      const layerWave = Math.sin((y / s) * 75) * 6;
      if (pointInPoly(x + 0.5, y + 0.5, leftFace)) {
        R = 14 + layerWave * 0.3;
        G = 132 + layerWave * 0.7;
        B = 212 + layerWave;
      } else if (pointInPoly(x + 0.5, y + 0.5, rightFace)) {
        R = 8 + layerWave * 0.3;
        G = 95 + layerWave * 0.6;
        B = 175 + layerWave;
      } else if (pointInPoly(x + 0.5, y + 0.5, topFace)) {
        const gt = (y - topY) / (dy * 2 + 1);
        R = 56 + (1 - gt) * 60;
        G = 198 + (1 - gt) * 38;
        B = 250;
      }

      // Crisp inner border highlight
      if (dist > -2.5 && dist <= 0.5) {
        R = Math.min(255, R + 35);
        G = Math.min(255, G + 55);
        B = Math.min(255, B + 80);
      }

      rgba[idx] = Math.max(0, Math.min(255, Math.round(R)));
      rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(G)));
      rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(B)));
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return encodePNG(size, size, rgba);
}

// Wrap multiple PNG sizes into a valid Windows ICO container
function buildICO(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(pngEntries.length, 4);

  let offset = 6 + pngEntries.length * 16;
  const dirEntries = [];
  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

const publicDir = path.join(__dirname, '..', 'public');
fs.mkdirSync(publicDir, { recursive: true });

const png512 = renderIcon(512);
const png256 = renderIcon(256);
const png192 = renderIcon(192);
const png64 = renderIcon(64);
const png48 = renderIcon(48);
const png32 = renderIcon(32);
const png16 = renderIcon(16);

fs.writeFileSync(path.join(buildDir, 'icon.png'), png512);
fs.writeFileSync(path.join(publicDir, 'icon-192.png'), png192);
fs.writeFileSync(path.join(publicDir, 'icon-512.png'), png512);
fs.writeFileSync(
  path.join(buildDir, 'icon.ico'),
  buildICO([
    { size: 256, png: png256 },
    { size: 64, png: png64 },
    { size: 48, png: png48 },
    { size: 32, png: png32 },
    { size: 16, png: png16 },
  ])
);
console.log('Generated build/icon.png, build/icon.ico, public/icon-192.png, and public/icon-512.png.');
