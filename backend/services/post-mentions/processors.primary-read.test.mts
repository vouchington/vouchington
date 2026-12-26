import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processPostMentions } from './processors.mts'

describe('processPostMentions', () => {
  it('parses mentions from the primary, so lag cannot miss a new post or use its old text', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getPostByAny */', () =>
      processPostMentions({ postId: randomUUID() }),
    )
    expect(pools).toEqual(['write'])
  })

  it('finds existing mentions on the primary, so lag cannot keep a removed one', async () => {
    const user = await createTestUser()
    const postId = await insertTestPost({
      title: 'Mentions',
      slug: `mentions-primary-${randomUUID()}`,
      createdById: user.id,
      markdown: 'No mentions left',
    })
    const { pools } = await observeTestPostgresQueryPools(
      '/* getExistingMentionedRelations */',
      () => processPostMentions({ postId }),
    )
    expect(pools).toEqual(['write'])
  })
})
