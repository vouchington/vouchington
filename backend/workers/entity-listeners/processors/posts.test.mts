import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processPostUpdated } from './posts.mts'

describe('processPostUpdated', () => {
  it('reads the updated post from the primary, so lag cannot drop the job', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getPostByAny */', () =>
      processPostUpdated({ id: randomUUID() }),
    )
    expect(pools).toEqual(['write'])
  })
})
