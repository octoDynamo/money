import { useSyncExternalStore } from 'react'
import * as sync from './lib/sync'

export default function SyncBadge({ onClick }) {
  const s = useSyncExternalStore(sync.subscribe, sync.getState)
  const [label, kind] =
    s.status === 'offline' ? [`Offline${s.pending ? ` · ${s.pending} waiting` : ''}`, 'offline']
    : s.status === 'syncing' ? ['Syncing…', 'busy']
    : s.status === 'schema' ? ['Update database', 'error']
    : s.status === 'error' ? ['Sync error', 'error']
    : s.failed ? [`${s.failed} not synced`, 'error']
    : s.pending ? [`${s.pending} waiting`, 'busy']
    : ['Synced', 'ok']
  const click = () => (s.status === 'schema' || s.status === 'error' ? alert(s.error) : onClick())
  return (
    <button className={`sync-badge ${kind}`} onClick={click} title={s.error ?? ''}>
      <i aria-hidden="true" />{label}
    </button>
  )
}
