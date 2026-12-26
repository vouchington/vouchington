import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processPostMentions } from './processors.mts'

describe('processPostMentions', () => {
  it('parses mentions from the primary, so lag cannot miss a new post or use its old text', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getPostByAny */', () =>
      processPostMentions({ postId: randomUUID() }),
    )
    expect(pools).toEqual(['write'])
  })
})
