import type { TransactionQuery } from '@data-stores/psql'
import { POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { getPostTypeGapSeconds, isCooldownPostType } from '@services/user-rate-limits/config'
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

function selectAuthoredTopics(postId: string, authorId: string) {
  return sql`
    SELECT topic_id FROM post_explicit_topic_categories WHERE post_id = ${postId}
    UNION ALL
    SELECT topic_id FROM post_experience_topics WHERE post_id = ${postId}
    UNION ALL
    SELECT alias.topic_id
    FROM post_topic_alias_sources source
    JOIN topic_aliases alias ON alias.id = source.topic_alias_id
    WHERE source.post_id = ${postId}
      AND source.contributor_user_id = ${authorId}
      AND alias.topic_id IS NOT NULL`
}

export async function preparePostEditCooldown(
  query: TransactionQuery,
  post: { id: string; post_type: CooldownInput['postType']; created_by_id: string | null },
  topicsMayChange: boolean,
): Promise<CooldownInput | undefined> {
  const authorId = post.created_by_id
  if (!topicsMayChange || !authorId) return undefined
  const { rows } = await query<{ topic_id: string }>(
    sql`/* updatePost.cooldownPreviousTopics */ `.append(selectAuthoredTopics(post.id, authorId)),
  )
  return {
    authorId,
    postId: post.id,
    postType: post.post_type,
    rootId: null,
    query,
    previousTopicIds: rows.map(row => row.topic_id),
  }
}

// Match the candidate post p against an incoming topic.
function hasAuthoredTopic() {
  return sql`(
    EXISTS (
      SELECT 1 FROM post_explicit_topic_categories prior
      WHERE prior.post_id = p.id AND prior.topic_id = incoming.topic_id
    ) OR EXISTS (
      SELECT 1 FROM post_experience_topics prior
      WHERE prior.post_id = p.id AND prior.topic_id = incoming.topic_id
    ) OR EXISTS (
      SELECT 1 FROM post_topic_alias_sources source
      JOIN topic_aliases alias ON alias.id = source.topic_alias_id
      WHERE source.post_id = p.id
        AND source.contributor_user_id = p.created_by_id
        AND alias.topic_id = incoming.topic_id
    )
  )`
}

async function findPreviousDiscussion(
  query: TransactionQuery,
  {
    authorId,
    postId,
    minId,
    previousTopicIds,
  }: {
    authorId: string
    postId: string
    minId: string
    previousTopicIds: string[]
  },
): Promise<Date | null> {
  const { rows } = await query<{ created_at: Date }>(
    sql`/* createPost.cooldownDiscussion */
      WITH authored_topics AS (`
      .append(selectAuthoredTopics(postId, authorId))
      .append(sql`
      ), incoming_topics AS (
        SELECT topic_id FROM authored_topics WHERE topic_id <> ALL(${previousTopicIds}::uuid[])
      )
      SELECT p.created_at
      FROM posts p
      WHERE p.created_by_id = ${authorId}
        AND p.post_type = 'discussion'
        AND p.id >= ${minId}
        AND p.id <> ${postId}
        AND EXISTS (
          SELECT 1 FROM incoming_topics incoming WHERE `)
      .append(hasAuthoredTopic()).append(sql`
        )
      ORDER BY p.id DESC
      LIMIT 1`),
  )
  return rows[0]?.created_at ?? null
}

async function findExperienceCooldown(
  query: TransactionQuery,
  {
    postId,
    authorId,
    previousTopicIds,
    weeklyGap,
    followUpGap,
    minId,
  }: {
    postId: string
    authorId: string
    previousTopicIds: string[]
    weeklyGap: number
    followUpGap: number
    minId: string
  },
) {
  const { rows } = await query<{ created_at: Date; gap_seconds: number }>(
    sql`/* createPost.cooldownExperience */
      WITH authored_topics AS (`
      .append(selectAuthoredTopics(postId, authorId))
      .append(sql`
      ), incoming_topics AS (
        SELECT topic_id FROM authored_topics WHERE topic_id <> ALL(${previousTopicIds}::uuid[])
      ),
      incoming_experience AS (
        SELECT e.subject_individual_id, p.experience_series_id
        FROM experiences e JOIN posts p ON p.id = e.post_id
        WHERE e.post_id = ${postId} AND p.id = ${postId}
      ),
      series_topics AS (
        SELECT incoming.topic_id, report.subject_individual_id,
          report.experience_series_id <> ${postId} AND EXISTS (
            SELECT 1 FROM posts p
            WHERE p.experience_series_id = report.experience_series_id
              AND p.id <> ${postId}
              AND `)
      .append(hasAuthoredTopic())
      .append(sql`
          ) AS applies_follow_up_gap
        FROM incoming_topics incoming CROSS JOIN incoming_experience report
      ),
      topic_gaps AS (
        SELECT topic_id, subject_individual_id, applies_follow_up_gap,
          CASE WHEN applies_follow_up_gap
            THEN ${followUpGap}::int ELSE ${weeklyGap}::int END AS gap_seconds
        FROM series_topics
      )
      SELECT latest.created_at, incoming.gap_seconds
      FROM topic_gaps incoming
      CROSS JOIN LATERAL (
        SELECT p.created_at
        FROM experiences prior JOIN posts p ON p.id = prior.post_id
        WHERE prior.subject_individual_id = incoming.subject_individual_id
          AND prior.post_id >= ${minId} AND p.id >= ${minId}
          AND prior.post_id <> ${postId}
          AND (incoming.applies_follow_up_gap IS NOT TRUE OR p.created_by_id = ${authorId})
          AND `)
      .append(hasAuthoredTopic()).append(sql`
        ORDER BY prior.post_id DESC
        LIMIT 1
      ) latest
      ORDER BY latest.created_at + make_interval(secs => incoming.gap_seconds) DESC
      LIMIT 1`),
  )
  return rows[0]
}
