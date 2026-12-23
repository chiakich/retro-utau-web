// Filled in by the build, see vite.config.ts.
const CACHE = 'retro-utau-__VERSION__'
const FILES = __FILES__
const url = (f) => new URL(f, self.registration.scope).href

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(url(f), { cache: 'reload' })))))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('retro-utau-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  // Safari drops the Range header of a request that merely passes by, and the whole zip would come.
  const range = request.headers.get('Range')
  if (range && !request.url.startsWith(self.registration.scope)) return e.respondWith(fetch(request.url, { headers: { Range: range }, cache: 'no-store', signal: request.signal }))
  if (!request.url.startsWith(self.registration.scope)) return
  // The page and its hashed files come from one version; samples go to IndexedDB, not here.
  const page = request.mode === 'navigate' && /\/(index\.html)?$/.test(new URL(request.url).pathname)
  const key = page ? url('./') : request.url
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((hit) => hit ?? fetch(request)))
})
