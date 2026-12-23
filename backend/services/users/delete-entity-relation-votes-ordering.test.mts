import { describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import {
  beginTransaction,
  createTestUser,
  getEntityRelation,
  insertEntityRelation,
  insertTestEntityRelationVote,
  insertTestPost,
  insertTestTopic,
  readTestEntityRelationUserVotePage,
} from '@voucha/test-helpers'
import { createUserDeletionRequest } from '../user-deletions/create.mts'
import { deleteUserEntityRelationVotesBatch } from './delete-entity-relation-votes-batches.mts'

describe('deleteUserEntityRelationVotesBatch ordering', () => {
  it('takes the oldest ballots across relation families, one bounded batch at a time', async () => {
    const creator = await createTestUser()
    const deletingVoter = await createTestUser()
    const [topicId, otherTopicId] = await Promise.all(
      ['a', 'b'].map(suffix =>
        insertTestTopic({
          name: `Ballot order ${suffix} ${v7()}`,
          slug: `ballot-order-${v7()}`,
          createdById: creator.id,
        }),
      ),
    )
    const postId = await insertTestPost({
      title: `Ballot order ${v7()}`,
      slug: `ballot-order-${v7()}`,
      createdById: creator.id,
      markdown: 'test',
    })
    const families = [
      { table: 'relation__post__category__topic', subjectId: postId, objectId: topicId! },
      { table: 'relation__topic__related__topic', subjectId: topicId!, objectId: otherTopicId! },
      { table: 'relation__user__category__topic', subjectId: creator.id, objectId: topicId! },
    ]
    const relationIds: string[] = []
    for (const family of families) {
      await insertEntityRelation(family.table, family.subjectId, family.objectId)
      const [relation] = await getEntityRelation(family.table, family.subjectId, family.objectId)
      relationIds.push((relation as { id: string }).id)
    }
    // Ballot ids ascend in this order, so the oldest ones are spread over all three families.
    const owners = [2, 0, 1, 0, 2, 1, 1]
    const ballots = owners.map(family => ({ family, id: v7() }))
    for (const ballot of ballots) {
      const family = families[ballot.family]!
      await insertTestEntityRelationVote({
        relationTable: family.table,
        relationId: relationIds[ballot.family]!,
        subjectId: family.subjectId,
        userId: deletingVoter.id,
        score: 1,
        id: ballot.id,
      })
    }
    const request = await createUserDeletionRequest(deletingVoter.id, deletingVoter.id)

    for (const removed of [2, 4, 6, 7]) {
      await using query = await beginTransaction()
      await deleteUserEntityRelationVotesBatch(request.id, deletingVoter.id, 2, query)
      await query.commit()
      const remaining: string[] = []
      for (const family of families) {
        const page = await readTestEntityRelationUserVotePage(deletingVoter.id, family.table, {
          limit: ballots.length,
        })
        remaining.push(...page.map(vote => vote.id))
      }
      expect(remaining.toSorted()).toEqual(ballots.slice(removed).map(ballot => ballot.id))
    }
  })
})
