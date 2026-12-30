// Build-time constants (vite --mode android | iphone). Both are the local-only app: no account, no
// server, no sync. Because they're constants, the bundler drops the code paths of the other builds.
// Spelled out (no ?.) so Vite replaces it with a literal; plain Node (the tests) has no import.meta.env.
const MODE = import.meta.env ? import.meta.env.MODE : undefined
export const ANDROID = MODE === 'android' // Capacitor APK: Keystore key, local notifications, sharing
export const IPHONE = MODE === 'iphone' // Home Screen web app: WebCrypto key, offline service worker
export const LOCAL = ANDROID || IPHONE
