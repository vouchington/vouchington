import { bestRelationOrder } from '@services/entity-relations/relation-order'
import sql from 'sql-template-strings'
import { read } from '@data-stores/psql'
import { getEntityRelationElectionConfig } from '@services/elections-votes/entity-relation/config'
import { mapCurrentVotes } from '@services/elections-votes/shared/vote-get'
import { TOPIC_RELATION_PREVIEWS_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { buildEntityRelationSelectBody } from '@services/entity-relations/build-select-query'
import { parseEntityRelationSearchInput } from '@services/entity-relations/parse'
import { decorateRelations, type EntityRelationResult } from '@services/entity-relations/query'
import {
  ANONYMOUS_ENTITY_RELATION_VIEWER,
  type EntityRelationViewer,
} from '@services/entity-relations/viewer'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'

const topicSections = [
  ['category', 'topic'],
  ['related', 'topic'],
  ['faq', 'post'],
  ['landing_page', 'url'],
  ['terms_of_service', 'url'],
  ['publisher_type', 'topic'],
] as const

type PreviewRow = EntityRelationResult & {
  section: string
  viewer_score: number | null
  viewer_vote_at: Date | null
}

type PreviewSection = ReturnType<typeof parseEntityRelationSearchInput>

// The canonical subject ID, filters, order and clamped limit live in each parsed section.
// Cache the anonymous projection before signing crawl images. Keep cursor precision separate
// from the millisecond timestamp that we restore to a Date after Valkey's JSON round trip.
const getAnonymousRowsCached = createSearchCache(
  TOPIC_RELATION_PREVIEWS_ANON_CACHE,
  fillFromPrimary(async ({ sections }: { topicType: string; sections: PreviewSection[] }) => {
    const rows = await loadPreviewRows(ANONYMOUS_ENTITY_RELATION_VIEWER, sections)
    return rows.map(row => ({ ...row, created_at: row.created_at.getTime() }))
  }),
)

/** Scope the latest vote to its own relation table, since IDs can coincide across tables. */
async function loadPreviewRows(viewer: EntityRelationViewer, sections: PreviewSection[]) {
  const query = sql`/* getTopicRelationPreviews */ `
  for (const [index, section] of sections.entries()) {
    if (index) query.append(' UNION ALL ')
    query.append(sql`SELECT ${section.predicate}::text AS section, page.*, `)
    query.append(
      viewer.kind === 'user'
        ? 'vote.score AS viewer_score, vote.created_at AS viewer_vote_at'
        : 'NULL AS viewer_score, NULL AS viewer_vote_at',
    )
    query
      .append(' FROM (')
      .append(
        buildEntityRelationSelectBody(section.metadata, section.subjectId, {
          ...section.options,
          viewer,
          limit: section.options.limit + 1,
        }),
      )
      .append(') AS page')
    if (viewer.kind === 'user') {
      const config = getEntityRelationElectionConfig(section.metadata.table_name)
      query.append(' LEFT JOIN LATERAL (SELECT score, created_at FROM ').append(config.voteTable)
        .append(sql` WHERE user_id = ${viewer.userId} AND entity_relation_id = page.id
          ORDER BY id DESC LIMIT 1) AS vote ON true`)
    }
  }
  query.append(' ORDER BY section, ').append(bestRelationOrder)
  const { rows } = await read<PreviewRow>(query)
  return rows
}

/** Each section retains the same visibility, order, and overfetch as its standalone page. */
export async function getTopicRelationPreviews(
  viewer: EntityRelationViewer,
  topic: { id: string; topic_type: string },
) {
  const pageLimit = getPaginationLimits(100).default
  const limit = viewer.kind === 'anonymous' ? clampAnonLimit(pageLimit) : pageLimit
  const sections = topicSections
    .filter(([predicate]) => predicate !== 'publisher_type' || topic.topic_type === 'rss_feed')
    .map(([predicate, objectType]) =>
      parseEntityRelationSearchInput({
        entityType: 'topic',
        entityId: topic.id,
        predicate,
        objectType,
        positiveNetVoteScore: true,
        sort: 'best',
        limit,
      }),
    )
  const rows =
    viewer.kind === 'anonymous'
      ? (await getAnonymousRowsCached({ topicType: topic.topic_type, sections })).map(row => ({
          ...row,
          created_at: new Date(row.created_at),
        }))
      : await loadPreviewRows(viewer, sections)
  const grouped = Map.groupBy(rows, row => row.section)
  return sections.map(parsed => {
    const all = grouped.get(parsed.predicate) ?? []
    const page = all.slice(0, limit)
    const votes =
      viewer.kind === 'user'
        ? mapCurrentVotes(
            getEntityRelationElectionConfig(parsed.metadata.table_name),
            page.map(row => ({
              entity_id: row.id,
              user_id: viewer.userId,
              score: row.viewer_score,
              created_at: row.viewer_vote_at,
            })),
          )
        : []
    const relations = decorateRelations(
      parsed.objectType,
      page.map(
        ({ section: _section, viewer_score: _score, viewer_vote_at: _date, ...relation }) =>
          relation,
      ),
    ).filter((row): row is EntityRelationResult & { id: string } => !!row.id)
    return { parsed, relations, votes, hasNextPage: all.length > limit }
  })
}
