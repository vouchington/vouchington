import { read } from '@data-stores/psql'
import { postFromView, type PostViewRow } from '@data-stores/psql/post-view-row'
import type { QueryOptions } from '@data-stores/psql/types'
import type { PageInfo } from '@voucha/types/pagination'
import type { Post } from '@voucha/types/entities/post'
import type { CommunityPostReview } from '../types.mts'
import sql from 'sql-template-strings'
import { buildPageInfo, decodeScopedPreciseTimestampCursor } from '@modules/pagination'
import { resolveCommunityIdCursorPage } from '../id-cursor-page.mts'
import type { CommunityAutomodHold } from './automod-hold.mts'

/** A pending post with what its approval queue entry shows and what approving it sends back. */
export type PendingCommunityPost = Post & {
  is_flagged_by_openai_omni_moderation: boolean | null
  escalated_at: Date | null
  review_version: string
  automod_hold: CommunityAutomodHold | null
}

/** The `automod_hold` column, SQL over a `community_post_reviews` row aliased `cpr`. */
export const AUTOMOD_HOLD_COLUMN = `CASE WHEN cpr.automod_action = 'hold' THEN jsonb_build_object(
      'rule_id', cpr.automod_community_agent_prompt_id,
      'rule_text', (
        SELECT LEFT(hold_rule.prompt, 200) FROM agent_prompts hold_rule
        WHERE hold_rule.id = cpr.automod_community_agent_prompt_id
      )
    ) END AS automod_hold`

/**
 * The version of a post's content, as SQL over a `posts` row with the given alias: its moderation
 * content digest and, for a link post, the link. Post creation returns it and Automod decides by
 * it; moderators are shown and decide by `moderatorReviewVersionSql`. Opaque to clients.
 * Reuse the stored digest. With sha256 in the select list, postgres-bounded-statements
 * overlooks the page LIMIT (https://github.com/jongleberry/no-mistakes/issues/10342).
 */
export function reviewVersionSql(
  alias: 'post' | 'posts' | 'live_post' | 'rp' | 'target_post',
): string {
  return `encode(${alias}.llm_moderation_content_sha256, 'hex') ||
    COALESCE(':' || ${alias}.url_id::text, '')`
}

/**
 * The `review_version` a moderator decides a review by: the post's version, marked while Automod
 * holds it. An approval followed by a hold makes the review wait again, and rejecting it then
 * removes the post. The text can match the one shown, so the hold is part of the version.
 */
export function moderatorReviewVersionSql(
  postAlias: 'post' | 'live_post' | 'rp' | 'target_post',
  reviewAlias: 'cpr' | 'cpr_pending' | 'community_post_reviews',
): string {
  return `${reviewVersionSql(postAlias)} ||
    CASE WHEN ${reviewAlias}.automod_action = 'hold' THEN ':held' ELSE '' END`
}

/** A community rejection leaves a reason the author can read. A hold is removed instead,
 * and a platform rejection prevents the author from opening the post. */
export function rejectionReasonVisibleSql(
  post: 'rp' | 'target_post',
  review: 'cpr' | 'cpr_pending',
): string {
  return `(${review}.post_id IS NOT NULL
    AND ${review}.automod_action IS DISTINCT FROM 'hold'
    AND ${review}.platform_override_at IS NULL
    AND ${post}.rejected_at IS NULL
    AND ${post}.created_by_id IS NOT NULL)`
}

/** Posts waiting for approval, the latest to enter the queue first. */
export async function searchPendingPosts(
  communityId: string,
  options?: QueryOptions & {
    limit?: number
    after?: string
  },
): Promise<{ results: PendingCommunityPost[]; page_info: PageInfo }> {
  const { limit } = resolveCommunityIdCursorPage({ limit: options?.limit })
  const scope = `community:${communityId}:pending-posts`
  const after = options?.after
    ? decodeScopedPreciseTimestampCursor(options.after, scope, 'Invalid cursor format')
    : undefined

  const query = sql`/* searchPendingPosts */
    SELECT hydrated.*, cpr.escalated_at,
      to_char(cpr.queued_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        AS cursor_queued_at,
      `
    .append(moderatorReviewVersionSql('live_post', 'cpr'))
    .append(sql` AS review_version,
      `)
    .append(AUTOMOD_HOLD_COLUMN).append(sql`
    FROM community_post_reviews cpr
    -- One keyed row per review. A plain join makes the planner expect almost no matches, and then
    -- it reads and sorts the whole backlog instead of walking one page of it.
    INNER JOIN LATERAL (
      SELECT post.id, post.llm_moderation_content_sha256, post.url_id
      FROM posts post
      WHERE post.id = cpr.post_id
        AND post.community_id = ${communityId}
        AND post.deleted_at IS NULL
      LIMIT 1
    ) live_post ON true
    INNER JOIN view_posts hydrated ON hydrated.id = live_post.id
    WHERE cpr.community_id = ${communityId}
      AND cpr.approved_at IS NULL
      AND cpr.rejected_at IS NULL
      AND cpr.unpublished_at IS NULL
  `)
  if (after) {
    query.append(
      sql` AND (cpr.queued_at, cpr.post_id) < (${after.timestamp}::timestamptz, ${after.id}::uuid)`,
    )
  }
  query.append(sql` ORDER BY cpr.queued_at DESC, cpr.post_id DESC LIMIT ${limit + 1}`)

  const { rows } = await read<
    PostViewRow &
      Pick<
        PendingCommunityPost,
        'is_flagged_by_openai_omni_moderation' | 'escalated_at' | 'review_version' | 'automod_hold'
      > & {
        cursor_queued_at: string
      }
  >(query, options)
  const pageRows = rows.slice(0, limit)
  const page_info = buildPageInfo(pageRows, {
    hasNextPage: rows.length > limit,
    getCursor: row => ({ timestamp: row.cursor_queued_at, id: row.id as string, scope }),
  })
  // The routes return these rows as the posts, not cached ones: the text a moderator reads and the
  // version they approve it by come from one statement.
  const results: PendingCommunityPost[] = pageRows.map(
    ({ cursor_queued_at: _, is_flagged_by_openai_omni_moderation, ...row }) => ({
      ...postFromView(row),
      is_flagged_by_openai_omni_moderation,
    }),
  )

  return { results, page_info }
}

export async function getCommunityPostReview(
  communityId: string,
  postId: string,
): Promise<CommunityPostReview | null> {
  const { rows } = await read(sql`/* getCommunityPostReview */
    SELECT community_id, post_id, submitted_by_id, created_at, reviewed_at, reviewed_by_id,
      approved_at, rejected_at, rejection_reason, unpublished_at, unpublished_by_id,
      platform_override_at, platform_override_by_id, platform_override_action,
      platform_override_reason_code, platform_override_private_note, automod_action,
      automod_flagged_at, automod_flagged_content_sha256
    FROM community_post_reviews
    WHERE community_id = ${communityId}
      AND post_id = ${postId}
    LIMIT 1
  `)
  return (rows[0] as CommunityPostReview) ?? null
}
