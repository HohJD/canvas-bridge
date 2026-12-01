// Renders public/icon.svg (the original Canvas Bridge logo) into the PNG and ICO files that
// browsers and Claude use for the connector icon.
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/icon.svg', import.meta.url));
const png = size => sharp(source, { density: 512 }).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();

await writeFile(new URL('../public/icon-512.png', import.meta.url), await png(512));
// iOS shows touch icons on an opaque tile, so fill the corners with the logo colour
await writeFile(new URL('../public/apple-touch-icon.png', import.meta.url),
  await sharp(source, { density: 512 }).resize(180, 180).flatten({ background: '#B42E1B' }).png().toBuffer());

// favicon.ico holding 16, 32 and 48 px PNG images
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(png));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const e = 6 + i * 16;
  header.writeUInt8(size, e); header.writeUInt8(size, e + 1);
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(images[i].length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
await writeFile(new URL('../public/favicon.ico', import.meta.url), Buffer.concat([header, ...images]));
console.log('Icons written to public/');
