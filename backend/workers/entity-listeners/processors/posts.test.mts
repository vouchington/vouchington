import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processPostDeleted, processPostUpdated } from './posts.mts'

describe('processPostUpdated', () => {
  it('reads the replica and fails when an update without new content finds no post', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getPostByAny */', () =>
      expect(processPostUpdated({ id: randomUUID() })).rejects.toBeInstanceOf(
        ReplicaRowMissingError,
      ),
    )
    expect(pools).toEqual(['read'])
  })

  it('reads edited content from the primary, so moderation never sees the old text', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getPostModerationInputs */', () =>
      processPostUpdated({ id: randomUUID(), contentChanged: true }),
    )
    expect(pools).toEqual(['write'])
  })
})

describe('processPostDeleted', () => {
  it('reads the replica and fails when the deletion has not arrived', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getDeletedPostByAny */', () =>
      expect(processPostDeleted({ id: randomUUID() })).rejects.toBeInstanceOf(
        ReplicaRowMissingError,
      ),
    )
    expect(pools).toEqual(['read'])
  })
})
