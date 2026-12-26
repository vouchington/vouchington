import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { upsertImageOpenAIModeration } from '../images.mts'

describe('upsertImageOpenAIModeration', () => {
  it('looks up the image to moderate on the primary, so lag cannot skip a new upload', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getImageByAny */', () =>
      upsertImageOpenAIModeration(randomUUID()),
    )
    expect(pools).toEqual(['write'])
  })
})
