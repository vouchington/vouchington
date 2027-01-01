import { describe, expect, it } from 'vitest'
import { fillPools } from '@voucha/test-helpers/cache-fill-pools'
import { getNewsListingSidecars, getStoriesCached } from './news-caches.mts'

// A legal removal retires these entries, so a lagging replica must never refill the new ones.
describe('anonymous news caches that serve content fill from the primary', () => {
  // These loaders run their query for an id that names nothing, so no fixture is needed.
  it.each<[string, string, (id: string) => Promise<unknown>]>([
    ['news_stories', 'getStoriesByIdBatch', id => getStoriesCached({ storyIds: [id] })],
    [
      'news_embeds',
      'getRssFeedItemEmbedsByItems',
      async id =>
        getNewsListingSidecars(null, Promise.resolve([{ id, url: { id } }]), true)
          .rss_feed_item_embeds,
    ],
  ])('%s: a miss', async (_entry, marker, fill) => {
    expect(await fillPools(marker, () => fill(crypto.randomUUID()))).toEqual(['write'])
  })
})
