import { describe, expect, it } from 'vitest'
import { fillPools } from '@voucha/test-helpers/cache-fill-pools'
import { ANONYMOUS_ENTITY_RELATION_VIEWER } from '@services/entity-relations/viewer'
import { getTopicRelationPreviews } from '@services/topics/relation-previews'
import { getTopUrlsByHostnameIdsCached } from './hostname-search-caches.mts'

// A legal removal retires these entries, so a lagging replica must never refill the new ones.
describe('anonymous search caches that serve content fill from the primary', () => {
  // These loaders run their query for an id that names nothing, so no fixture is needed.
  it.each<[string, string, (id: string) => Promise<unknown>]>([
    [
      'topic_relation_previews',
      'getTopicRelationPreviews',
      id => getTopicRelationPreviews(ANONYMOUS_ENTITY_RELATION_VIEWER, { id, topic_type: 'card' }),
    ],
    [
      'hostname_top_urls',
      'getTopUrlsByHostnameIds',
      id => getTopUrlsByHostnameIdsCached({ hostnameIds: [id] }),
    ],
  ])('%s: a miss', async (_entry, marker, fill) => {
    expect(await fillPools(marker, () => fill(crypto.randomUUID()))).toEqual(['write'])
  })
})
