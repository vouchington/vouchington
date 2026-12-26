import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processPostUpdated } from './posts.mts'
import { processUrlCreated } from './urls.mts'

// The write of the row enqueued the job, so a lagging replica would drop it as missing.
describe('entity listeners read their own row from the primary', () => {
  it.each([
    ['getPostByAny', processPostUpdated],
    ['getUrlById', processUrlCreated],
  ])('%s', async (marker, processJob) => {
    const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
      processJob({ id: randomUUID() }),
    )
    expect(pools).toEqual(['write'])
  })
})
