// Password-protected backup files. The database key never leaves the phone, so a backup carries its
// own protection: PBKDF2-SHA256 (600 000 rounds) turns your password into an AES-256-GCM key.
// Without the password the file is useless; any change to it makes the import fail.
import { collect, restore } from '../lib/backup.js'
import { saveFile, toB64 } from './native.js'

const ITERATIONS = 600_000
const MIN_PASSWORD = 10
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

export const passwordProblem = (pw, again) => {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  if (again !== undefined && pw !== again) return 'The two passwords don’t match.'
  return null
}

async function deriveKey(password, salt, iterations, usage) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, [usage])
}

const header = (iterations, salt) => `flouss-backup/v1|pbkdf2-sha256|${iterations}|${toB64(salt)}`

export async function encryptBackup(data, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, ITERATIONS, 'encrypt')
  const plain = new TextEncoder().encode(JSON.stringify(data))
  // The header is authenticated too, so the KDF settings can't be swapped.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(header(ITERATIONS, salt)) }, key, plain))
  return JSON.stringify({ app: 'flouss', format: 'encrypted', v: 1, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: toB64(salt), cipher: 'AES-256-GCM', iv: toB64(iv), data: toB64(sealed) })
}

export async function decryptBackup(file, password) {
  if (file.v !== 1 || file.kdf !== 'PBKDF2-SHA256' || file.cipher !== 'AES-256-GCM') throw new Error('This backup was made by a newer version of Flouss.')
  const iterations = Number(file.iterations)
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 10_000_000) throw new Error('This backup file is damaged.')
  const salt = fromB64(file.salt)
  const key = await deriveKey(password, salt, iterations, 'decrypt')
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv), additionalData: new TextEncoder().encode(header(iterations, salt)) }, key, fromB64(file.data))
    return JSON.parse(new TextDecoder().decode(plain))
  } catch {
    throw new Error('Wrong password, or the file was changed.')
  }
}

export async function exportEncrypted(password) {
  const text = await encryptBackup(await collect(), password)
  const day = new Date().toISOString().slice(0, 10)
  return saveFile(`flouss-backup-${day}.flouss`, 'application/octet-stream', new TextEncoder().encode(text))
}

// Reads a picked file. Returns { needsPassword: true } for an encrypted backup, or imports a plain one
// (exported by the web app) right away and returns { count, plain: true }.
export async function readBackup(file) {
  if (file.size > 200 * 1024 * 1024) throw new Error('This file is too large to be a Flouss backup.')
  let parsed
  try { parsed = JSON.parse(await file.text()) } catch { throw new Error('This is not a Flouss backup file.') }
  if (parsed?.app !== 'flouss') throw new Error('This is not a Flouss backup file.')
  if (parsed.format === 'encrypted') return { needsPassword: true, parsed }
  return { count: await restore(parsed), plain: true }
}

export async function importEncrypted(parsed, password) {
  return restore(await decryptBackup(parsed, password))
}
