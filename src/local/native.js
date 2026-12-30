// Bridge to the platform: the Android app's native code (android/app/src/main/java/app/flouss/local/
// FloussPlugin.java), or, in the iPhone Home Screen app, the browser's own WebCrypto and share sheet.
import { Capacitor, registerPlugin } from '@capacitor/core'
import { IPHONE } from '../lib/platform.js'
import * as keyring from './keyring.js'

const Native = registerPlugin('Flouss')

export const isNative = () => Capacitor.isNativePlatform()

const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
export const toB64 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// The 32-byte database key, generated once on the device and kept wrapped by a key that can't be
// exported: the Android Keystore's, or on iPhone a non-extractable WebCrypto key (src/local/keyring.js).
// The Android build in a desktop browser (vite dev only) gets a throwaway key per tab session.
export async function databaseKey() {
  if (isNative()) return fromB64((await Native.getDatabaseKey()).key)
  if (IPHONE) return keyring.databaseKey()
  if (!import.meta.env.DEV) throw new Error('This build only runs as the Flouss Android app.')
  console.warn('[flouss] Browser dev mode: using a throwaway database key (data is unreadable after this tab closes).')
  let k = sessionStorage.getItem('flouss-dev-key')
  if (!k) { k = toB64(crypto.getRandomValues(new Uint8Array(32))); sessionStorage.setItem('flouss-dev-key', k) }
  return fromB64(k)
}

// Forgets the database key (only after it stopped opening the data, before erasing it).
export async function resetDatabaseKey() {
  if (isNative()) await Native.resetDatabaseKey()
  else if (IPHONE) await keyring.reset()
  else sessionStorage.removeItem('flouss-dev-key')
}

// Asks where to save (Android's file picker; on iPhone the share sheet, with "Save to Files"), then
// writes the bytes there. Resolves false if cancelled.
export async function saveFile(name, mime, bytes) {
  if (IPHONE) {
    const file = new File([bytes], name, { type: mime })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
        return true
      } catch (err) {
        if (err?.name === 'AbortError') return false
        throw err
      }
    }
  }
  if (!isNative()) {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
    Object.assign(document.createElement('a'), { href: url, download: name }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  }
  return (await Native.saveFile({ name, mime, data: toB64(bytes) })).saved
}

// Text handed to the app by the Quick Add shortcut or by sharing text to Flouss.
// The callback gets '' for the shortcut (open Quick Add empty) or the shared text.
export async function onQuickText(callback) {
  if (!isNative()) return () => {}
  const handle = await Native.addListener('quickText', ({ text }) => callback(text ?? ''))
  const pending = await Native.takeQuickText()
  if (pending.present) callback(pending.text ?? '')
  return () => handle.remove()
}
