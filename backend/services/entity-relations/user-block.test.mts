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
