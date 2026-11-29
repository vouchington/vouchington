import { read } from '@data-stores/psql'
import { createSlugFromTitle, isSlug, isUUID } from '@modules/utils'
import type { Topic } from './types.mts'

type ParsedReference =
  | { kind: 'empty' }
  | { kind: 'id'; id: string }
  | { kind: 'text'; exactSlug: string | null; derivedSlug: string | null; name: string }

type TopicMatchRow = {
  kind: 'id' | 'slug' | 'name' | 'alias'
  key: string
  source_id: string | null
  is_merged: boolean
}

type SlugMatch = { topic: Topic; sourceId: string; isMerged: boolean }

// Each LATERAL (... LIMIT 1) relies on the unique topics_pkey, idx_topics__slug,
// idx_topics__name, and topic_aliases_alias_key indexes so LIMIT 1 can never drop a match.
const RESOLVE_TOPICS_BATCH_SQL = `/* getTopicsByReferenceBatch */
WITH all_hits AS (
  SELECT 'id'::text AS kind, k.id::text AS lookup_key,
    NULL::uuid AS source_id, false AS is_merged, hit.resolved_id
  FROM unnest($1::uuid[]) AS k(id)
  JOIN LATERAL (
    SELECT COALESCE(t.merged_into_topic_id, t.id) AS resolved_id
    FROM topics t
    LEFT JOIN topics dest ON dest.id = t.merged_into_topic_id
    WHERE t.id = k.id AND t.deleted_at IS NULL
      AND (t.merged_into_topic_id IS NULL OR (dest.deleted_at IS NULL AND dest.merged_into_topic_id IS NULL))
    LIMIT 1
  ) hit ON TRUE
  UNION ALL
  SELECT 'slug'::text AS kind, k.slug AS lookup_key,
    hit.source_id, hit.is_merged, hit.resolved_id
  FROM unnest($2::text[]) AS k(slug)
  JOIN LATERAL (
    SELECT t.id AS source_id, t.merged_into_topic_id IS NOT NULL AS is_merged,
      COALESCE(t.merged_into_topic_id, t.id) AS resolved_id
    FROM topics t
    LEFT JOIN topics dest ON dest.id = t.merged_into_topic_id
    WHERE t.slug = k.slug AND t.deleted_at IS NULL
      AND (t.merged_into_topic_id IS NULL OR (dest.deleted_at IS NULL AND dest.merged_into_topic_id IS NULL))
    LIMIT 1
  ) hit ON TRUE
  UNION ALL
  SELECT 'name'::text AS kind, k.name AS lookup_key,
    NULL::uuid AS source_id, false AS is_merged, hit.resolved_id
  FROM unnest($3::text[]) AS k(name)
  JOIN LATERAL (
    SELECT COALESCE(t.merged_into_topic_id, t.id) AS resolved_id
    FROM topics t
    LEFT JOIN topics dest ON dest.id = t.merged_into_topic_id
    WHERE LOWER(t.name) = k.name AND t.deleted_at IS NULL
      AND (t.merged_into_topic_id IS NULL OR (dest.deleted_at IS NULL AND dest.merged_into_topic_id IS NULL))
    LIMIT 1
  ) hit ON TRUE
  UNION ALL
  SELECT 'alias'::text AS kind, k.alias AS lookup_key,
    NULL::uuid AS source_id, false AS is_merged, hit.resolved_id
  FROM unnest($2::text[]) AS k(alias)
  JOIN LATERAL (
    SELECT COALESCE(t.merged_into_topic_id, t.id) AS resolved_id
    FROM topic_aliases ta
    JOIN topics t ON t.id = ta.topic_id
    LEFT JOIN topics dest ON dest.id = t.merged_into_topic_id
    WHERE ta.alias = k.alias AND t.deleted_at IS NULL
      AND (t.merged_into_topic_id IS NULL OR (dest.deleted_at IS NULL AND dest.merged_into_topic_id IS NULL))
    LIMIT 1
  ) hit ON TRUE
),
matched_topics AS (
  SELECT resolved_id,
    jsonb_agg(jsonb_build_object(
      'kind', kind, 'key', lookup_key, 'source_id', source_id, 'is_merged', is_merged
    )) AS matches
  FROM all_hits
  GROUP BY resolved_id
)
SELECT vt.*, matched_topics.matches
FROM matched_topics
JOIN view_topics vt ON vt.id = matched_topics.resolved_id`

/**
 * Resolves topic references in one statement. Order is id, exact slug, derived slug, exact
 * case-insensitive name, alias, then merged-source slug. A slug match wins when the same text
 * is also another topic's name. Aliases are not names.
 */
export async function getTopicsByReferenceBatch(
  references: readonly string[],
): Promise<Array<Topic | null>> {
  const uniqueIds = new Set<string>()
  const uniqueSlugs = new Set<string>()
  const uniqueNames = new Set<string>()

  const parsed: ParsedReference[] = references.map(reference => {
    const trimmed = reference.trim()
    if (!trimmed) return { kind: 'empty' }
    if (isUUID(trimmed)) {
      const id = trimmed.toLowerCase()
      uniqueIds.add(id)
      return { kind: 'id', id }
    }
    const folded = trimmed.toLowerCase()
    const derived = createSlugFromTitle(trimmed)
    const exactSlug = isSlug(folded) ? folded : null
    const derivedSlug = derived && derived !== folded ? derived : null
    if (exactSlug) uniqueSlugs.add(exactSlug)
    if (derivedSlug) uniqueSlugs.add(derivedSlug)
    uniqueNames.add(folded)
    return { kind: 'text', exactSlug, derivedSlug, name: folded }
  })

  if (uniqueIds.size + uniqueSlugs.size + uniqueNames.size === 0) return references.map(() => null)

  const { rows } = await read<Topic & { matches: TopicMatchRow[] }>(RESOLVE_TOPICS_BATCH_SQL, [
    [...uniqueIds],
    [...uniqueSlugs],
    [...uniqueNames],
  ])

  const byId = new Map<string, Topic>()
  const bySlug = new Map<string, SlugMatch>()
  const byName = new Map<string, Topic>()
  const byAlias = new Map<string, Topic>()
  for (const { matches, ...topicFields } of rows) {
    const topic = topicFields as Topic
    for (const match of matches) {
      if (match.kind === 'id') byId.set(match.key, topic)
      else if (match.kind === 'slug')
        bySlug.set(match.key, { topic, sourceId: match.source_id!, isMerged: match.is_merged })
      else if (match.kind === 'name') byName.set(match.key, topic)
      else byAlias.set(match.key, topic)
    }
  }

  return parsed.map(entry => pickTopicMatch(entry, byId, bySlug, byName, byAlias))
}

function pickTopicMatch(
  entry: ParsedReference,
  byId: Map<string, Topic>,
  bySlug: Map<string, SlugMatch>,
  byName: Map<string, Topic>,
  byAlias: Map<string, Topic>,
): Topic | null {
  if (entry.kind === 'empty') return null
  if (entry.kind === 'id') return byId.get(entry.id) ?? null

  const slugHits = [
    entry.exactSlug ? { hit: bySlug.get(entry.exactSlug), basePriority: 1 } : null,
    entry.derivedSlug ? { hit: bySlug.get(entry.derivedSlug), basePriority: 2 } : null,
  ].flatMap(item =>
    item?.hit
      ? [
          {
            priority: item.hit.isMerged ? 5 : item.basePriority,
            tieKey: item.hit.sourceId,
            topic: item.hit.topic,
          },
        ]
      : [],
  )
  slugHits.sort(
    (a, b) => a.priority - b.priority || (a.tieKey < b.tieKey ? -1 : a.tieKey > b.tieKey ? 1 : 0),
  )

  const candidates = [
    ...(slugHits[0] ? [{ priority: slugHits[0].priority, topic: slugHits[0].topic }] : []),
    ...(byName.has(entry.name) ? [{ priority: 3, topic: byName.get(entry.name)! }] : []),
    ...(entry.exactSlug && byAlias.has(entry.exactSlug)
      ? [{ priority: 4, topic: byAlias.get(entry.exactSlug)! }]
      : []),
    ...(entry.derivedSlug && byAlias.has(entry.derivedSlug)
      ? [{ priority: 4, topic: byAlias.get(entry.derivedSlug)! }]
      : []),
  ]
  candidates.sort(
    (a, b) =>
      a.priority - b.priority || (a.topic.id < b.topic.id ? -1 : a.topic.id > b.topic.id ? 1 : 0),
  )
  return candidates[0]?.topic ?? null
}
