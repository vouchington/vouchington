import type { TransactionQuery } from '@data-stores/psql'
import { POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { getPostTypeGapSeconds, rateLimitConfig } from '@services/user-rate-limits/config'
import { computeTrustTier } from '@services/user-rate-limits/trust-tier'
import type { PrivateUser } from '@services/users/types'
import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'
import type { CreatePostDefaults } from './validation.mts'

type CooldownInput = {
  postId: string
  postType: CreatePostDefaults['postType']
  rootId: string | null
  query: TransactionQuery
}

export async function assertPostCreationCooldown(
  creator: PrivateUser,
  membershipPlan: ContributionLimitMembershipPlan,
  input: CooldownInput,
): Promise<void> {
  if (rateLimitConfig.getFields().post_type_cooldowns_enabled !== true) return
  const { postId, postType, rootId, query } = input
  if (
    postType !== 'comment' &&
    postType !== 'review' &&
    postType !== 'discussion' &&
    postType !== 'experience'
  )
    return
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
      postedAt = await findPreviousReview(query, creator.id, postId, cooldownMinId(now, gapSeconds))
      break
    case 'discussion':
    case 'experience':
      gapSeconds = getPostTypeGapSeconds(postType, tier)
      postedAt = await findPreviousTaggedPost(
        query,
        creator.id,
        postId,
        postType,
        cooldownMinId(now, gapSeconds),
      )
      break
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
  authorId: string,
  postId: string,
  minId: string,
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
        )
      ORDER BY p.id DESC
      LIMIT 1`,
  )
  return rows[0]?.created_at ?? null
}

async function findPreviousTaggedPost(
  query: TransactionQuery,
  authorId: string,
  postId: string,
  postType: 'discussion' | 'experience',
  minId: string,
): Promise<Date | null> {
  // Until experiences can name a household member, the author is the sole possible subject.
  const { rows } = await query<{ created_at: Date }>(
    sql`/* createPost.cooldownTaggedPost */
      WITH incoming_topics AS (
        SELECT topic_id FROM post_explicit_topic_categories WHERE post_id = ${postId}
        UNION
        SELECT topic_id FROM post_experience_topics WHERE post_id = ${postId}
        UNION
        SELECT alias.topic_id
        FROM post_topic_alias_sources source
        JOIN topic_aliases alias ON alias.id = source.topic_alias_id
        WHERE source.post_id = ${postId} AND alias.topic_id IS NOT NULL
      )
      SELECT p.created_at
      FROM posts p
      WHERE p.created_by_id = ${authorId}
        AND p.post_type = ${postType}
        AND p.id >= ${minId}
        AND p.id <> ${postId}
        AND EXISTS (
          SELECT 1 FROM incoming_topics incoming
          WHERE EXISTS (
            SELECT 1 FROM post_explicit_topic_categories prior
            WHERE prior.post_id = p.id AND prior.topic_id = incoming.topic_id
          ) OR EXISTS (
            SELECT 1 FROM post_experience_topics prior
            WHERE prior.post_id = p.id AND prior.topic_id = incoming.topic_id
          ) OR EXISTS (
            SELECT 1 FROM post_topic_alias_sources source
            JOIN topic_aliases alias ON alias.id = source.topic_alias_id
            WHERE source.post_id = p.id
              AND source.contributor_user_id = ${authorId}
              AND alias.topic_id = incoming.topic_id
          )
        )
      ORDER BY p.id DESC
      LIMIT 1`,
  )
  return rows[0]?.created_at ?? null
}
