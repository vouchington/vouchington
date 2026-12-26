import { mintUuidv7 } from '@modules/utils/ids'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { getBatchResultSource } from './result-source.mts'

describe('getBatchResultSource', () => {
  it('reads the batch from the primary, so lag cannot hide state a poll just wrote', async () => {
    // An unknown batch is rejected after the read under test.
    const { pools } = await observeTestPostgresQueryPools('/* getBatchResultSource */', () =>
      expect(getBatchResultSource(mintUuidv7())).rejects.toThrow(
        'Vertex batch has no output GCS URI',
      ),
    )
    expect(pools).toEqual(['write'])
  })
})
