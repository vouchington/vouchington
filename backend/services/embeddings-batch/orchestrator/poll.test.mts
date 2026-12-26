import { mintUuidv7 } from '@modules/utils/ids'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processBatch } from './poll.mts'

describe('processBatch', () => {
  it('reads the batch from the primary, so lag cannot hide state a poll just wrote', async () => {
    // An unknown batch is rejected after the read under test.
    const { pools } = await observeTestPostgresQueryPools('/* processBatch */', () =>
      expect(processBatch(mintUuidv7())).rejects.toThrow('Batch not found'),
    )
    expect(pools).toEqual(['write'])
  })
})
