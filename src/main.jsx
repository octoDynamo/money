import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

// The Android and iPhone builds (vite --mode android|iphone) run the local-only app; the web build runs
// the synced one. MODE is replaced at build time, so the other app (and Supabase) isn't even bundled.
if (import.meta.env.MODE === 'iphone' && 'serviceWorker' in navigator && !import.meta.env.DEV) {
  // Keeps the whole app available offline once installed (src/local/sw.js).
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
    .catch((err) => console.error('[flouss] offline support unavailable:', err))
}
const { default: App } = import.meta.env.MODE === 'android' || import.meta.env.MODE === 'iphone'
  ? await import('./local/LocalApp.jsx')
  : await import('./App.jsx')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
