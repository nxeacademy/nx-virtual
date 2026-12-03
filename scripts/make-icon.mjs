// Pure-Node PNG icon: dark indigo tile, violet->teal gradient bar, "NX" in a 5x7 pixel font.
import * as zlib from 'node:zlib';
import * as fs from 'node:fs';

const S = 256;
const px = new Uint8Array(S * S * 4);
const FONT = {
  N: ['10001','11001','10101','10011','10001','10001','10001'],
  X: ['10001','01010','00100','00100','00100','01010','10001'],
};
function set(x, y, r, g, b) { const i = (y * S + x) * 4; px[i] = r; px[i+1] = g; px[i+2] = b; px[i+3] = 255; }
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const t = x / S;
  set(x, y, Math.round(24 + 30 * t), Math.round(20 + 6 * t), Math.round(58 + 60 * t));
}
function drawLetter(ch, ox, oy, scale, rgb) {
  const glyph = FONT[ch];
  for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++)
    if (glyph[r][c] === '1')
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++)
        set(ox + c * scale + dx, oy + r * scale + dy, ...rgb);
}
drawLetter('N', 38, 78, 14, [240, 240, 255]);
drawLetter('X', 128, 78, 14, [0, 230, 190]);
for (let x = 38; x < 218; x++) for (let y = 196; y < 206; y++) set(x, y, 124, 92, 255);

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crcTable = chunk.t ??= (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  let crc = 0xffffffff; for (const b of body) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  const crcBuf = Buffer.alloc(4); crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crcBuf]);
}
const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) { raw[y * (S * 4 + 1)] = 0; Buffer.from(px.buffer, y * S * 4, S * 4).copy(raw, y * (S * 4 + 1) + 1); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]);
fs.writeFileSync(new URL('../build/icon.png', import.meta.url), png);
console.log('icon written', png.length, 'bytes');
