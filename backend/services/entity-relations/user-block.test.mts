import { beginTransaction } from '@data-stores/psql'
import { getFollowExists } from '@voucha/test-helpers/entities/follows'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { writeEntityRelations } from './write-relations.mts'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { getEntityRelationMetadataOrThrow } from './metadata.mts'
import { upsertEntityRelation } from './upsert.mts'
import { softDeleteEntityRelation } from './delete.mts'

function relation(predicate: 'follow' | 'block' | 'mute') {
  return getEntityRelationMetadataOrThrow({ subjectType: 'user', predicate, objectType: 'user' })
}

describe('user blocks', () => {
  it('waits for an in-flight follow and removes it after it commits', async () => {
    const [author, reader] = await Promise.all([createTestUser(), createTestUser()])
    await using query = await beginTransaction()
    await upsertEntityRelation(reader, relation('follow'), reader, [author], {
      query,
      deferNotificationReconcile: true,
    })
    const block = upsertEntityRelation(author, relation('block'), author, [reader])
    try {
      await waitForBlockedTestWriters(query, 'lockBlockParticipants', 1)
    } finally {
      await query.commit()
      await block
    }
    expect(await getFollowExists(reader.id, author.id)).toBe(false)
  })

  it('removes the incoming follow and prevents re-follow until unblocked', async () => {
    const [author, reader] = await Promise.all([createTestUser(), createTestUser()])
    const follow = () => upsertEntityRelation(reader, relation('follow'), reader, [author])
    await upsertEntityRelation(author, relation('mute'), author, [reader])
    await follow()
    await upsertEntityRelation(author, relation('block'), author, [reader])
    await expect(follow()).rejects.toMatchObject({ status: 403, code: 'USER_FOLLOW_BLOCKED' })
    await softDeleteEntityRelation(author, relation('block'), author, [reader])
    expect(await follow()).toMatchObject([{ newly_active: true }])
  })

  it('rejects a batch containing a blocked follow without writing the other follow', async () => {
    const [author, reader, other] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await upsertEntityRelation(author, relation('block'), author, [reader])
    await expect(
      writeEntityRelations(relation('follow'), reader, [
        { subject: reader, object: other },
        { subject: reader, object: author },
      ]),
    ).rejects.toMatchObject({ code: 'USER_FOLLOW_BLOCKED' })
    expect(await upsertEntityRelation(reader, relation('follow'), reader, [other])).toMatchObject([
      { newly_active: true },
    ])
  })
})
