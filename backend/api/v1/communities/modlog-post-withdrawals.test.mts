import { describe, expect, it } from 'vitest'
import { beginTransaction } from '@data-stores/psql'
import { removeWaitingPostForAutomodRule } from '@services/communities/publications/automod-waiting-decisions'
import {
  overridePublication,
  rejectPublication,
  unpublishPost,
} from '@services/communities/publications/moderate'
import { setPostClearanceStatus } from '@services/post-clearance'
import { getModerationSystemUserId } from '@services/users/system-users'
import {
  getTestPostReviewVersion,
  insertTestCommunityAgentPrompt,
  insertTestAgentModeration,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import {
  DIGEST,
  createPublishedPost,
  removeByRule,
  flagByAgent,
  readModlog,
  reinstate,
  recordRemoval,
  listWithdrawals,
} from '@voucha/test-helpers/api/v1/communities/modlog-history-test-support'

type Post = Awaited<ReturnType<typeof createPublishedPost>>

const waitForApproval = (post: Post) =>
  updateTestCommunityPostReviewState({
    communityId: post.community.id,
    postId: post.postId,
    approvedAt: null,
  })

async function removeWaitingByRule(post: Post) {
  await waitForApproval(post)
  const rule = await insertTestCommunityAgentPrompt({
    communityId: post.community.id,
    createdById: post.owner.id,
    slotAllocated: true,
    prompt: 'No adverts.',
  })
  await insertTestAgentModeration({
    postId: post.postId,
    agentId: rule.agent_id,
    promptId: rule.id,
    flagged: true,
  })
  const [reviewVersion, moderationSystemUserId] = await Promise.all([
    getTestPostReviewVersion(post.postId),
    getModerationSystemUserId(),
  ])
  await using query = await beginTransaction()
  await removeWaitingPostForAutomodRule(query, {
    communityId: post.community.id,
    postId: post.postId,
    contentSha256: DIGEST,
    reviewVersion,
    ruleId: rule.id,
    moderationSystemUserId,
  })
  await query.commit()
}

const COMMUNITY = {
  // Only the history row, so a post with a platform withdrawal alone has one to read.
  'no community action': (post: Post) => recordRemoval(post),
  'no community action, still waiting': async (post: Post) => {
    await waitForApproval(post)
    await recordRemoval(post)
  },
  'rule removal': (post: Post) => removeByRule(post),
  'rule removal while waiting': removeWaitingByRule,
  'hand removal': (post: Post) => unpublishPost(post.owner, post.community.id, post.postId),
  'community rejection': async (post: Post) => {
    await waitForApproval(post)
    await rejectPublication(post.owner, post.community.id, post.postId)
  },
  'staff unpublish': (post: Post) =>
    overridePublication(post.admin, post.community.id, post.postId, {
      action: 'unpublish',
      reasonCode: 'staff_unpublished',
    }),
  'staff reject': async (post: Post) => {
    await waitForApproval(post)
    await overridePublication(post.admin, post.community.id, post.postId, {
      action: 'reject',
      reasonCode: 'staff_rejected',
    })
  },
}

const PLATFORM = {
  none: async (_post: Post) => {},
  'agent rejection': async (post: Post) => {
    await flagByAgent(post)
    await setPostClearanceStatus(post.postId, 'rejected')
  },
  'agent hold': async (post: Post) => {
    await flagByAgent(post)
    await setPostClearanceStatus(post.postId, 'in_review')
  },
  'two agent rejections': async (post: Post) => {
    await flagByAgent(post)
    await flagByAgent(post)
    await setPostClearanceStatus(post.postId, 'rejected')
  },
  // A platform hold with no agent flag, so no platform signal withholds the rule's key.
  'hold without a flag': async (post: Post) => {
    await setPostClearanceStatus(post.postId, 'in_review')
  },
}

type Case = [keyof typeof COMMUNITY, keyof typeof PLATFORM, 'published' | 'waiting' | 'withheld']

// The last column: `withheld` offers nothing; otherwise Reinstate is offered, and using it through
// to the last flag leaves the post published, or back in the approval queue.
const CASES: Case[] = [
  ['no community action', 'agent rejection', 'published'],
  ['no community action', 'agent hold', 'published'],
  ['no community action', 'two agent rejections', 'published'],
  ['no community action, still waiting', 'agent rejection', 'waiting'],
  ['no community action, still waiting', 'agent hold', 'waiting'],
  ['rule removal', 'none', 'published'],
  ['rule removal', 'agent rejection', 'withheld'],
  ['rule removal', 'agent hold', 'withheld'],
  ['rule removal', 'hold without a flag', 'withheld'],
  ['rule removal while waiting', 'none', 'waiting'],
  ['rule removal while waiting', 'agent rejection', 'withheld'],
  ['rule removal while waiting', 'agent hold', 'withheld'],
  ['hand removal', 'none', 'withheld'],
  ['hand removal', 'agent rejection', 'withheld'],
  ['hand removal', 'agent hold', 'withheld'],
  ['community rejection', 'none', 'withheld'],
  ['community rejection', 'agent rejection', 'withheld'],
  ['community rejection', 'agent hold', 'withheld'],
  ['staff unpublish', 'none', 'withheld'],
  ['staff unpublish', 'agent rejection', 'withheld'],
  ['staff unpublish', 'agent hold', 'withheld'],
  ['staff reject', 'none', 'withheld'],
  ['staff reject', 'agent rejection', 'withheld'],
  ['staff reject', 'agent hold', 'withheld'],
]

async function withdrawPost(community: Case[0], platform: Case[1]) {
  const post = await createPublishedPost()
  await COMMUNITY[community](post)
  await PLATFORM[platform](post)
  const offeredKey = async () =>
    (await readModlog(post)).posts[post.postId]!.reinstate_source_key as string | null
  return { post, offeredKey }
}

describe('GET modlog Reinstate across withdrawals', () => {
  it.each(CASES.filter(([, , outcome]) => outcome === 'withheld'))(
    '%s with %s: %s',
    async (community, platform) => {
      const { post, offeredKey } = await withdrawPost(community, platform)

      await expect(offeredKey()).resolves.toBeNull()
      await expect(listWithdrawals(post)).resolves.not.toEqual([])
    },
  )

  it.each(CASES.filter(([, , outcome]) => outcome !== 'withheld'))(
    '%s with %s: %s',
    async (community, platform, outcome) => {
      const { post, offeredKey } = await withdrawPost(community, platform)

      let key = await offeredKey()
      expect(key).not.toBeNull()
      // Each flag is used once, so two flags need two uses.
      for (let uses = 0; key && uses < 2; uses++) {
        const response = await reinstate(post, key)
        expect(response.status).toBe(201)
        key = await offeredKey()
      }
      expect(key).toBeNull()
      await expect(listWithdrawals(post)).resolves.toEqual(outcome === 'waiting' ? ['waiting'] : [])
    },
  )
})
