// Encryption at rest for the local database (Android app).
//
// A Dexie DBCore middleware that sits directly above IndexedDB, below every other layer: the app,
// liveQuery and Dexie's caches only ever see plain rows; IndexedDB only ever sees this:
//   { <primary key>, <indexed fields>, _c: Uint8Array(nonce ‖ ciphertext ‖ tag) }
// The whole row is sealed with XChaCha20-Poly1305 (random 24-byte nonce per write), and the
// ciphertext is bound to its table and stored key, so rows can't be swapped or moved unnoticed.
// Indexed fields stay readable because IndexedDB has to sort on them (random ids, the dirty flag,
// dates); on read they're ignored and the authenticated copy inside _c is returned.
// Tables in `hashKeys` (keyword_rules: the key is a word you typed, e.g. a shop name) store an
// HMAC of the key instead of the key itself.
//
// Everything here is synchronous on purpose: awaiting WebCrypto inside an IndexedDB transaction
// lets the transaction auto-commit halfway through.
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { randomBytes } from '@noble/ciphers/utils.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'

const enc = new TextEncoder()
const dec = new TextDecoder()
const NONCE = 24
const FIELD = '_c'
const RANGE_EQUAL = 1
const RANGE_ANY = 3

export class VaultError extends Error {}

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

export function createVault(masterKey) {
  if (!(masterKey instanceof Uint8Array) || masterKey.length !== 32) throw new VaultError('The vault key must be 32 bytes.')
  const rowKey = hkdf(sha256, masterKey, undefined, enc.encode('flouss/rows/v1'), 32)
  const indexKey = hkdf(sha256, masterKey, undefined, enc.encode('flouss/keys/v1'), 32)
  const aad = (table, key) => enc.encode(`${table}\u0000${typeof key}\u0000${String(key)}`)
  return {
    seal(table, key, value) {
      const nonce = randomBytes(NONCE)
      const box = xchacha20poly1305(rowKey, nonce, aad(table, key)).encrypt(enc.encode(JSON.stringify(value)))
      const out = new Uint8Array(NONCE + box.length)
      out.set(nonce)
      out.set(box, NONCE)
      return out
    },
    open(table, key, sealed) {
      try {
        if (!(sealed instanceof Uint8Array) || sealed.length <= NONCE) throw new Error('bad size')
        return JSON.parse(dec.decode(xchacha20poly1305(rowKey, sealed.subarray(0, NONCE), aad(table, key)).decrypt(sealed.subarray(NONCE))))
      } catch {
        throw new VaultError(`A row in ${table} failed its integrity check (wrong key or tampered data).`)
      }
    },
    hashKey: (table, key) => `h:${hex(hmac(sha256, indexKey, enc.encode(`${table}\u0000${String(key)}`)))}`,
  }
}

// masterKey: 32 random bytes kept outside the database (on Android: wrapped by the Keystore).
export function encryptionMiddleware(masterKey, { hashKeys = [] } = {}) {
  const vault = createVault(masterKey)
  return {
    stack: 'dbcore',
    name: 'FloussEncryption',
    level: -5, // below Dexie's own middlewares (the lowest built-in one is -1): closest to IndexedDB
    create(down) {
      return {
        ...down,
        table(name) {
          const table = down.table(name)
          const { primaryKey, indexes } = table.schema
          const pkPath = primaryKey.keyPath
          if (typeof pkPath !== 'string' || primaryKey.autoIncrement) throw new VaultError(`${name}: only tables with a plain primary key can be encrypted.`)
          const plainFields = [...new Set([pkPath, ...indexes.map((i) => i.keyPath)])]
          if (plainFields.some((f) => typeof f !== 'string' || f.includes('.'))) throw new VaultError(`${name}: compound or nested indexes can't be encrypted.`)
          const hashed = hashKeys.includes(name)
          const storedKey = (key) => (hashed ? vault.hashKey(name, key) : key)

          function seal(row) {
            if (!row || typeof row !== 'object') throw new VaultError(`${name}: only objects can be stored.`)
            if (row[pkPath] === undefined) throw new VaultError(`${name}: row has no ${pkPath}.`)
            const key = storedKey(row[pkPath])
            const stored = {}
            for (const f of plainFields) if (row[f] !== undefined) stored[f] = row[f]
            stored[pkPath] = key
            stored[FIELD] = vault.seal(name, key, row)
            return stored
          }
          function open(stored) {
            if (stored == null) return stored
            if (!(FIELD in stored)) throw new VaultError(`${name}: found an unencrypted row.`)
            const row = vault.open(name, stored[pkPath], stored[FIELD])
            // The sealed copy names its own key: it must be the one it's stored under.
            if (storedKey(row?.[pkPath]) !== stored[pkPath]) throw new VaultError(`A row in ${name} failed its integrity check (moved).`)
            return row
          }
          function mapQuery(q) {
            if (!hashed || !q.index.isPrimaryKey || q.range.type === RANGE_ANY) return q
            if (q.range.type === RANGE_EQUAL) { const k = storedKey(q.range.lower); return { ...q, range: { ...q.range, lower: k, upper: k } } }
            throw new VaultError(`${name}: range queries on an encrypted key aren't supported.`)
          }
          // Same object as Dexie's cursor, but value (and, for hashed tables, the keys) decrypted.
          function wrapCursor(cursor) {
            if (!cursor) return cursor
            let lastRaw
            let lastOpen
            const value = () => {
              const raw = cursor.value
              if (raw !== lastRaw) { lastRaw = raw; lastOpen = open(raw) }
              return lastOpen
            }
            const props = {
              continue: { value: (...a) => cursor.continue(...a) },
              continuePrimaryKey: { value: (k, pk) => cursor.continuePrimaryKey(k, storedKey(pk)) },
              advance: { value: (n) => cursor.advance(n) },
              start: { value: (onNext) => cursor.start(onNext) },
              stop: { value: (v) => cursor.stop(v) },
              fail: { value: (e) => cursor.fail(e) },
              key: { get: () => cursor.key },
              primaryKey: { get: () => cursor.primaryKey },
              value: { get: value },
              done: { get: () => cursor.done },
            }
            if (hashed) {
              props.primaryKey = { get: () => value()?.[pkPath] }
              props.key = { get: () => (cursor.key === cursor.primaryKey ? value()?.[pkPath] : cursor.key) }
            }
            return Object.create(cursor, props)
          }

          return {
            ...table,
            mutate(req) {
              if (req.type === 'add' || req.type === 'put') {
                const values = req.values.map(seal)
                const next = { ...req, values }
                if (req.keys) next.keys = req.keys.map(storedKey)
                if (!hashed) return table.mutate(next)
                // Report the original keys back, not their hashes.
                return table.mutate(next).then((res) => ({ ...res, results: res.results?.map((k, i) => (k === undefined ? k : req.values[i][pkPath])) }))
              }
              if (req.type === 'delete') return table.mutate({ ...req, keys: req.keys.map(storedKey) })
              if (req.type === 'deleteRange') return table.mutate({ ...req, range: mapQuery({ index: { isPrimaryKey: true }, range: req.range }).range })
              return table.mutate(req)
            },
            get: (req) => table.get({ ...req, key: storedKey(req.key) }).then(open),
            getMany: (req) => table.getMany({ ...req, keys: req.keys.map(storedKey) }).then((rows) => rows.map(open)),
            query(req) {
              return table.query({ ...req, query: mapQuery(req.query) }).then((res) => {
                if (req.values) return { ...res, result: res.result.map(open) }
                if (hashed && req.query.index.isPrimaryKey) throw new VaultError(`${name}: listing encrypted keys isn't supported.`)
                return res
              })
            },
            openCursor: (req) => table.openCursor({ ...req, query: mapQuery(req.query) }).then(wrapCursor),
            count: (req) => table.count({ ...req, query: mapQuery(req.query) }),
          }
        },
      }
    },
  }
}
