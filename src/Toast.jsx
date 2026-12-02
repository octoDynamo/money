import { useSyncExternalStore } from 'react'
import { getToast, hideToast, subscribe } from './lib/toast'

export default function Toast() {
  const toast = useSyncExternalStore(subscribe, getToast)
  if (!toast) return null
  return (
    <div className="toast" role="status" key={toast.id}>
      <span>{toast.message}</span>
      {toast.action && (
        <button onClick={() => { hideToast(); toast.action.run() }}>{toast.action.label}</button>
      )}
    </div>
  )
}
