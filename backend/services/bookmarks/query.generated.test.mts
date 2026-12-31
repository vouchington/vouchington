import { expect, it, describe } from 'vitest'
import { queryBookmarkGroupsForRelationPlans } from './query.mts'
import { createTestUser, createTestTopic } from '@voucha/test-helpers'
import { bookmarkEntity, unbookmarkEntity } from './upsert.mts'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'

describe('query.generated', () => {
  it('returns only active bookmarks for the requested user and objects', async () => {
    const user = await createTestUser()
    const otherUser = await createTestUser()
    const [active, removed, other, unrequested] = await Promise.all(
      Array.from({ length: 4 }, () => createTestTopic()),
    )
    const relation = getEntityRelationMetadataOrThrow({
      subjectType: 'user',
      predicate: 'follow',
      objectType: 'topic',
    })
    await bookmarkEntity(user, 'topic', active!, 'follow')
    await bookmarkEntity(user, 'topic', removed!, 'follow')
    await unbookmarkEntity(user, 'topic', removed!, 'follow')
    await bookmarkEntity(otherUser, 'topic', other!, 'follow')
    await bookmarkEntity(user, 'topic', unrequested!, 'follow')

    expect(
      await queryBookmarkGroupsForRelationPlans(
        user.id,
        [
          {
            groupIndex: 0,
            entityTypeName: 'topic',
            relations: [relation],
            objectIds: [active!.id, removed!.id, other!.id],
          },
        ],
        1,
      ),
    ).toEqual([{ [active!.id]: { follow: true } }])
  })

  it('rejects unknown relation metadata', async () => {
    await expect(
      queryBookmarkGroupsForRelationPlans(
        '00000000-0000-7000-8000-000000000001',
        [
          {
            groupIndex: 0,
            entityTypeName: 'topic',
            relations: [
              { table_name: 'relation__user__follow__topic__invalid', predicate: 'follow' },
            ],
            objectIds: ['00000000-0000-7000-8000-000000000002'],
          },
        ],
        1,
      ),
    ).rejects.toThrow('Unknown user bookmark relation')
  })
})
