import { overridePublication } from '@services/communities/publications/moderate'
import { setPostClearanceStatus } from '@services/post-clearance'
import {
  archiveTestCommunity,
  createTestUser,
  deleteTestPost,
  getTestCurrentPostClearance,
  insertTestCommunityMember,
  recordTestPostModerationDisposition,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  DIGEST,
  createPublishedPost,
  flagByAgent,
  listWithdrawals,
  removeByRule,
} from '@voucha/test-helpers/api/v1/communities/modlog-history-test-support'
import { describe, expect, it } from 'vitest'

// Every request goes through the router: a classifier source key is longer than a path parameter
// may be, so only a test that sends the whole request can show that the key reaches the handler.

const SOURCES = ['openai_omni', 'spam_detection', 'agent_moderation', 'community_prompt'] as const
/** The sources whose reinstatement writes platform clearance. A rule's writes the community only. */
const CLEARANCE_SOURCES = ['openai_omni', 'spam_detection', 'agent_moderation'] as const

type Source = (typeof SOURCES)[number]
type PublishedPost = Awaited<ReturnType<typeof createPublishedPost>>
type Viewer = PublishedPost['owner'] | null

const KEY_LENGTHS: Record<Source, number> = {
  openai_omni: 113,
  spam_detection: 116,
  agent_moderation: 53,
  community_prompt: 53,
}

async function send(
  viewer: Viewer,
  communitySlug: string,
  sourceKey: unknown,
  action: 'reinstate' | 'label_only' | 'keep_removed' = 'reinstate',
) {
  const request = createRequest()
  if (viewer) await request.authenticateAs(viewer)
  const { status, body } = await request
    .post(`/api/v1/communities/${communitySlug}/automod/recent-actions/feedback`)
    .send({
      source_key: sourceKey,
      outcome: action === 'keep_removed' ? 'true_positive' : 'false_positive',
      action,
    })
  return { status, body: body as { applied_action?: boolean; message?: string } }
}

/** A community post that one automod source withdrew, with the key the listing gives for it. */
async function withdrawnPost(source: Source) {
  const post = await createPublishedPost()
  if (source === 'community_prompt') await removeByRule(post)
  else {
    if (source === 'agent_moderation') await flagByAgent(post)
    else
      await recordTestPostModerationDisposition({
        postId: post.postId,
        source,
        disposition: 'review',
        reasonCode: 'provider_flagged',
      })
    await setPostClearanceStatus(post.postId, 'rejected')
  }
  const request = createRequest()
  await request.authenticateAs(post.owner)
  const { body } = await request
    .get(`/api/v1/communities/${post.community.slug}/automod/recent-actions?source=${source}`)
    .expect(200)
  const sourceKey = body.automod_actions[0].source_key as string
  return {
    ...post,
    sourceKey,
    reinstate: (viewer: Viewer = post.owner) => send(viewer, post.community.slug, sourceKey),
  }
}

async function rejectForSexualMinors(postId: string) {
  await recordTestPostModerationDisposition({
    postId,
    source: 'openai_omni',
    disposition: 'reject',
    reasonCode: 'sexual_minors',
  })
  await setPostClearanceStatus(postId, 'rejected')
}

async function communityMember(post: PublishedPost, role: 'member' | 'moderator') {
  const user = await createTestUser()
  await insertTestCommunityMember({ communityId: post.community.id, userId: user.id, role })
  return user
}

describe('automod feedback source keys in the request body', () => {
  it.each(SOURCES)('lets only a community moderator act on a %s key', async source => {
    const post = await withdrawnPost(source)
    expect(post.sourceKey).toHaveLength(KEY_LENGTHS[source])
    const [member, moderator, staffModerator, other] = await Promise.all([
      communityMember(post, 'member'),
      communityMember(post, 'moderator'),
      createTestUser({ extraRoles: ['moderator'] }),
      createPublishedPost(),
    ])
    const withdrawn = await listWithdrawals(post)
    expect(withdrawn).not.toEqual([])

    expect((await post.reinstate(null)).status).toBe(401)
    for (const viewer of [post.author, member, staffModerator, other.owner])
      expect((await post.reinstate(viewer)).status).toBe(403)
    // Another community's moderator cannot reach the post through their own community either.
    expect((await send(other.owner, other.community.slug, post.sourceKey)).status).toBe(404)
    expect(await listWithdrawals(post)).toEqual(withdrawn)

    expect(await post.reinstate(moderator)).toMatchObject({
      status: 201,
      body: { applied_action: true },
    })
    expect(await listWithdrawals(post)).toEqual([])
    // Nothing is left to act on.
    expect((await post.reinstate(moderator)).status).toBe(404)
  })

  it.each(SOURCES)('lets an administrator act on a %s key', async source => {
    const post = await withdrawnPost(source)

    expect(await post.reinstate(post.admin)).toMatchObject({
      status: 201,
      body: { applied_action: true },
    })
    expect(await listWithdrawals(post)).toEqual([])
  })

  it.each([undefined, null, 7, ['agent_moderation'], '', 'agent_moderation'])(
    'rejects the source key %j',
    async sourceKey => {
      const post = await createPublishedPost()

      expect(await send(post.owner, post.community.slug, sourceKey)).toMatchObject({
        status: 422,
        body: { message: 'Invalid source key' },
      })
    },
  )

  it.each(SOURCES)('accepts nothing after a %s key', async source => {
    const post = await withdrawnPost(source)

    for (const suffix of [':', ':more'])
      expect((await send(post.owner, post.community.slug, post.sourceKey + suffix)).status).toBe(
        422,
      )
  })
})

describe('posts a community moderator cannot reinstate by any source key', () => {
  const protections = [
    ['staff rejected', { reasonCode: 'staff_rejected', platformOverride: true }],
    ['a review dispute removed', { reasonCode: 'review_dispute_upheld', platformOverride: true }],
    ['the proof deadline removed', { reasonCode: 'proof_deadline_expired' }],
  ] as const

  describe.each(protections)('a post %s', (_name, decision) => {
    it.each(CLEARANCE_SOURCES)('stays rejected through %s', async source => {
      const post = await withdrawnPost(source)
      const staffId = 'platformOverride' in decision ? post.admin.id : undefined
      await setPostClearanceStatus(post.postId, 'rejected', staffId, {}, {}, decision)
      const decided = await getTestCurrentPostClearance(post.postId)

      expect(await post.reinstate()).toMatchObject({
        status: 201,
        body: { applied_action: false },
      })
      expect(await getTestCurrentPostClearance(post.postId)).toEqual(decided)
    })

    it('stays rejected when a rule removal is reinstated in the community', async () => {
      const post = await withdrawnPost('community_prompt')
      const staffId = 'platformOverride' in decision ? post.admin.id : undefined
      await setPostClearanceStatus(post.postId, 'rejected', staffId, {}, {}, decision)
      const decided = await getTestCurrentPostClearance(post.postId)

      expect((await post.reinstate()).status).toBe(201)
      expect(await getTestCurrentPostClearance(post.postId)).toEqual(decided)
      expect(await listWithdrawals(post)).toEqual(['post.rejected'])
    })
  })

  it('keeps a sexual_minors rejection through openai_omni', async () => {
    const post = await withdrawnPost('openai_omni')
    await rejectForSexualMinors(post.postId)

    expect(await post.reinstate()).toMatchObject({ status: 201, body: { applied_action: false } })
    expect(await listWithdrawals(post)).toEqual(['post.rejected'])
  })

  // A labelled OpenAI flag no longer counts as another signal, so only the guard is left.
  it.each(['spam_detection', 'agent_moderation', 'community_prompt'] as const)(
    'keeps a sexual_minors rejection through %s once the OpenAI flag is labelled',
    async source => {
      const post = await withdrawnPost(source)
      await rejectForSexualMinors(post.postId)
      const openAiKey = `openai_omni:${post.postId}:${DIGEST.toString('hex')}`
      expect((await send(post.owner, post.community.slug, openAiKey, 'label_only')).status).toBe(
        201,
      )
      const withdrawn = await listWithdrawals(post)

      expect(await post.reinstate()).toMatchObject({ status: 201, body: { applied_action: false } })
      expect(await listWithdrawals(post)).toEqual(withdrawn)
    },
  )

  it.each(CLEARANCE_SOURCES)('leaves a staff community removal through %s', async source => {
    const post = await withdrawnPost(source)
    await overridePublication(post.admin, post.community.id, post.postId, {
      action: 'unpublish',
      reasonCode: 'staff_unpublished',
    })

    expect((await post.reinstate()).status).toBe(201)
    expect(await listWithdrawals(post)).toEqual(['review.unpublished'])
  })

  it('finds no rule removal once staff removed the post from the community', async () => {
    const post = await withdrawnPost('community_prompt')
    await overridePublication(post.admin, post.community.id, post.postId, {
      action: 'unpublish',
      reasonCode: 'staff_unpublished',
    })

    expect((await post.reinstate()).status).toBe(404)
    expect(await listWithdrawals(post)).toEqual(['review.unpublished'])
  })

  it.each(SOURCES)('refuses a deleted post through %s', async source => {
    const post = await withdrawnPost(source)
    await deleteTestPost(post.postId)

    expect((await post.reinstate()).status).toBe(404)
  })

  it.each(SOURCES)('refuses an archived community through %s', async source => {
    const post = await withdrawnPost(source)
    await archiveTestCommunity({ communityId: post.community.id, archivedById: post.owner.id })
    const withdrawn = await listWithdrawals(post)

    for (const viewer of [post.owner, post.admin])
      expect((await post.reinstate(viewer)).status).toBe(403)
    expect(await listWithdrawals(post)).toEqual(withdrawn)
  })
})
