// The iPhone Home Screen app's database key. There's no Keystore for web apps, so the 32-byte key is
// wrapped (AES-256-GCM) by a WebCrypto key created as non-extractable: script can ask the browser to
// use it, but never to reveal it (WebKit additionally encrypts stored CryptoKeys with a keychain key).
// Both live in their own small IndexedDB database, apart from the encrypted data.
const DB = 'flouss-keyring'
const STORE = 'keys'
const ID = 'db-key-v1'
const AAD = new TextEncoder().encode('flouss/db-key/v1')

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => { db.close(); resolve(req?.result) }
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })
}

export async function databaseKey() {
  const saved = await idb('readonly', (s) => s.get(ID))
  if (saved) {
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: saved.iv, additionalData: AAD }, saved.wrap, saved.sealed)
    return new Uint8Array(raw)
  }
  const wrap = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const key = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, wrap, key)
  try {
    await idb('readwrite', (s) => s.add({ wrap, iv, sealed }, ID)) // add, not put: never replace an existing key
  } catch (err) {
    if (err?.name !== 'ConstraintError') throw err
    key.fill(0)
    return databaseKey() // another window created it first: use that one
  }
  return key
}

// Forgets the key (only once it no longer opens the data, right before that data is erased).
export async function reset() {
  await idb('readwrite', (s) => s.delete(ID))
}
