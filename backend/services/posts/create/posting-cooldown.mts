import type { TransactionQuery } from '@data-stores/psql'
import { POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { getPostTypeGapSeconds, isCooldownPostType } from '@services/user-rate-limits/config'
import { computeTrustTier } from '@services/user-rate-limits/trust-tier'
import type { PrivateUser } from '@services/users/types'
import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'
import { findExperienceCooldown, findPreviousDiscussion } from './posting-cooldown-topics.mts'
import type { CreatePostDefaults } from './validation.mts'

type CooldownInput = {
  postId: string
  postType: CreatePostDefaults['postType']
  rootId: string | null
  query: TransactionQuery
  authorId?: string
  previousTopicIds?: string[]
  addedRatingTopicId?: string
}

export async function assertPostingCooldown(
  creator: PrivateUser,
  membershipPlan: ContributionLimitMembershipPlan,
  input: CooldownInput,
): Promise<void> {
  const { postId, postType, rootId, query, authorId = creator.id } = input
  if (!isCooldownPostType(postType)) return
  const tier = computeTrustTier(creator, { membershipPlan })
  const now = Date.now()
  let gapSeconds: number
  let postedAt: Date | null
  switch (postType) {
    case 'comment': {
      if (rootId === null) return
      const commentGap = getPostTypeGapSeconds('comment', tier)
      const ownPostGap = getPostTypeGapSeconds('own_post_comment', tier)
      const match = await findPreviousComment(query, {
        authorId: creator.id,
        postId,
        rootId,
        minId: cooldownMinId(now, Math.max(commentGap, ownPostGap)),
      })
      gapSeconds = match.own_post ? ownPostGap : commentGap
      postedAt = match.posted_at
      break
    }
    case 'review':
      gapSeconds = getPostTypeGapSeconds(postType, tier)
      postedAt = await findPreviousReview(query, {
        authorId,
        postId,
        minId: cooldownMinId(now, gapSeconds),
        addedRatingTopicId: input.addedRatingTopicId ?? null,
      })
      break
    case 'discussion':
      gapSeconds = getPostTypeGapSeconds(postType, tier)
      postedAt = await findPreviousDiscussion(query, {
        authorId,
        postId,
        minId: cooldownMinId(now, gapSeconds),
        previousTopicIds: input.previousTopicIds ?? [],
      })
      break
    case 'experience': {
      const weeklyGap = getPostTypeGapSeconds('experience', tier)
      const followUpGap = getPostTypeGapSeconds('experience_follow_up', tier)
      const match = await findExperienceCooldown(query, {
        postId,
        authorId,
        previousTopicIds: input.previousTopicIds ?? [],
        weeklyGap,
        followUpGap,
        minId: cooldownMinId(now, Math.max(weeklyGap, followUpGap)),
      })
      gapSeconds = match?.gap_seconds ?? weeklyGap
      postedAt = match?.created_at ?? null
      break
    }
  }
  if (postedAt === null) return
  const retryAfterSeconds = Math.ceil((postedAt.getTime() - now) / 1000 + gapSeconds)
  if (retryAfterSeconds > 0) {
    throw Object.assign(
      createCodedError(429, 'Please wait before posting again.', POSTING_COOLDOWN),
      {
        retryAfterSeconds,
      },
    )
  }
}

function cooldownMinId(now: number, gapSeconds: number): string {
  return getMinUuidv7ForDate(new Date(now - gapSeconds * 1000))
}

async function findPreviousComment(
  query: TransactionQuery,
  input: { authorId: string; postId: string; rootId: string; minId: string },
): Promise<{ posted_at: Date | null; own_post: boolean }> {
  const { rows } = await query<{ posted_at: Date | null; own_post: boolean }>(
    sql`/* createPost.cooldownComment */
      SELECT root.created_by_id IS NOT DISTINCT FROM ${input.authorId} AS own_post,
        (SELECT p.created_at
         FROM posts p
         WHERE p.root_post_id = root.id
           AND p.post_type = 'comment'
           AND p.created_by_id = ${input.authorId}
           AND p.id >= ${input.minId}
           AND p.id <> ${input.postId}
         ORDER BY p.id DESC
         LIMIT 1) AS posted_at
      FROM posts root
      WHERE root.id = ${input.rootId}`,
  )
  return rows[0] ?? { posted_at: null, own_post: false }
}

async function findPreviousReview(
  query: TransactionQuery,
  {
    authorId,
    postId,
    minId,
    addedRatingTopicId,
  }: {
    authorId: string
    postId: string
    minId: string
    addedRatingTopicId: string | null
  },
): Promise<Date | null> {
  const { rows } = await query<{ created_at: Date }>(
    sql`/* createPost.cooldownReview */
      SELECT p.created_at
      FROM posts p
      WHERE p.created_by_id = ${authorId}
        AND p.post_type = 'review'
        AND p.id >= ${minId}
        AND p.id <> ${postId}
        AND EXISTS (
          SELECT 1
          FROM post_review_topic_ratings prior
          JOIN post_review_topic_ratings incoming ON incoming.topic_id = prior.topic_id
          WHERE prior.post_id = p.id AND incoming.post_id = ${postId}
            AND (${addedRatingTopicId}::uuid IS NULL OR incoming.topic_id = ${addedRatingTopicId})
        )
      ORDER BY p.id DESC
      LIMIT 1`,
  )
  return rows[0]?.created_at ?? null
}
