import { STORY_WINDOW_DAYS } from '@voucha/config'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import { EMBEDDING_DIMENSION, GEMINI_EMBEDDING_2_MODEL_ID } from '@services/embeddings/config'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getEvalConfig } from './config.mts'

export type Field = Parameters<typeof getEmbeddingThreshold>[0]
export type Candidate = {
  anchor: string
  target: string
  distance: number
  rank: number
  hint: boolean | null
  first_hash: Buffer
  second_hash: Buffer
}
export const model = `${GEMINI_EMBEDDING_2_MODEL_ID}:${EMBEDDING_DIMENSION}`
export const currentEmbedding =
  'gemini_embedding_2_embedding IS NOT NULL AND gemini_embedding_2_input_sha256 = gemini_embedding_2_content_sha256'

export function sampleBands(rows: Candidate[], cutoff: number, size: number, directional = false) {
  const near: Candidate[] = []
  const below: Candidate[] = []
  const above: Candidate[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (!Number.isFinite(row.distance)) continue
    const key = directional
      ? `${row.anchor}/${row.target}`
      : [row.anchor, row.target].toSorted().join('/')
    if (seen.has(key)) continue
    seen.add(key)
    if (Math.abs(row.distance - cutoff) <= 0.05) near.push(row)
    else if (row.distance < cutoff) below.push(row)
    else above.push(row)
  }
  const result: Candidate[] = []
  for (
    let i = 0;
    i < Math.max(near.length, below.length, above.length) && result.length < size;
    i++
  ) {
    for (const row of [near[2 * i], near[2 * i + 1], below[i], above[i]]) {
      if (row && result.length < size) result.push(row)
    }
  }
  return result
}

export function source(field: Field) {
  switch (field) {
    case 'story_distance':
      return {
        table: 'rss_feed_items',
        text: "data->>'title'",
        extra: ' AND story_locked_at IS NULL',
      }
    case 'topic_distance':
    case 'search_distance':
      return { table: 'topics', text: 'name', extra: ' AND merged_into_topic_id IS NULL' }
    case 'ban_evasion_similarity':
    case 'spam_similarity':
      return {
        table: 'posts',
        text: "concat_ws(' ',title,markdown)",
        extra: ` AND (root_post_id IS NULL OR root_post_id IN (SELECT id FROM posts WHERE deleted_at IS NULL))
 AND (community_id IS NULL OR community_id IN (SELECT id FROM communities WHERE deleted_at IS NULL))`,
      }
  }
}

function hint(field: Field) {
  switch (field) {
    case 'story_distance':
      return 'CASE WHEN a.story_id IS NOT NULL AND b.story_id IS NOT NULL THEN a.story_id=b.story_id END'
    case 'spam_similarity':
      // A report on one post does not establish that these posts are duplicates.
      return 'NULL::boolean'
    case 'ban_evasion_similarity':
      return `(SELECT r.resolution_action='actioned' FROM community_members m
 JOIN moderation_reports r ON r.community_id=m.community_id AND r.reported_user_id=m.user_id
 JOIN users u ON u.id=r.reporter_user_id AND u.username='ban-evasion'
 WHERE m.community_id=a.community_id AND m.user_id=a.created_by_id
 AND m.suspected_ban_evader_source_user_id=b.created_by_id AND r.resolution_action IN ('actioned','dismissed')
 ORDER BY r.id DESC LIMIT 1)`
    case 'search_distance':
    case 'topic_distance':
      return 'NULL::boolean'
  }
}

export async function candidates(field: Field) {
  const { table, extra } = source(field)
  const size = getEvalConfig().maxCases
  const current = getEmbeddingThreshold(field)
  const eligible = `deleted_at IS NULL AND ${currentEmbedding}${extra}`
  const window =
    field === 'story_distance'
      ? sql` AND `.append(itemHasDiscoverableSourceSql('c.id')).append(sql`
 AND (c.story_id IS NULL OR s.id IS NOT NULL)
 AND CASE WHEN s.published_at IS NULL THEN c.published_at BETWEEN
 a.published_at - ${STORY_WINDOW_DAYS} * interval '1 day' AND a.published_at + ${STORY_WINDOW_DAYS} * interval '1 day'
 ELSE a.published_at BETWEEN s.published_at AND s.published_at + ${STORY_WINDOW_DAYS} * interval '1 day' END`)
      : sql``
  const join =
    field === 'story_distance'
      ? ' LEFT JOIN stories s ON s.id=c.story_id AND s.deleted_at IS NULL'
      : ''
  const filter =
    field === 'ban_evasion_similarity'
      ? ' AND created_by_id<>a.created_by_id AND community_id=a.community_id'
      : field === 'spam_similarity'
        ? ' AND created_by_id<>a.created_by_id'
        : ''
  const { rows } = await write<Candidate>(
    sql`/* calibrationCandidates */
 WITH anchors AS MATERIALIZED (SELECT * FROM `
      .append(table)
      .append(` WHERE ${eligible}`)
      .append(
        field === 'story_distance'
          ? sql` AND `.append(itemHasDiscoverableSourceSql('rss_feed_items.id'))
          : sql``,
      )
      .append(
        sql`
 ORDER BY id DESC LIMIT ${field === 'search_distance' ? Math.max(1, Math.floor(size / 20)) : Math.ceil(Math.sqrt(size))})
 SELECT a.id AS anchor,b.id AS target,b.distance,
 a.gemini_embedding_2_input_sha256 AS first_hash,
 b.gemini_embedding_2_input_sha256 AS second_hash,
 (row_number() OVER (PARTITION BY a.id ORDER BY b.distance,b.id))::int AS rank,`
          .append(hint(field))
          .append(` AS hint
 FROM anchors a CROSS JOIN LATERAL (
 SELECT c.*,c.gemini_embedding_2_embedding <=> a.gemini_embedding_2_embedding AS distance FROM ${table} c${join}
 WHERE c.id<>a.id AND c.deleted_at IS NULL AND ${currentEmbedding}${extra}${filter}`)
          .append(window)
          .append(` ORDER BY distance,c.id LIMIT `).append(sql`${size}) b
 ORDER BY rank,anchor`),
      ),
  )
  if (field === 'search_distance')
    return rows.filter(row => Number.isFinite(row.distance)).slice(0, size)
  // Topic and duplicate labels are symmetric. Retrieval ranks and ban findings are directional.
  if (field === 'topic_distance' || field === 'spam_similarity') {
    for (const row of rows) {
      if (row.anchor > row.target) {
        const { anchor, target, first_hash, second_hash } = row
        Object.assign(row, {
          anchor: target,
          target: anchor,
          first_hash: second_hash,
          second_hash: first_hash,
        })
      }
    }
  }
  return sampleBands(
    rows,
    field.endsWith('_similarity') ? 1 - current : current,
    size,
    field === 'ban_evasion_similarity',
  )
}
