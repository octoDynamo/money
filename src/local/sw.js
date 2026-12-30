// iPhone Home Screen app: keeps every file of the app on the phone so it opens offline.
// It serves only the app's own code; your data never passes through it (it stays in the encrypted
// database), and the smart-categories model is stored separately (src/local/modelStore.js).
// A new version is downloaded in the background and takes over the next time Flouss is fully closed
// and reopened, so the app never changes under you mid-use.
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { clientsClaim } from 'workbox-core'

clientsClaim() // the very first install controls the open page right away (nothing to replace yet)
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
registerRoute(new NavigationRoute(createHandlerBoundToURL(`${import.meta.env.BASE_URL}index.html`)))
