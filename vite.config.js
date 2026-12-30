import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Local-only apps (Android: vite build --mode android → dist-android, wrapped by Capacitor; iPhone:
// --mode iphone → dist-iphone, a Home Screen web app): the page may only load its own files. No remote
// scripts, styles, frames or connections; wasm for the on-device model.
const csp = (manifest) => [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'", // React sets a few CSS variables through style=""
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "media-src 'none'",
  `manifest-src ${manifest}`,
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')
const secureHead = (policy) => (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="no-referrer" />`)

const androidHtml = {
  name: 'flouss-android-html',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => secureHead(csp("'none'"))(html)
      .replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
      .replace(/\s*<meta name="apple-[^>]*>/g, ''),
  },
}

const iphoneHtml = {
  name: 'flouss-iphone-html',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => secureHead(csp("'self'"))(html)
      .replace('<meta name="apple-mobile-web-app-title"', '<meta name="apple-mobile-web-app-capable" content="yes" />\n    <meta name="mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-title"'),
  },
}

const MANIFEST = {
  name: 'Flouss',
  short_name: 'Flouss',
  description: 'Personal expense tracker',
  lang: 'fr',
  display: 'standalone',
  background_color: '#000000',
  theme_color: '#000000',
  icons: [
    { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
    { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}

// The iPhone Home Screen app. Hosted at FLOUSS_BASE (default "/"), e.g. "/flouss/" for a sub-folder.
// scripts/build-iphone.mjs stages public/ plus the split model in .iphone-public/ first.
function iphone() {
  const base = process.env.FLOUSS_BASE || '/'
  return {
    base,
    publicDir: '.iphone-public',
    plugins: [
      react(),
      iphoneHtml,
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src/local',
        filename: 'sw.js',
        injectRegister: false, // registered in src/main.jsx
        includeManifestIcons: false, // already matched by globPatterns
        // Everything the app needs offline, including the model runtime; the model itself is
        // downloaded by the app in verified pieces (src/local/modelStore.js), so it's left out here.
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm}', 'models/manifest.json'],
          globIgnores: ['**/node_modules/**', 'sw.js'],
          maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
        },
        manifest: { ...MANIFEST, id: base, start_url: base, scope: base },
      }),
    ],
    envPrefix: 'FLOUSS_IPHONE_', // never bake the web app's VITE_* keys (Supabase, VAPID) into it
    build: { outDir: 'dist-iphone', emptyOutDir: true, sourcemap: false, target: 'es2022' },
    worker: { format: 'es' },
  }
}

export default defineConfig(({ mode }) => mode === 'iphone' ? iphone() : mode === 'android'
  ? {
      plugins: [react(), androidHtml],
      envPrefix: 'FLOUSS_ANDROID_', // never bake the web app's VITE_* keys (Supabase, VAPID) into the APK
      build: { outDir: 'dist-android', emptyOutDir: true, sourcemap: false, target: 'es2022' },
      worker: { format: 'es' },
    }
  : {
      plugins: [
        react(),
        VitePWA({
          registerType: 'autoUpdate',
          // Our own service worker (src/sw.js) so it can also receive push notifications.
          strategies: 'injectManifest',
          srcDir: 'src',
          filename: 'sw.js',
          injectManifest: { globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'] },
          includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png'],
          manifest: { ...MANIFEST, start_url: '/' },
        }),
      ],
      build: { target: 'es2022' },
      worker: { format: 'es' },
    })
