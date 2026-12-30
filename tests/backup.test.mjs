// Password-protected backups: round trip, wrong password, tampering, and what an import may write.
import 'fake-indexeddb/auto'
import { encryptBackup, decryptBackup, passwordProblem } from '../src/local/secureBackup.js'
import { openDb, getDb } from '../src/lib/db.js'
import { restore } from '../src/lib/backup.js'

let pass = 0, fail = 0
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra) } }
const rejects = async (fn, re) => { try { await fn(); return false } catch (e) { return re ? re.test(e.message) : true } }

const data = { app: 'flouss', version: 1, transactions: [{ id: 't1', amount: 3500, note: 'taxi marjane' }], accounts: [] }
const text = await encryptBackup(data, 'correct horse battery')
const file = JSON.parse(text)
check('file format', file.format === 'encrypted' && file.iterations === 600000 && file.cipher === 'AES-256-GCM')
check('no plaintext in the file', !text.includes('marjane') && !text.includes('3500'))
check('round trip', (await decryptBackup(file, 'correct horse battery')).transactions[0].note === 'taxi marjane')
check('wrong password', await rejects(() => decryptBackup(file, 'correct horse batterY'), /Wrong password/))
const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)); bytes[5] ^= 1
check('tampered data', await rejects(() => decryptBackup({ ...file, data: btoa(String.fromCharCode(...bytes)) }, 'correct horse battery'), /Wrong password|changed/))
check('downgraded KDF rejected', await rejects(() => decryptBackup({ ...file, iterations: 1000 }, 'correct horse battery'), /damaged/))
check('KDF settings are authenticated', await rejects(() => decryptBackup({ ...file, iterations: 600001 }, 'correct horse battery'), /Wrong password|changed/))
check('salt per file', JSON.parse(await encryptBackup(data, 'correct horse battery')).salt !== file.salt)
check('password rules', passwordProblem('short') && passwordProblem('long enough!', 'different') && passwordProblem('long enough!', 'long enough!') === null)

// Import keeps only known columns with plain values.
openDb('local', { name: 'flouss-backup-test' })
const n = await restore({ app: 'flouss', transactions: [
  { id: 'a', type: 'expense', amount: 100, note: 'ok', evil: 'x', dirty: 0, rev: 99, nested: { x: 1 } },
  { id: { $gt: '' }, amount: 1 },
  'garbage',
], accounts: [{ id: 'acc', name: 'Cash', type: 'cash', opening_balance: { valueOf: 1 } }] })
const t = await getDb().transactions.get('a')
check('import count skips invalid rows', n === 2, n)
check('unknown columns dropped', !('evil' in t) && !('nested' in t))
check('bookkeeping is fresh, not imported', t.rev === 1 && t.dirty === 1)
check('non-plain values dropped', !('opening_balance' in (await getDb().accounts.get('acc'))))
check('rejects non-backups', await rejects(() => restore({ app: 'other' }), /not a Flouss backup/))

console.log(`backup: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
