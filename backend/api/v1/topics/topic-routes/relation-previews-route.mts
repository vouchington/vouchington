import { indexById } from '@modules/utils'
import { toEntityRelationElectionTable } from '@services/elections-votes/entity-relation/target'
import { getTopicByAnyCached } from '@services/entity-fetch'
import { getEntityRelationElectionByTargetCachedBatch } from '@services/entity-fetch/get'
import { getTopicRelationPreviews } from '@services/topics/relation-previews'
import { entityRelationViewerFor } from '@services/users'
import app from '../../../app.mts'
import { setAnonymousPublicCacheHeaders } from '../../../cache-headers.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../../response-helpers.mts'
import {
  entityRelationCursorScope,
  entityRelationPageInfo,
  withoutEntityRelationCursorMetadata,
} from '../../entity-relations/cursor.mts'

app.route('/api/v1/topics/:idOrSlug/relation-previews').get(async ctx => {
  const currentUser = await getOptionalAuthAndRateLimit(
    ctx,
    'GET:/api/v1/topics/:idOrSlug/relation-previews',
  )
  validateRequestContract(ctx, 'GET:/api/v1/topics/:idOrSlug/relation-previews', {
    path: ctx.params,
  })
  const topic = await getTopicByAnyCached(ctx.params.idOrSlug!)
  if (!topic) return ctx.throw(404, 'Topic not found')

  const sections = await getTopicRelationPreviews(entityRelationViewerFor(currentUser), topic)
  // The same relation ID can occur in different tables. Batch all pages once and partition
  // the positional results by table before indexing each page by ID.
  const pages = sections.map(section => ({
    ...section,
    relationTable: toEntityRelationElectionTable(section.parsed.metadata.table_name),
  }))
  const targets = pages.flatMap(({ relationTable, relations }) =>
    relations.map(({ id }) => ({ entityRelationId: id, relationTable })),
  )
  const elections = await getEntityRelationElectionByTargetCachedBatch(targets)
  const byTable = Map.groupBy(elections, (_, index) => targets[index]!.relationTable)
  setAnonymousPublicCacheHeaders(ctx, currentUser)
  ctx.json(
    Object.fromEntries(
      pages.map(({ parsed, relations: rows, votes, hasNextPage, relationTable }) => {
        const sidecar = indexById(byTable.get(relationTable) ?? [])
        const scope = entityRelationCursorScope(topic.id, parsed)
        return [
          parsed.predicate,
          {
            results: rows.map(({ id }) => ({ __entity_type: 'entity_relation', id })),
            page_info: entityRelationPageInfo(rows, hasNextPage, scope, parsed),
            entity_relations: Object.fromEntries(
              rows.map(row => {
                const relation = withoutEntityRelationCursorMetadata(row)
                const tally = sidecar[row.id]
                // Tallies can be invalidated independently of the cached list. Keep the
                // original sort key for pagination and display the same counts in both places.
                if (tally) {
                  relation.votes_score_net = tally.votes_score_net
                  relation.votes_count_up = tally.votes_count_up
                  relation.votes_count_down = tally.votes_count_down
                }
                return [row.id, relation]
              }),
            ),
            entity_relation_elections: sidecar,
            ...(votes.length
              ? { election_votes: Object.fromEntries(votes.map(vote => [vote.entity_id, vote])) }
              : {}),
          },
        ]
      }),
    ),
  )
})
