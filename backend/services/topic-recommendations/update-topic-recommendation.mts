import { assertDelegatedPostActorActive } from '@services/posts/authorization'
import type { PrivateUser } from '@voucha/types/entities/user'
import onError from '@modules/on-error'
import { currentUserCanEditTopicRecommendation } from './authorization.mts'
import type { TopicRecommendationPost, UpdateTopicRecommendationInput } from './types.mts'
import { assertValidTopicRecommendationInput } from './shared.mts'
import assert from 'http-assert'
import { getPostByAny } from '@services/posts'
import { beginTransaction, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { enqueueOnPostUpdated } from '@queues/entity-listeners/enqueues'
import {
  materializeTopicRecommendationInput,
  replaceTopicRecommendationHostnames,
  type MaterializedTopicRecommendationInput,
} from './materialize-topic-recommendation.mts'
import { replaceTopicRecommendationLandingPageUrls } from './replace-landing-page-urls.mts'
import { recordPostPublicationChange } from '@services/post-publication'
import { invalidate } from '@services/entity-cache/invalidate'
import { lockTopicRecommendationForMutation } from './get-locked-topic-recommendation-approval.mts'

export async function updateTopicRecommendation(
  currentUser: PrivateUser,
  recommendation: TopicRecommendationPost,
  changes: UpdateTopicRecommendationInput,
  context: { delegated?: boolean } = {},
): Promise<TopicRecommendationPost> {
  try {
    assert(currentUserCanEditTopicRecommendation(currentUser, recommendation), 403, 'Forbidden')
    assert(
      recommendation.topic_recommendation.status === 'pending',
      422,
      'Recommendation is no longer editable',
    )
    assertValidTopicRecommendationInput(changes, 'patch')

    await using query = await beginTransaction()
    if (context.delegated) await assertDelegatedPostActorActive(currentUser.id, { query })
    const options = { query }
    await lockTopicRecommendationForMutation(query, recommendation.id)
    const lockedRecommendationQuery = await query(sql`/* updateTopicRecommendation */
        SELECT reviewed_at
          , topic_title
          , topic_slug
          , topic_markdown
          , aliases
          , hostname_id
          , primary_hostname.hostname AS topic_hostname
          , topic_type
          , (SELECT url FROM urls WHERE id = post_topic_recommendations.example_referral_url_id) AS example_referral_link,
          COALESCE((SELECT ARRAY_AGG(urls.url ORDER BY submitted.sort_order)
            FROM post_topic_recommendation_landing_page_urls submitted
            JOIN urls ON urls.id = submitted.url_id
            WHERE submitted.post_id = post_topic_recommendations.post_id), '{}'::TEXT[]) AS landing_page_urls
          , COALESCE((
              SELECT ARRAY_AGG(vuh.hostname ORDER BY vuh.hostname)
              FROM post_topic_recommendation_hostnames ptrh
              JOIN view_url_hostnames vuh ON vuh.id = ptrh.hostname_id
              WHERE ptrh.post_id = post_topic_recommendations.post_id
            ), '{}') AS hostnames
          , posts.title
          , posts.markdown
        FROM post_topic_recommendations
        JOIN posts ON posts.id = post_topic_recommendations.post_id
        LEFT JOIN view_url_hostnames primary_hostname
          ON primary_hostname.id = post_topic_recommendations.hostname_id
        WHERE post_topic_recommendations.post_id = ${recommendation.id}
      `)
    const lockedRecommendation = lockedRecommendationQuery.rows[0]
    assert(lockedRecommendation?.reviewed_at === null, 422, 'Recommendation is no longer editable')

    // ast-grep-ignore: no-three-sequential-awaits -- Materialized recommendation values feed the extension write in this transaction.
    const materialized = await materializeTopicRecommendationInput(
      currentUser.id,
      {
        title: changes.title ?? (lockedRecommendation.title as string),
        markdown: changes.markdown ?? (lockedRecommendation.markdown as string),
        topic_title: changes.topic_title ?? (lockedRecommendation.topic_title as string),
        topic_slug: changes.topic_slug ?? (lockedRecommendation.topic_slug as string),
        topic_markdown:
          changes.topic_markdown ??
          (lockedRecommendation.topic_markdown as string | null) ??
          undefined,
        topic_hostname:
          changes.topic_hostname !== undefined
            ? changes.topic_hostname
            : ((lockedRecommendation.topic_hostname as string | null) ?? undefined),
        topic_hostnames:
          changes.topic_hostnames ??
          (lockedRecommendation.hostnames as string[] | null) ??
          undefined,
        topic_aliases:
          changes.topic_aliases ?? (lockedRecommendation.aliases as string[] | null) ?? undefined,
        topic_type:
          changes.topic_type ??
          (lockedRecommendation.topic_type as 'topic' | 'referral_program' | 'card' | null) ??
          undefined,
        example_referral_link:
          changes.example_referral_link !== undefined
            ? changes.example_referral_link
            : ((lockedRecommendation.example_referral_link as string | null) ?? undefined),
        landing_page_urls:
          changes.landing_page_urls ??
          (lockedRecommendation.landing_page_urls as string[] | null) ??
          undefined,
      },
      options,
    )

    const extensionResult = await writeTopicRecommendationUpdate(
      currentUser.id,
      recommendation.id,
      materialized,
      options,
    )
    assert(extensionResult === 1, 422, 'Recommendation is no longer editable')

    // ast-grep-ignore: no-three-sequential-awaits -- finish landing-page URL and hostname replacement before publication capture; reload after capture so the returned recommendation includes all transaction changes
    await replaceTopicRecommendationLandingPageUrls(
      recommendation.id,
      materialized.landing_page_url_ids,
      options,
    )
    await replaceTopicRecommendationHostnames(recommendation.id, materialized.hostname_ids, options)
    await recordPostPublicationChange(query, {
      scope: { type: 'post', postId: recommendation.id },
      reason: 'post_updated',
    })

    const reloaded = await getPostByAny(recommendation.id, options)
    assert(
      reloaded?.post_type === 'topic_recommendation' && reloaded.topic_recommendation,
      500,
      'Failed to reload updated recommendation',
    )
    const updated = reloaded as TopicRecommendationPost
    await query.commit()

    await invalidate.posts(recommendation.id)
    void enqueueOnPostUpdated(recommendation.id)
    return updated
  } catch (err) {
    const localErr = err instanceof Error ? err : new Error(String(err))
    const extendedError = localErr as Error & {
      extra?: Record<string, unknown>
      tags?: Record<string, string | number | boolean>
    }
    extendedError.extra = {
      ...(extendedError.extra ?? {}),
      function: 'updateTopicRecommendation',
      recommendationId: recommendation.id,
      currentUserId: currentUser.id,
    }
    extendedError.tags = {
      ...(extendedError.tags ?? {}),
      area: 'topic-recommendations',
    }
    onError(localErr)
    throw err
  }
}

/** One write for the post and its pending recommendation. The locked SELECT stays separate. */
export async function writeTopicRecommendationUpdate(
  currentUserId: string,
  recommendationId: string,
  materialized: MaterializedTopicRecommendationInput,
  options: QueryOptions,
): Promise<number> {
  const result = await write(
    sql`/* updateTopicRecommendation */
      WITH updated_post AS (
        UPDATE posts
        SET title = ${materialized.title},
          markdown = ${materialized.markdown},
          updated_by_id = ${currentUserId},
          gemini_embedding_2_content_sha256 = ${materialized.embedding_content_sha}
        WHERE id = ${recommendationId}
        RETURNING id
      )
      UPDATE post_topic_recommendations
      SET topic_title = ${materialized.topic_title},
        topic_slug = ${materialized.topic_slug},
        topic_markdown = ${materialized.topic_markdown},
        aliases = ${materialized.topic_aliases},
        hostname_id = ${materialized.hostname_id},
        topic_type = ${materialized.topic_type ?? 'topic'},
        example_referral_url_id = ${materialized.example_referral_url_id},
        approval_error_message = NULL
      WHERE post_id = (SELECT id FROM updated_post)
        AND reviewed_at IS NULL
      RETURNING post_id
    `,
    options,
  )
  return result.rowCount ?? 0
}
