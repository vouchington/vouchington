const OFFLINE_URL = '/offline'
importScripts('/service-worker-push.js')

function createOfflineRequest() {
  return new Request(new URL(OFFLINE_URL, self.location.origin).href, { credentials: 'omit' })
}

self.addEventListener('install', event => {
  self.skipWaiting()
  if (!self.caches) return
  event.waitUntil(
    caches
      .open('voucha-offline-v1')
      .then(cache => cache.add(createOfflineRequest()))
      .catch(console.error),
  )
})

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(offlineResponse))
})

function offlineResponse() {
  if (!self.caches)
    return new Response('Offline', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  return caches.match(OFFLINE_URL).then(
    response =>
      response ??
      new Response('Offline', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      }),
  )
}

self.getPushUrl = function (data) {
  if (data.target_intent === 'notifications_inbox') return '/my/notifications'
  if (data.target_entity?.__entity_type === 'household') return '/my/household'
  if (
    data.target_entity?.__entity_type === 'community' &&
    typeof data.target_entity.slug === 'string'
  ) {
    const community = `/communities/${encodeURIComponent(data.target_entity.slug)}`
    return data.target_intent === 'community_applications'
      ? `${community}/settings/applications`
      : community
  }
  return typeof data.url === 'string' ? data.url : '/'
}

function getSafeServiceWorkerUrl(rawUrl) {
  try {
    const url = new URL(rawUrl, self.location.origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.origin !== self.location.origin) return null
    return url.href
  } catch {
    return null
  }
}

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const safeUrl = getSafeServiceWorkerUrl(event.notification.data?.url || '/')
  if (!safeUrl) return
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients)
        if ('focus' in client) return client.navigate(safeUrl).then(() => client.focus())
      return self.clients.openWindow(safeUrl)
    }),
  )
})

self.broadcastUnreadCount = async function ({
  user_id: userId,
  unread_count_observed_at_us: observedAtUs,
  unread_count: count,
  unread_count_capped: capped,
}) {
  if (
    !Number.isSafeInteger(observedAtUs) ||
    observedAtUs <= 0 ||
    typeof capped !== 'boolean' ||
    typeof userId !== 'string' ||
    !userId ||
    !Number.isSafeInteger(count) ||
    count < 0
  )
    return
  await self.notifyTabs({ type: 'voucha:unread', userId, count, capped, observedAtUs })
}

self.notifyTabs = async function (message) {
  try {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const tab of tabs) tab.postMessage(message, [])
  } catch (err) {
    // The binding is durable even when tab delivery fails.
    console.error(err)
  }
}
