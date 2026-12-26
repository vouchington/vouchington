import { mintUuidv7 } from '@modules/utils/ids'
import { getBatchInfo } from '@services/embeddings/batch/orchestrator/poll-queries'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { getBatchManifestSource } from '../result-manifest.mts'
import { processBatch } from './poll.mts'
import { getBatchResultSource } from './result-source.mts'

// A poll writes the batch state and reads it straight back, so a lagging replica would undo it.
describe('embedding batch work state reads the primary', () => {
  it.each([
    ['processBatch', processBatch],
    ['getBatchInfo', getBatchInfo],
    ['getBatchManifestSource', getBatchManifestSource],
    ['getBatchResultSource', getBatchResultSource],
  ])('%s', async (marker, readState) => {
    // Three of the four reject an unknown batch after the read under test.
    const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, async () => {
      await Promise.allSettled([readState(mintUuidv7())])
    })
    expect(pools).toEqual(['write'])
  })
})
