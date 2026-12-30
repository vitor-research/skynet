const CACHE_NAME = 'skynet-nexus-v2'
const ASSETS = ['/', '/index.html', '/manifest.json', '/icon.svg']

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(ASSETS).catch((err) => {
        console.warn('[SW] cache.addAll parcial:', err)
      })
    )
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key)
            }
          })
        )
      )
      .then(() => self.clients.claim())
  )
})

function isApiOrWsRequest(url) {
  return (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws/') ||
    url.pathname === '/interactions' ||
    url.pathname === '/callback'
  )
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Nunca servir cache HTML para endpoints dinâmicos/API
  if (isApiOrWsRequest(url)) {
    event.respondWith(fetch(request))
    return
  }

  // Navegação (SPA): network-first com fallback para cache offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => {})
          return response
        })
        .catch(async () => (await caches.match('/index.html')) || (await caches.match('/')))
    )
    return
  }

  // Assets estáticos: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {})
          }
          return response
        })
        .catch(() => cachedResponse)

      return cachedResponse || networkFetch
    })
  )
})

self.addEventListener('push', (event) => {
  let data = { title: 'SKYNET-NEXUS', content: 'Nova notificação', url: '/' }
  if (event.data) {
    try {
      const parsed = event.data.json()
      data = { ...data, ...parsed }
    } catch {
      data.content = event.data.text() || data.content
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'SKYNET-NEXUS', {
      body: data.content || '',
      icon: '/icon.svg',
      badge: '/icon.svg',
      data: { url: data.url || '/' },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = event.notification?.data?.url || '/'

  event.waitUntil(
    (async () => {
      const allClients = await clients.matchAll({ includeUncontrolled: true, type: 'window' })
      for (const client of allClients) {
        if ('focus' in client) {
          await client.focus()
          if ('navigate' in client && client.url !== targetUrl) {
            await client.navigate(targetUrl).catch(() => {})
          }
          return
        }
      }
      await clients.openWindow(targetUrl)
    })()
  )
})