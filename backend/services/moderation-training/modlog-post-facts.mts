import { read, type QueryOptions } from '@data-stores/psql'
import type { PostType } from '@voucha/types/entities/post'
import sql from 'sql-template-strings'
import { blockedAsSexualMinorsSql } from '@modules/feed-query-builders/post-publication-sexual-minors'
import { reversibleClearanceSql } from './automod-reinstate-guards.mts'
import { modlogPostSignalsSql } from './modlog-post-signals.mts'

export type ModlogPostFacts = {
  id: string
  post_type: PostType
  /** `unavailable`: staff or a sexual_minors rejection withdrew it and this viewer cannot open it. */
  title_state: 'shown' | 'deleted' | 'unavailable'
  title: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
  /** The post access check's answer for this viewer. The route fields below are null without it. */
  can_open: boolean
  slug: string | null
  root_post_id: string | null
  root_post_type: PostType | null
  root_slug: string | null
  /** The automod action the feedback endpoint can reinstate now, or null. */
  reinstate_source_key: string | null
}

/**
 * The posts named by one page of a community's moderation history, in one read.
 *
 * `reinstate_source_key` names an unreviewed automod signal on the current content that passes the
 * shared reinstate guards, offered only when nothing else would keep the post withdrawn after it.
 * It is withheld after someone kept a signal, for a community removal together with a platform one,
 * for a rule removal while the platform holds the post, and for a platform signal while the
 * community has the post removed or rejected. A post removed or held before its approval returns to
 * the approval queue. With several platform agent flags it is still offered, and each use before
 * the last only records a label.
 *
 * An `openai_omni` or `spam_detection` flag also withholds it. Their source keys are longer than
 * the router's path parameter limit, so the feedback endpoint answers 404 for them.
 */
export async function listModlogPostFacts(
  input: {
    communityId: string
    postIds: string[]
    /** The posts of `postIds` that `canViewPostsBatch` allows this viewer to open. */
    openablePostIds: string[]
    viewerCanReinstate: boolean
  },
  options: QueryOptions = {},
): Promise<ModlogPostFacts[]> {
  const { communityId, viewerCanReinstate } = input
  if (input.postIds.length === 0) return []

  // `facts` computes each post's signals once; the outer select only reads them. Its LIMIT keeps the
  // planner from inlining it and repeating the signal reads at every use.
  const query = sql`/* listModlogPostFacts */
    WITH facts AS (
      SELECT post.id AS post_id,
        post.id = ANY(${input.openablePostIds}::uuid[]) AS can_open,
        COALESCE(review.platform_override_action IN ('reject', 'unpublish'), FALSE)
          OR (
            post.clearance_is_platform_override
            AND (post.rejected_at IS NOT NULL OR post.in_review_at IS NOT NULL)
          )
          OR `
    .append(blockedAsSexualMinorsSql('post'))
    .append(sql` AS is_protected,
        `)
    .append(modlogPostSignalsSql(communityId))
    .append(sql` AS signals
      FROM posts post
      LEFT JOIN community_post_reviews review
        ON review.post_id = post.id AND review.community_id = ${communityId}
      WHERE post.id = ANY(${input.postIds}::uuid[])
        AND (post.community_id = ${communityId} OR review.post_id IS NOT NULL)
      LIMIT ${input.postIds.length}
    )
    SELECT
      post.id,
      post.post_type,
      CASE WHEN post.deleted_at IS NOT NULL THEN 'deleted'
        WHEN NOT facts.can_open AND facts.is_protected THEN 'unavailable'
        ELSE 'shown' END AS title_state,
      CASE WHEN post.deleted_at IS NULL AND (facts.can_open OR NOT facts.is_protected)
        THEN NULLIF(BTRIM(post.title), '') END AS title,
      CASE WHEN post.deleted_at IS NULL AND (facts.can_open OR NOT facts.is_protected)
        THEN post.declared_language END AS declared_language,
      CASE WHEN post.deleted_at IS NULL AND (facts.can_open OR NOT facts.is_protected)
        THEN post.lingua_rs_detected_language END AS lingua_rs_detected_language,
      facts.can_open,
      CASE WHEN facts.can_open THEN (
        SELECT slug FROM post_slugs WHERE post_id = post.id ORDER BY id DESC LIMIT 1
      ) END AS slug,
      CASE WHEN facts.can_open THEN post.root_post_id END AS root_post_id,
      CASE WHEN facts.can_open AND post.root_post_id IS NOT NULL
        THEN access_post.post_type END AS root_post_type,
      CASE WHEN facts.can_open AND post.root_post_id IS NOT NULL THEN (
        SELECT slug FROM post_slugs WHERE post_id = access_post.id ORDER BY id DESC LIMIT 1
      ) END AS root_slug,
      CASE WHEN ${viewerCanReinstate}
          AND post.deleted_at IS NULL
          AND NOT (facts.signals->>'is_kept')::boolean
          AND NOT (facts.signals->>'has_platform_classifier')::boolean
          AND NOT (
            (facts.signals->>'has_community')::boolean AND (facts.signals->>'has_platform')::boolean
          )
          AND CASE WHEN (facts.signals->>'has_community')::boolean
            THEN review.platform_override_at IS NULL
              AND post.rejected_at IS NULL
              AND post.in_review_at IS NULL
              AND NOT `)
    .append(blockedAsSexualMinorsSql('post'))
    .append(sql`
            ELSE review.unpublished_at IS NULL
              AND review.rejected_at IS NULL
              AND EXISTS (SELECT 1 WHERE TRUE `)
    .append(reversibleClearanceSql()).append(sql`)
          END
        THEN facts.signals->>'source_key' END AS reinstate_source_key
    FROM facts
    JOIN posts post ON post.id = facts.post_id
    JOIN posts access_post ON access_post.id = COALESCE(post.root_post_id, post.id)
    LEFT JOIN community_post_reviews review
      ON review.post_id = post.id AND review.community_id = ${communityId}
  `)
  const { rows } = await read<ModlogPostFacts>(query, options)
  return rows
}
