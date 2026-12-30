import { read, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { listProfileLinksByUserIds } from '../profile-links-list.mts'
import type { ProfileLink } from '../profile-links-types.mts'
import { buildReviewMap } from './shared.mts'
import type { LandingPageCandidateReview } from './types.mts'

export async function getLandingPageProfileLinksByIds(
  userId: string,
  ids: string[],
  query?: QueryExecutor,
): Promise<Map<string, ProfileLink>> {
  if (ids.length === 0) return new Map()
  // A user's links are capped, so read them all and keep the image rule in one place.
  const wanted = new Set(ids)
  const links = await listProfileLinksByUserIds([userId], query)
  return new Map(links.flatMap(link => (wanted.has(link.id) ? [[link.id, link]] : [])))
}
export async function getLandingPageReviewsByIds(
  userId: string,
  ids: string[],
  publicOnly: boolean,
  executor?: QueryExecutor,
): Promise<Map<string, LandingPageCandidateReview>> {
  if (ids.length === 0) return new Map()
  // Choose the submitted ids before owner filtering so generic plans cannot scan an author's history.
  const query = sql`/* getReviewsByIds */
    WITH selected_posts AS MATERIALIZED (
      SELECT p.id, p.title, p.declared_language, p.lingua_rs_detected_language, p.markdown,
        p.created_at, p.created_by_id, p.post_type, p.deleted_at
      FROM posts p
      WHERE p.id = ANY(${ids}::uuid[])
  `
  if (publicOnly) {
    query.append(sql`
      AND EXISTS (
        SELECT 1
        FROM view_public_post_eligibility eligibility
        WHERE eligibility.post_id = p.id
      )`)
  }
  query.append(sql`
    )
    SELECT
      p.id,
      p.title,
      p.declared_language,
      p.lingua_rs_detected_language,
      (
        SELECT slug
        FROM post_slugs
        WHERE post_id = p.id
        ORDER BY id DESC
        LIMIT 1
      ) AS slug,
      p.markdown,
      p.created_at,
      prtr.topic_id,
      prtr.rating,
      prtr.order_index,
      t.name AS topic_name,
      t.slug AS topic_slug
    FROM selected_posts p
    LEFT JOIN post_review_topic_ratings prtr ON prtr.post_id = p.id
    LEFT JOIN topics t ON t.id = prtr.topic_id AND t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL
    WHERE p.created_by_id = ${userId}
      AND p.post_type = 'review'
      AND p.deleted_at IS NULL
    ORDER BY p.id DESC, prtr.order_index ASC`)
  const { rows } = await read(query, { query: executor })
  return buildReviewMap(rows)
}
