import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import { apiHeaders } from '@vouchington/utils/api-response-contract'
import app from '../../app.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import {
  getEntityRelationsPage,
  type PublicEntityRelationResult,
} from '@services/entity-relations/query'
import {
  parseEntityRelationCreateInput,
  parseEntityRelationSearchInput,
} from '@services/entity-relations'
import { indexById } from '@modules/utils'
import { requireEntityId, requireEntityIds } from '@services/entity-references'
import { entityRelationViewerFor } from '@services/users'
import { prepareQueryForValidation } from '@services/search-params/prepare-query'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import {
  defineQueryContract,
  queryBoolean,
  queryEnum,
  queryInteger,
  queryNumber,
  queryString,
} from '@vouchington/pagination'
import {
  assertCreateEntityRelationActionAdmission,
  createEntityRelationAction,
} from '@services/entity-relation-actions'
import {
  entityRelationPageInfo,
  parseEntityRelationCursor,
  withoutEntityRelationCursorMetadata,
} from './cursor.mts'
import {
  getElectionRecordsForRelations,
  getViewerVoteRecordsForRelations,
} from './election-sidecar-helpers.mts'

const entityRelationsQuery = defineQueryContract({
  after: queryString(),
  limit: queryInteger({ minimum: 1, maximum: 200 }),
  minNetVoteScore: queryNumber(),
  positiveNetVoteScore: queryBoolean(),
  sort: queryEnum(['best', 'newest'] as const),
  summary: queryBoolean(),
})

// GET /api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType
// List entity relations for a given subject
app
  .route('/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType')
  .get(async (ctx: Context) => {
    apiQuery(
      'GET:/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType',
      entityRelationsQuery,
    )
    const operation = 'GET:/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType'
    await ctx.applyRouteRateLimit(operation)
    // topic_alias is an internal category projection used by authored-content and RSS flows.
    // It deliberately has no generic public entity surface; callers consume typed category data.
    ctx.assert(
      ctx.params.entityType !== 'topic_alias' && ctx.params.objectType !== 'topic_alias',
      404,
      'Not found',
    )

    const parsed = parseEntityRelationSearchInput({
      entityType: ctx.params.entityType!,
      entityId: ctx.params.entityId!,
      predicate: ctx.params.predicate!,
      objectType: ctx.params.objectType!,
      minNetVoteScore: ctx.query.minNetVoteScore,
      positiveNetVoteScore: ctx.query.positiveNetVoteScore,
      sort: ctx.query.sort,
      limit: ctx.query.limit,
      summary: ctx.query.summary,
    })
    // User-subject reads are authenticated; reject anonymous callers before any schema diagnostic.
    if (parsed.entityType === 'user') await requireAuth(ctx, operation)
    // The parser keeps its 400s and clamps `limit`; the contract then rejects wrong types.
    const query = prepareQueryForValidation(ctx.query, entityRelationsQuery.queryContract)
    if (ctx.query.limit !== undefined) query.limit = parsed.options.limit
    validateRequestContract(ctx, operation, { path: ctx.params, query })

    const currentUser = await ctx.getCurrentUser()
    const resolvedSubjectId = await requireEntityId(parsed.entityType, parsed.subjectId)

    const cursorScopeParts = [
      'entity-relations',
      parsed.entityType,
      resolvedSubjectId,
      parsed.predicate,
      parsed.objectType,
      parsed.options.sort,
      parsed.options.minNetVoteScore ?? '',
      parsed.options.positiveNetVoteScore ?? '',
    ]
    if (parsed.summary) cursorScopeParts.push('summary')
    const cursorScope = cursorScopeParts.join(':')
    const after =
      typeof ctx.query.after === 'string'
        ? parseEntityRelationCursor(ctx, ctx.query.after, cursorScope, parsed)
        : undefined
    const { results: relations, hasNextPage } = await getEntityRelationsPage(
      parsed.entityType,
      resolvedSubjectId,
      parsed.predicate,
      parsed.objectType,
      { ...parsed.options, after, viewer: entityRelationViewerFor(currentUser) },
    )
    const relationsWithId = relations.filter((r): r is typeof r & { id: string } => !!r.id)
    const publicRelationsWithId = relationsWithId.map(
      relation =>
        withoutEntityRelationCursorMetadata(relation) as PublicEntityRelationResult & {
          id: string
        },
    )
    const entityIds = relationsWithId.map(r => r.id)

    const output: Record<string, unknown> = {
      results: publicRelationsWithId.map(r => ({
        __entity_type: 'entity_relation' as const,
        id: r.id,
      })),
      page_info: entityRelationPageInfo(relationsWithId, hasNextPage, cursorScope, parsed),
      entity_relations: indexById(publicRelationsWithId),
      entity_relation_elections: getElectionRecordsForRelations(parsed.metadata, entityIds),
    }
    setAnonymousPublicCacheHeaders(ctx, currentUser)

    // Include election votes for authenticated users
    if (currentUser) {
      output.election_votes = getViewerVoteRecordsForRelations(
        currentUser.id,
        parsed.metadata,
        entityIds,
      )
    }
    ctx.set('Content-Type', 'application/json')
    await ctx.pipeline(streamJsonObject(output))
  })

// POST /api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType
// Create a new entity relation
app
  .route('/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType')
  .post(async (ctx: Context) => {
    apiHeaders('POST:/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType', {
      responses: {
        409: { errors: [{ code: 'RELATION_LIMIT_REACHED', message: 'Relation limit reached' }] },
      },
    })
    const currentUser = await requireAuth(
      ctx,
      'POST:/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType',
    )
    assertCreateEntityRelationActionAdmission(
      currentUser,
      ctx.params.entityType!,
      ctx.params.objectType!,
    )
    const body = (await parseJsonBody(ctx, '1mb')) as { objectId?: string }
    validateRequestContract(
      ctx,
      'POST:/api/v1/entity-relations/:entityType/:entityId/:predicate/:objectType',
      { path: ctx.params, body },
    )
    // Parsing first keeps type and predicate errors ahead of identifier resolution.
    const { metadata } = parseEntityRelationCreateInput({
      entityType: ctx.params.entityType!,
      entityId: ctx.params.entityId!,
      predicate: ctx.params.predicate!,
      objectType: ctx.params.objectType!,
      objectId: body.objectId,
    })
    const [entityId, objectId] = await requireEntityIds([
      { entityType: metadata.subject_type, reference: ctx.params.entityId! },
      { entityType: metadata.object_type, reference: body.objectId! },
    ])
    const { relation } = await createEntityRelationAction(
      currentUser,
      { kind: 'first_party' },
      {
        entityType: ctx.params.entityType!,
        entityId: entityId!,
        predicate: ctx.params.predicate!,
        objectType: ctx.params.objectType!,
        objectId,
      },
    )

    ctx.setStatus(201)
    ctx.json({ relation: withoutEntityRelationCursorMetadata(relation) })
  })
