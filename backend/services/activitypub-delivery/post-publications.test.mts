import { describe, expect, it } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import { setTestCommunityVisibility } from '@voucha/test-helpers/entities/community-archive'
import {
  insertTestCommunityPostReview,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers/entities/community-post-reviews'
import { suspendTestUser } from '@voucha/test-helpers/entities/users-lifecycle'
import {
  createPublishingMember,
  editTestPostText,
  insertPublishablePost,
  setTestPostReview,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import {
  getPostActivityType,
  listPostsToSync,
  markPostPublicationDistributed,
  syncPostPublication,
} from './post-publications.mts'

async function publishedPost() {
  const member = await createPublishingMember()
  const postId = await insertPublishablePost(member.id)
  const created = (await syncPostPublication(postId))!
  await markPostPublicationDistributed(postId, created.activity_id)
  return { member, postId, created }
}

const nextActivity = async (postId: string) => {
  const publication = await syncPostPublication(postId)
  return publication && getPostActivityType(publication)
}

describe('listPostsToSync', () => {
  it('leaves out posts that must never reach another server', async () => {
    const member = await createPublishingMember()
    const [outsider, postId] = await Promise.all([
      createTestUserDirect(),
      insertPublishablePost(member.id),
    ])
    const excluded = await Promise.all([
      insertPublishablePost(outsider.id),
      insertPublishablePost(member.id, { isAnonymous: true }),
      insertPublishablePost(member.id, { createdAt: new Date(Date.now() - 86_400_000) }),
      insertPublishablePost(member.id, { postType: 'comment', parentId: postId, rootId: postId }),
    ])

    expect(await listPostsToSync([postId, ...excluded])).toEqual([postId])
  })
})

describe('syncPostPublication', () => {
  it('waits for approval, then publishes once', async () => {
    const member = await createPublishingMember()
    const postId = await insertPublishablePost(member.id, { clearanceStatus: 'in_review' })
    expect(await nextActivity(postId)).toBeNull()

    await setTestPostReview(postId, 'approved')
    expect(await nextActivity(postId)).toBe('Create')
    expect(await nextActivity(postId)).toBeNull()
  })

  it('does not publish a post for followers or members only', async () => {
    const member = await createPublishingMember()
    const postIds = await Promise.all([
      insertPublishablePost(member.id, { broadcast: 'users' }),
      insertPublishablePost(member.id, { broadcast: 'followers', privacy: 'private' }),
    ])
    expect(await Promise.all(postIds.map(nextActivity))).toEqual([null, null])
  })

  it('keeps the approved text while an edit is reviewed, then sends the edit', async () => {
    const { postId } = await publishedPost()
    await editTestPostText(postId, 'Edited text.')
    await setTestPostReview(postId, 'in_review')
    expect(await nextActivity(postId)).toBeNull()

    await setTestPostReview(postId, 'approved')
    expect(await nextActivity(postId)).toBe('Update')
  })

  it('keeps a post its community holds for a moderator, and withdraws one it removes', async () => {
    const member = await createPublishingMember()
    const community = await insertTestCommunity({ createdById: member.id })
    const postId = await insertPublishablePost(member.id, { communityId: community.id })
    const review = { communityId: community.id, postId }
    await insertTestCommunityPostReview(review)
    const created = (await syncPostPublication(postId))!
    await markPostPublicationDistributed(postId, created.activity_id)

    await updateTestCommunityPostReviewState({ ...review, approvedAt: null })
    expect(await nextActivity(postId)).toBeNull()
    await updateTestCommunityPostReviewState({ ...review, approvedAt: new Date() })
    await editTestPostText(postId, 'Edited text.')
    expect(await nextActivity(postId)).toBe('Update')

    await updateTestCommunityPostReviewState({ ...review, unpublishedAt: new Date() })
    expect(await nextActivity(postId)).toBe('Delete')
  })

  it('withdraws the post of a suspended author even while it waits for review', async () => {
    const { member, postId } = await publishedPost()
    await setTestPostReview(postId, 'in_review')
    expect(await nextActivity(postId)).toBeNull()

    await suspendTestUser(member.id)
    expect(await nextActivity(postId)).toBe('Delete')
  })

  it('withdraws a post waiting for review when its community becomes private', async () => {
    const member = await createPublishingMember()
    const community = await insertTestCommunity({ createdById: member.id })
    const postId = await insertPublishablePost(member.id, { communityId: community.id })
    await insertTestCommunityPostReview({ communityId: community.id, postId })
    await syncPostPublication(postId)
    await setTestPostReview(postId, 'in_review')
    expect(await nextActivity(postId)).toBeNull()

    await setTestCommunityVisibility({ communityId: community.id, visibility: 'private' })
    expect(await nextActivity(postId)).toBe('Delete')
  })

  it('withdraws a rejected post for good', async () => {
    const { postId } = await publishedPost()
    await setTestPostReview(postId, 'rejected')
    expect(await nextActivity(postId)).toBe('Delete')

    await setTestPostReview(postId, 'approved')
    expect(await nextActivity(postId)).toBeNull()
  })

  it('holds an edit back until the post itself has gone out', async () => {
    const member = await createPublishingMember()
    const postId = await insertPublishablePost(member.id)
    const created = (await syncPostPublication(postId))!
    await editTestPostText(postId, 'Edited text.')
    expect(await nextActivity(postId)).toBeNull()

    await markPostPublicationDistributed(postId, created.activity_id)
    expect(await nextActivity(postId)).toBe('Update')
  })

  it('records one activity when two runs see the same change', async () => {
    const { postId } = await publishedPost()
    await editTestPostText(postId, 'Edited text.')
    const outcomes = await Promise.all([nextActivity(postId), nextActivity(postId)])
    expect(outcomes.filter(Boolean)).toEqual(['Update'])
  })
})
