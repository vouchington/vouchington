import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertEntityRelation,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
  updateTestEntityRelationCreatedAt,
} from '@voucha/test-helpers'
import { reconcileNotificationsForPost } from './reconcile-post.mts'

describe('private community subscription notifications', () => {
  it('blocks new notifications during a ban and preserves existing inbox entries until membership changes', async () => {
    const [author, subscriber] = await Promise.all([createTestUser(), createTestUser()])
    const community = await insertTestCommunity({ createdById: author.id, visibility: 'private' })
    await insertTestCommunityMember({ communityId: community.id, userId: subscriber.id })
    await insertEntityRelation('relation__user__subscribe__user', subscriber.id, author.id)
    await updateTestEntityRelationCreatedAt(
      'relation__user__subscribe__user',
      subscriber.id,
      author.id,
      new Date(Date.now() - 1_000),
    )
    const publish = async (title: string) => {
      const postId = await insertTestPost({
        createdById: author.id,
        communityId: community.id,
        privacy: 'private',
        broadcast: 'users',
        title,
        slug: `${title.toLowerCase().replaceAll(' ', '-')}-${community.id}`,
        markdown: title,
      })
      await insertTestCommunityPostReview({
        communityId: community.id,
        postId,
        submittedById: author.id,
      })
      return postId
    }

    const earlierPost = await publish('Published before the ban')
    await expect(reconcileNotificationsForPost(earlierPost)).resolves.toMatchObject({ created: 1 })
    await insertTestCommunityBan({
      communityId: community.id,
      userId: subscriber.id,
      bannedById: author.id,
    })

    const laterPost = await publish('Published during the ban')
    await expect(reconcileNotificationsForPost(laterPost)).resolves.toMatchObject({ created: 0 })
    await expect(reconcileNotificationsForPost(earlierPost)).resolves.toMatchObject({
      created: 0,
      pruned: 0,
    })
  })
})
