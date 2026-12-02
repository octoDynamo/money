import { useSyncExternalStore } from 'react'
import * as sync from './lib/sync'

export default function SyncBadge({ onClick }) {
  const s = useSyncExternalStore(sync.subscribe, sync.getState)
  const [label, kind] =
    s.status === 'offline' ? [`Offline${s.pending ? ` · ${s.pending} waiting` : ''}`, 'offline']
    : s.status === 'syncing' ? ['Syncing…', 'busy']
    : s.status === 'error' ? ['Sync error', 'error']
    : s.failed ? [`${s.failed} not synced`, 'error']
    : s.pending ? [`${s.pending} waiting`, 'busy']
    : ['Synced', 'ok']
  return (
    <button className={`sync-badge ${kind}`} onClick={onClick} title={s.error ?? ''}>
      <i aria-hidden="true" />{label}
    </button>
  )
}
