import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as postgres from '@data-stores/psql'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import { upsertUserMuteRelations } from '@services/entity-relations/upsert-user-mutes'
import { createTestUser } from '@voucha/test-helpers'
import { bookmarkBloomBatchesFromDb } from './bloom-filter-backfill.mts'

describe('bookmarkBloomBatchesFromDb', () => {
  // A lagging replica cannot be simulated, so this checks which pool the cursor opens on.
  it('reads from the primary', async () => {
    const user = await createTestUser()
    const muted = await createTestUser()
    await upsertUserMuteRelations(user.id, [muted.id])
    const relation = entityRelationMetadatum.find(
      item =>
        item.subject_type === 'user' && item.object_type === 'user' && item.predicate === 'mute',
    )!
    const cursor = vi.spyOn(postgres.psql, 'createAsyncGeneratorFromCursor')
    onTestFinished(() => cursor.mockRestore())

    const keys: string[] = []
    for await (const batch of bookmarkBloomBatchesFromDb(user.id, relation, 10)) keys.push(...batch)

    expect(keys).toEqual([`mute:${muted.id}`])
    expect(cursor.mock.calls[0]![2]).toMatchObject({ readOnly: false })
  })
})
