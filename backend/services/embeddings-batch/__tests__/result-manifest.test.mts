import { mintUuidv7 } from '@modules/utils/ids'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { getBatchManifestSource } from '../result-manifest.mts'

describe('getBatchManifestSource', () => {
  it('reads the batch from the primary, so lag cannot hide state a poll just wrote', async () => {
    // An unknown batch is rejected after the read under test.
    const { pools } = await observeTestPostgresQueryPools('/* getBatchManifestSource */', () =>
      expect(getBatchManifestSource(mintUuidv7())).rejects.toThrow(
        'Vertex batch has no valid submitted manifest',
      ),
    )
    expect(pools).toEqual(['write'])
  })
})
