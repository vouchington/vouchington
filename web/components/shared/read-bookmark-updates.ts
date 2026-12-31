import {
  bookmarkEntity,
  markRssItemsRead,
  PartialReadBatchError,
  unbookmarkEntity,
} from '@/lib/api/client/bookmarks'

export type ReadEntity = 'post' | 'rss_feed_item'
export type ReadChange = { viewerId: string; type: ReadEntity; id: string; read: boolean }
const READ_BOOKMARK_EVENT = 'read-bookmark-change'

class ReadBookmarkChange extends Event {
  readonly detail: ReadChange

  constructor(detail: ReadChange) {
    super(READ_BOOKMARK_EVENT)
    this.detail = detail
  }
}

export function subscribeReadBookmarks(receive: (change: ReadChange) => void) {
  function listener(event: Event) {
    if (event instanceof ReadBookmarkChange) receive(event.detail)
  }
  window.addEventListener(READ_BOOKMARK_EVENT, listener)
  return () => window.removeEventListener(READ_BOOKMARK_EVENT, listener)
}

// A page can unmount while its keepalive request is still running. A manual clear in another
// view must follow that write, even when the original page has already removed its listeners.
const rssWrites = new Map<string, Promise<void>>()

function trackRssWrite(keys: string[], request: Promise<void>) {
  const settled = request.then(release, release)
  function release() {
    for (const key of keys) {
      if (rssWrites.get(key) === settled) rssWrites.delete(key)
    }
  }
  for (const key of keys) rssWrites.set(key, settled)
  return request
}

export function saveInlineReadBatch(viewerId: string, candidates: string[]) {
  const ids = candidates.filter(id => !rssWrites.has(`${viewerId}:${id}`))
  if (ids.length === 0) return Promise.resolve()

  function publish(saved: string[]) {
    for (const id of saved) {
      window.dispatchEvent(
        new ReadBookmarkChange({ viewerId, type: 'rss_feed_item', id, read: true }),
      )
    }
  }
  const request = markRssItemsRead(ids, viewerId).then(publish, (err: unknown) => {
    if (err instanceof PartialReadBatchError) publish(err.savedIds)
    throw err
  })
  return trackRssWrite(
    ids.map(id => `${viewerId}:${id}`),
    request,
  )
}

export function saveReadBookmark(change: ReadChange) {
  const { viewerId, type, id, read } = change
  const key = `${viewerId}:${id}`
  const previous = type === 'rss_feed_item' ? rssWrites.get(key) : undefined
  async function update() {
    if (previous) await previous
    if (read && previous) await bookmarkEntity(type, id, 'read', viewerId)
    else if (read) await bookmarkEntity(type, id, 'read')
    else if (previous) await unbookmarkEntity(type, id, 'read', viewerId)
    else await unbookmarkEntity(type, id, 'read')
    window.dispatchEvent(new ReadBookmarkChange(change))
  }
  return type === 'rss_feed_item' ? trackRssWrite([key], update()) : update()
}
