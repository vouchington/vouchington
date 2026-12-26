import { describe, expect, it } from 'vitest'
import { createAutotaggerFeedItemFixture } from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { applyCollaborativeTopicRelations } from './collaborative-topic-relations.mts'

describe('applyCollaborativeTopicRelations', () => {
  it.each([
    ['getItemFeedIds', ['write']],
    ['selectPaidFollowerTopics', ['read']],
  ])('%s: only the new item, not its followers, needs the primary', async (marker, expected) => {
    const { itemId } = await createAutotaggerFeedItemFixture()
    const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
      applyCollaborativeTopicRelations(itemId, { plusLimit: 1, proLimit: 1 }),
    )
    expect(pools).toEqual(expected)
  })
})
