// Generates the Android launcher icons and splash screens from public/logo.svg.
//   node scripts/android-icons.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const RES = 'android/app/src/main/res'
const svg = readFileSync('public/logo.svg', 'utf8')
const glyph = Buffer.from(svg.replace(/<rect width="512" height="512" fill="#000"\/>/, '')) // transparent background
const full = Buffer.from(svg)

const LEGACY = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }
for (const [dpi, size] of Object.entries(LEGACY)) {
  const dir = join(RES, `mipmap-${dpi}`)
  await sharp(full, { density: 400 }).resize(size, size).png().toFile(join(dir, 'ic_launcher.png'))
  const circle = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`)
  await sharp(full, { density: 400 }).resize(size, size).composite([{ input: circle, blend: 'dest-in' }]).png().toFile(join(dir, 'ic_launcher_round.png'))
  // Adaptive foreground: 108 dp canvas, artwork inside the 66 dp safe zone.
  const canvas = Math.round(size * 108 / 48)
  const art = Math.round(canvas * 0.78)
  const fg = await sharp(glyph, { density: 400 }).resize(art, art).png().toBuffer()
  await sharp({ create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: fg, gravity: 'centre' }]).png().toFile(join(dir, 'ic_launcher_foreground.png'))
}

// Splash screens: black, logo in the middle, same sizes as the files Capacitor generated.
for (const dir of readdirSync(RES).filter((d) => d.startsWith('drawable'))) {
  const file = join(RES, dir, 'splash.png')
  try { statSync(file) } catch { continue }
  const { width, height } = await sharp(file).metadata()
  const art = Math.round(Math.min(width, height) * 0.35)
  const logo = await sharp(glyph, { density: 400 }).resize(art, art).png().toBuffer()
  await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } })
    .composite([{ input: logo, gravity: 'centre' }]).png().toFile(file + '.tmp')
  const { renameSync } = await import('node:fs')
  renameSync(file + '.tmp', file)
}
console.log('Icons and splash screens written.')
