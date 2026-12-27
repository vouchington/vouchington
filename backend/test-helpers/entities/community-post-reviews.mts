import { read, write, type QueryOptions } from '@data-stores/psql'
import { getMinUUIDv7ForParentHistory } from '@modules/utils/ids'
import sql from 'sql-template-strings'

type InsertTestCommunityPostReviewOptions = {
  communityId: string
  postId: string
  submittedById?: string
  approvedAt?: Date
}

export async function insertTestCommunityPostReview(
  options: InsertTestCommunityPostReviewOptions,
  queryOptions?: QueryOptions,
): Promise<void> {
  const approvedAt = (options.approvedAt ?? new Date()).toISOString()
  await write(
    sql`/* insertTestCommunityPostReview */
    INSERT INTO community_post_reviews (community_id, post_id, submitted_by_id, reviewed_at, approved_at)
    VALUES (${options.communityId}, ${options.postId}, ${options.submittedById ?? null}, ${approvedAt}::timestamptz, ${approvedAt}::timestamptz)
    ON CONFLICT (post_id) DO NOTHING
    `,
    queryOptions,
  )
}

export async function updateTestCommunityPostReviewState(
  options: {
    communityId: string
    postId: string
    approvedAt?: Date | null
    rejectedAt?: Date | null
    unpublishedAt?: Date | null
    rejectionReason?: string | null
    reviewedContentSha256?: Buffer
  },
  queryOptions?: QueryOptions,
): Promise<void> {
  await write(
    sql`/* updateTestCommunityPostReviewState */
    UPDATE community_post_reviews
    SET approved_at = CASE
          WHEN ${options.approvedAt !== undefined} THEN ${options.approvedAt === undefined ? null : options.approvedAt}::timestamptz
          ELSE approved_at
        END,
        rejected_at = CASE
          WHEN ${options.rejectedAt !== undefined} THEN ${options.rejectedAt === undefined ? null : options.rejectedAt}::timestamptz
          ELSE rejected_at
        END,
        unpublished_at = CASE
          WHEN ${options.unpublishedAt !== undefined} THEN ${options.unpublishedAt === undefined ? null : options.unpublishedAt}::timestamptz
          ELSE unpublished_at
        END,
        rejection_reason = CASE
          WHEN ${options.rejectionReason !== undefined} THEN ${options.rejectionReason === undefined ? null : options.rejectionReason}
          ELSE rejection_reason
        END,
        reviewed_at = CASE
          WHEN ${options.approvedAt !== undefined && options.approvedAt !== null} THEN ${options.approvedAt === undefined ? null : options.approvedAt}::timestamptz
          WHEN ${options.rejectedAt !== undefined && options.rejectedAt !== null} THEN ${options.rejectedAt === undefined ? null : options.rejectedAt}::timestamptz
          ELSE reviewed_at
        END,
        reviewed_content_sha256 = COALESCE(${options.reviewedContentSha256 ?? null}::bytea, reviewed_content_sha256)
    WHERE community_id = ${options.communityId}
      AND post_id = ${options.postId}
    `,
    queryOptions,
  )
}

export async function insertTestPendingCommunityPostReview(
  options: { communityId: string; postId: string; submittedById?: string },
  queryOptions?: QueryOptions,
): Promise<void> {
  await write(
    sql`/* insertTestPendingCommunityPostReview */
    INSERT INTO community_post_reviews (community_id, post_id, submitted_by_id)
    VALUES (${options.communityId}, ${options.postId}, ${options.submittedById ?? null})
    ON CONFLICT (post_id) DO NOTHING
    `,
    queryOptions,
  )
}

export async function insertTestCommunityReviewChange(options: {
  communityId: string
  postId: string
  changedById: string | null
}): Promise<string | null> {
  const { rows } = await write<{ post_author_user_id: string | null }>(sql`
    /* insertTestCommunityReviewChange */
    INSERT INTO community_post_review_changes
      (community_id, post_id, changed_by_id, change_type, is_platform_override)
    VALUES (${options.communityId}, ${options.postId}, ${options.changedById}, 'approve', FALSE)
    RETURNING post_author_user_id
  `)
  return rows[0]!.post_author_user_id
}

/**
 * Records an automod flag on the post's review row for the post's current content digest, the
 * way the community classifier's hold and unpublish effects do. Change the digest
 * afterwards with `setPostLLMModerationContentSha256` to simulate an edit.
 */
export async function setTestCommunityPostReviewAutomodFlag(options: {
  postId: string
  action: 'approve' | 'hold' | 'unpublish'
  ruleId?: string
  flaggedAt?: Date
}): Promise<void> {
  await write(
    sql`/* setTestCommunityPostReviewAutomodFlag */
    UPDATE community_post_reviews cpr
    SET automod_action = ${options.action}::community_automod_actions,
        automod_community_agent_prompt_id = ${options.ruleId ?? null},
        automod_flagged_at = ${(options.flaggedAt ?? new Date()).toISOString()}::timestamptz,
        automod_flagged_content_sha256 = p.llm_moderation_content_sha256
    FROM posts p
    WHERE p.id = cpr.post_id
      AND cpr.post_id = ${options.postId}
    `,
  )
}

export async function getCommunityPostReviewAutomodState(postId: string): Promise<
  | {
      automod_action: 'approve' | 'hold' | 'unpublish' | null
      automod_community_agent_prompt_id: string | null
      automod_flagged_content_sha256: Buffer | null
    }
  | undefined
> {
  const { rows } = await read(
    sql`/* getCommunityPostReviewAutomodState */
    SELECT automod_action, automod_community_agent_prompt_id, automod_flagged_content_sha256
    FROM community_post_reviews
    WHERE post_id = ${postId}
    LIMIT 1
    `,
  )
  return rows[0] as
    | {
        automod_action: 'approve' | 'hold' | 'unpublish' | null
        automod_community_agent_prompt_id: string | null
        automod_flagged_content_sha256: Buffer | null
      }
    | undefined
}

export async function getCommunityPostReviewStatus(
  communityId: string,
  postId: string,
): Promise<
  | { approved_at: Date | null; unpublished_at: Date | null; unpublished_by_id: string | null }
  | undefined
> {
  const { rows } = await read(
    sql`/* getCommunityPostReviewStatus */
    SELECT approved_at, unpublished_at, unpublished_by_id
    FROM community_post_reviews
    WHERE community_id = ${communityId} AND post_id = ${postId}
    LIMIT 1
    `,
  )
  return rows[0] as
    | { approved_at: Date | null; unpublished_at: Date | null; unpublished_by_id: string | null }
    | undefined
}

type TestPublicationReviewChange = {
  id: string
  community_id: string
  post_id: string
  actor_user_id: string | null
  action: 'approve' | 'reject' | 'unpublish' | 'restore' | 'hold'
  is_platform_override: boolean
  reason_code: string | null
  private_note: string | null
  created_at: Date
}

export async function getTestPublicationReviewChanges(
  communityId: string,
  postId: string,
): Promise<TestPublicationReviewChange[]> {
  const minHistoryId = getMinUUIDv7ForParentHistory(postId)
  const { rows } = await read(
    sql`/* getTestPublicationReviewChanges */
      SELECT id, community_id, post_id, changed_by_id AS actor_user_id, change_type AS action,
        is_platform_override, reason_code, private_note, created_at
      FROM community_post_review_changes
      WHERE community_id = ${communityId}
        AND post_id = ${postId}
        AND id >= ${minHistoryId}::uuid
      ORDER BY id ASC`,
  )
  return rows as TestPublicationReviewChange[]
}
