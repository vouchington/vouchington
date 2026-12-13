import { indexById } from '@modules/utils'
import { getTopicByAnyCached } from '@services/entity-fetch'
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
  setAnonymousPublicCacheHeaders(ctx, currentUser)
  ctx.json(
    Object.fromEntries(
      sections.map(({ parsed, relations, votes, hasNextPage }) => {
        const rows = relations.filter((r): r is typeof r & { id: string } => !!r.id)
        const scope = entityRelationCursorScope(topic.id, parsed)
        return [
          parsed.predicate,
          {
            results: rows.map(({ id }) => ({ __entity_type: 'entity_relation', id })),
            page_info: entityRelationPageInfo(rows, hasNextPage, scope, parsed),
            entity_relations: Object.fromEntries(
              rows.map(row => [row.id, withoutEntityRelationCursorMetadata(row)]),
            ),
            entity_relation_elections: indexById(
              rows.map(({ id, votes_score_net, votes_count_up, votes_count_down }) => ({
                __entity_type: 'entity_relation_election',
                id,
                votes_score_net,
                votes_count_up,
                votes_count_down,
              })),
            ),
            ...(votes.length
              ? { election_votes: Object.fromEntries(votes.map(vote => [vote.entity_id, vote])) }
              : {}),
          },
        ]
      }),
    ),
  )
})
