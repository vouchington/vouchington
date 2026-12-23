import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { getClassifierRunRequestFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { addTestUserRole } from '@voucha/test-helpers/entities/users-direct'
import { getPrivateUserByAny } from '@services/users/get'
import type { PrivateUser } from '@services/users/types'
import { SYSTEM_PROVENANCE } from '@voucha/types/entities/content-provenance'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import { preparePostWithCommunityReviews } from './prepare-post-with-community-reviews.mts'

/**
 * An administrator who is an ordinary community member. `post` creates their post with the roles a
 * request would give them and returns the moderation requests written with it, before any recovery.
 */
async function setup() {
  const [owner, created] = await Promise.all([
    createTestUser(),
    createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
  ])
  await addTestUserRole(created.id, 'administrator')
  const administrator = (await getPrivateUserByAny(created.id, { readOnly: false }))!
  const community = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({ communityId: community.id, userId: administrator.id })
  const post = async (roles: PrivateUser['roles']) => {
    const value = crypto.randomUUID()
    const { response } = await preparePostWithCommunityReviews(
      { ...administrator, roles },
      SYSTEM_PROVENANCE,
      {
        post_type: 'discussion',
        community_id: community.id,
        title: `Staff post ${value}`,
        markdown: `A post under the community rules ${value}`,
      },
    )
    return getClassifierRunRequestFacts(response.post.id, COMMUNITY_MODERATION_CLASSIFIER_SLUG)
  }
  return { administrator, post }
}

describe('community moderation of an administrator post', () => {
  it('requests it when the session does not carry the role', async () => {
    const { post } = await setup()

    await expect(post([])).resolves.toHaveLength(1)
  })

  it('skips it when the session carries the role', async () => {
    const { administrator, post } = await setup()

    await expect(post(administrator.roles)).resolves.toEqual([])
  })
})
