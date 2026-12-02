// One toast at a time, optionally with an action (Undo). Read with useSyncExternalStore.
let state = null
let timer = null
const listeners = new Set()
const emit = () => listeners.forEach((l) => l())

export const subscribe = (l) => (listeners.add(l), () => listeners.delete(l))
export const getToast = () => state

export function showToast(message, action = null, ms = 6000) {
  clearTimeout(timer)
  state = { id: Date.now(), message, action }
  emit()
  timer = setTimeout(hideToast, ms)
}

export function hideToast() {
  clearTimeout(timer)
  state = null
  emit()
}
