import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { repairEntityBloomKeys, repairPostSlugBloomKey } from './repair-entity-keys.mts'

// A replica that has not received the write yet would leave its new key out of the filter.
describe('Bloom key repair reads the primary', () => {
  it.each(['users', 'topics', 'posts', 'communities', 'rss_feed_items'] as const)(
    'for %s',
    async entityType => {
      const { pools } = await observeTestPostgresQueryPools('/* repairEntityBloomKeys */', () =>
        repairEntityBloomKeys(entityType, randomUUID()),
      )
      expect(pools).toEqual(['write'])
    },
  )

  it('for a post slug', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* repairPostSlugBloomKey */', () =>
      repairPostSlugBloomKey(randomUUID(), `missing-${randomUUID()}`),
    )
    expect(pools).toEqual(['write'])
  })
})
