// Whether the iPhone build is running in a Safari tab instead of as the installed Home Screen app.
// On iOS a Home Screen web app gets its own storage, separate from Safari's.
import { IPHONE } from '../lib/platform'

export const SKIP_INSTALL = 'flouss-in-safari'

const standalone = () => window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function needsInstall() {
  if (!IPHONE || standalone()) return false
  try { return sessionStorage.getItem(SKIP_INSTALL) !== '1' } catch { return true }
}
