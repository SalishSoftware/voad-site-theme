// Makes the PNG and ICO icons from the SVGs. Run by hand after changing them:
//   node tools/make-icons.mjs
// Small sizes (the ICO) come from public/favicon.svg, which must stay readable at 16 px.
// Large sizes come from public/icon-large.svg if it exists (a detailed version), else favicon.svg.
// Writes public/apple-touch-icon.png (180 px), public/icon-192.png and public/icon-512.png (listed in
// public/site.webmanifest) and public/favicon.ico (16, 32 and 48 px). Needs sharp (devDependency).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const simple = readFileSync('public/favicon.svg');
const detailed = existsSync('public/icon-large.svg') ? readFileSync('public/icon-large.svg') : simple;
const png = (size, svg = size >= 180 ? detailed : simple) =>
  sharp(svg, { density: 72 * Math.ceil(size / 32) }).resize(size, size).png().toBuffer();

writeFileSync('public/apple-touch-icon.png', await png(180));
writeFileSync('public/icon-192.png', await png(192));
writeFileSync('public/icon-512.png', await png(512));

// An ICO file may hold PNG images directly: a 6-byte header, a 16-byte entry per image, then the PNGs.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((size) => png(size)));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  header.writeUInt8(size, at); // width
  header.writeUInt8(size, at + 1); // height
  header.writeUInt16LE(1, at + 4); // colour planes
  header.writeUInt16LE(32, at + 6); // bits per pixel
  header.writeUInt32LE(images[i].length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += images[i].length;
});
writeFileSync('public/favicon.ico', Buffer.concat([header, ...images]));
console.log('Icons written to public/.');
