import { describe, expect, it } from 'vitest'
import { createAutotaggerFeedItemFixture } from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { applyCollaborativeTopicRelations } from './collaborative-topic-relations.mts'

describe('applyCollaborativeTopicRelations', () => {
  it('finds the new item’s feeds on the primary, so lag cannot leave it untagged', async () => {
    const { itemId } = await createAutotaggerFeedItemFixture()
    const { pools } = await observeTestPostgresQueryPools('/* selectPaidFollowerTopics */', () =>
      applyCollaborativeTopicRelations(itemId, { plusLimit: 1, proLimit: 1 }),
    )
    expect(pools).toEqual(['write'])
  })
})
