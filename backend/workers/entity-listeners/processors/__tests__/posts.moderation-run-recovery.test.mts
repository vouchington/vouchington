import { beforeAll, describe, expect, it } from 'vitest'
import type { PrivateUser } from '@services/users/types'
import {
  beginTransaction,
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
  observeTestPostgresQueryPools,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { readClassifierRunDispatcherJobsForTest } from '@voucha/test-helpers/classifier-run-queue-jobs'
import { getClassifierRunRequestFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { insertTestCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import { createPost } from '@services/posts'
import { requestCommunityModerationRun } from '@services/communities/publications/moderation-run'
import { recoverCommunityModerationRunForPost } from '@services/communities/publications/moderation-run-recovery'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'

const requestsOf = (postId: string) =>
  getClassifierRunRequestFacts(postId, COMMUNITY_MODERATION_CLASSIFIER_SLUG)

async function communityDispatchers(postId: string) {
  const jobs = await readClassifierRunDispatcherJobsForTest(postId)
  return jobs.filter(
    job =>
      (job.data as { classifier?: string }).classifier === COMMUNITY_MODERATION_CLASSIFIER_SLUG,
  )
}

describe('recoverCommunityModerationRunForPost', () => {
  let owner: PrivateUser
  let member: PrivateUser
  let administrator: PrivateUser
  let communityId: string

  async function insertPublishedPost() {
    const value = createRandomString(8)
    const postId = await insertTestPost({
      title: `Recover site ${value}`,
      slug: `recover-site-${value}`,
      markdown: 'Post under community rules',
      createdById: member.id,
      communityId,
    })
    await insertTestCommunityPostReview({
      communityId,
      postId,
      submittedById: member.id,
    })
    return postId
  }

  beforeAll(async () => {
    ;[owner, member, administrator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    const community = await insertTestCommunity({ createdById: owner.id })
    communityId = community.id
    await Promise.all([
      insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId, userId: member.id, role: 'member' }),
      insertTestCommunityMember({ communityId, userId: administrator.id }),
    ])
  })

  it('returns false and enqueues nothing when creation bypassed moderation', async () => {
    const value = createRandomString(8)
    const post = await createPost(administrator, WEB_PROVENANCE, {
      community_id: communityId,
      title: `Bypass recovery ${value}`,
      markdown: 'Admin-created community post',
    })
    expect(post).toBeTruthy()

    await expect(recoverCommunityModerationRunForPost(post!.id)).resolves.toBe(false)
    expect(await requestsOf(post!.id)).toEqual([])
    expect(await communityDispatchers(post!.id)).toEqual([])
  })

  it('enqueues the dispatcher without rewriting requests when already armed', async () => {
    const postId = await insertPublishedPost()
    await using query = await beginTransaction()
    await expect(requestCommunityModerationRun(query, postId)).resolves.toBe(true)
    await query.commit()
    const before = await requestsOf(postId)
    expect(before).toHaveLength(1)

    const observed = await observeTestPostgresQueryPools('/* upsertClassifierRunRequests */', () =>
      recoverCommunityModerationRunForPost(postId),
    )

    expect(observed.result).toBe(true)
    expect(observed.pools).toEqual([])
    expect(await requestsOf(postId)).toEqual(before)
    expect(await communityDispatchers(postId)).toHaveLength(1)
  })

  it('arms the request when none exists yet', async () => {
    const postId = await insertPublishedPost()

    await expect(recoverCommunityModerationRunForPost(postId)).resolves.toBe(true)

    expect(await requestsOf(postId)).toMatchObject([{ run_identity_id: null, stale_at: null }])
    expect(await communityDispatchers(postId)).toHaveLength(1)
  })
})
