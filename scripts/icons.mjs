// Generates every web/iPhone icon from public/logo.svg (black background, gold coins).
//   node scripts/icons.mjs        (Android launcher icons: node scripts/android-icons.mjs)
import { readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

const svg = readFileSync('public/logo.svg')
const png = (size) => sharp(svg, { density: 400 }).resize(size, size).png().toBuffer()
// Maskable / padded variants: the artwork shrunk onto a black square so round masks don't clip it.
const padded = async (size, scale) => sharp({ create: { width: size, height: size, channels: 4, background: '#000' } })
  .composite([{ input: await png(Math.round(size * scale)), gravity: 'centre' }]).png().toBuffer()

const out = {
  'public/pwa-64x64.png': await png(64),
  'public/pwa-192x192.png': await png(192),
  'public/pwa-512x512.png': await png(512),
  'public/maskable-icon-512x512.png': await padded(512, 0.8),
  'public/apple-touch-icon-180x180.png': await png(180), // iOS rounds the corners itself; no transparency
}
for (const [file, buf] of Object.entries(out)) writeFileSync(file, buf)

// favicon.ico holding 16/32/48 px PNGs (the ICO format allows PNG payloads).
const sizes = [16, 32, 48]
const images = await Promise.all(sizes.map(png))
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4)
let offset = header.length
sizes.forEach((s, i) => {
  const e = 6 + 16 * i
  header.writeUInt8(s, e); header.writeUInt8(s, e + 1); header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6)
  header.writeUInt32LE(images[i].length, e + 8); header.writeUInt32LE(offset, e + 12)
  offset += images[i].length
})
writeFileSync('public/favicon.ico', Buffer.concat([header, ...images]))
console.log('Icons written to public/.')
