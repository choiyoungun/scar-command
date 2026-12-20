import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
const iconsDir = path.resolve("src-tauri/icons");
fs.mkdirSync(iconsDir, { recursive: true });
const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">',
  '  <defs>',
  '    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#141824"/><stop offset="100%" stop-color="#07080C"/></linearGradient>',
  '    <linearGradient id="crimson" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FF1744"/><stop offset="100%" stop-color="#B00020"/></linearGradient>',
  '    <linearGradient id="cyan" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#00E5FF"/><stop offset="100%" stop-color="#0088CC"/></linearGradient>',
  '  </defs>',
  '  <polygon points="128,12 232,56 218,176 128,244 38,176 24,56" fill="url(#bg)" stroke="url(#crimson)" stroke-width="10"/>',
  '  <polygon points="128,34 210,68 198,166 128,220 58,166 46,68" fill="none" stroke="#00E5FF" stroke-opacity="0.35" stroke-width="3"/>',
  '  <polygon points="128,58 178,108 156,196 128,212 100,196 78,108" fill="url(#crimson)"/>',
  '  <polygon points="128,82 156,112 142,174 128,184 114,174 100,112" fill="#08090D"/>',
  '  <polygon points="128,102 142,118 128,162 114,118" fill="url(#cyan)"/>',
  '</svg>'
].join("\n");
fs.writeFileSync(path.join(iconsDir, "icon.svg"), svg, "utf8");
function ptInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi)) inside = !inside;
  }
  return inside;
}
const outerShield = [[128,10],[234,54],[220,178],[128,246],[36,178],[22,54]];
const innerShield = [[128,24],[220,62],[207,170],[128,231],[49,170],[36,62]];
const cyanFrameOuter = [[128,34],[210,68],[198,166],[128,220],[58,166],[46,68]];
const cyanFrameInner = [[128,40],[204,72],[192,162],[128,213],[64,162],[52,72]];
const keystoneOuter = [[128,58],[180,108],[156,196],[128,212],[100,196],[76,108]];
const keystoneCut = [[128,82],[156,112],[142,174],[128,184],[114,174],[100,112]];
const cyanCore = [[128,100],[144,118],[128,166],[112,118]];
function sample(u, v) {
  if (!ptInPoly(u, v, outerShield)) return [0, 0, 0, 0];
  if (!ptInPoly(u, v, innerShield)) { const t = (u + v) / 512; return [255, Math.round(23 + 15 * (1 - t)), Math.round(68 + 10 * (1 - t)), 255]; }
  if (ptInPoly(u, v, cyanCore)) { const t = (v - 100) / 66; return [0, Math.round(229 - 50 * t), 255, 255]; }
  if (ptInPoly(u, v, keystoneCut)) return [10, 12, 18, 255];
  if (ptInPoly(u, v, keystoneOuter)) { const t = (v - 58) / 154; return [Math.round(255 - 60 * t), Math.round(23 - 10 * t), Math.round(68 - 25 * t), 255]; }
  if (ptInPoly(u, v, cyanFrameOuter) && !ptInPoly(u, v, cyanFrameInner)) return [0, 165, 210, 255];
  const t = (u + v) / 512; return [Math.round(22 - 12 * t), Math.round(26 - 14 * t), Math.round(38 - 20 * t), 255];
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) { c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 4, "ascii"); data.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b;
}
function renderPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4)); const ss = 3;
  for (let y = 0; y < size; y++) {
    const rowOff = y * (1 + size * 4); raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = sample(((x + (sx + 0.5) / ss) / size) * 256, ((y + (sy + 0.5) / ss) / size) * 256);
        r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
      }
      const off = rowOff + 1 + x * 4;
      if (a > 0) { raw[off] = Math.round(r / a); raw[off + 1] = Math.round(g / a); raw[off + 2] = Math.round(b / a); raw[off + 3] = Math.round(a / (ss * ss)); }
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function buildIco(entries) {
  const header = Buffer.alloc(6); header.writeUInt16LE(1, 2); header.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16; const dir = [];
  for (const e of entries) {
    const d = Buffer.alloc(16); d[0] = e.size >= 256 ? 0 : e.size; d[1] = e.size >= 256 ? 0 : e.size;
    d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6); d.writeUInt32LE(e.png.length, 8); d.writeUInt32LE(offset, 12);
    offset += e.png.length; dir.push(d);
  }
  return Buffer.concat([header, ...dir, ...entries.map((e) => e.png)]);
}
const p32 = renderPng(32), p64 = renderPng(64), p128 = renderPng(128), p256 = renderPng(256);
fs.writeFileSync(path.join(iconsDir, "32x32.png"), p32);
fs.writeFileSync(path.join(iconsDir, "128x128.png"), p128);
fs.writeFileSync(path.join(iconsDir, "128x128@2x.png"), p256);
fs.writeFileSync(path.join(iconsDir, "icon.png"), p256);
fs.writeFileSync(path.join(iconsDir, "icon.ico"), buildIco([{size:32,png:p32},{size:64,png:p64},{size:128,png:p128},{size:256,png:p256}]));
console.log("Icons generated:", fs.readdirSync(iconsDir).join(", "));