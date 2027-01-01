import { apiHeaders } from '@vouchington/utils/api-response-contract'
import { parseIdempotencyKeyHeader } from '@services/contribution-gating/admit-route-contribution'
import { getRequestContentProvenance } from '@modules/request-client-info/content-provenance'
import app from '../../app.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { defineQueryContract, queryInteger, queryString } from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import {
  createOwnedList,
  searchFollowedLists,
  searchUserLists,
  type ListVisibility,
} from '@services/lists'
import { assertNotSuspended } from '@services/users'
import { attachListProvenance, attachWrittenListProvenance } from '@services/content-provenance'

type CreateListBody = {
  name: string
  description?: string | null
  visibility?: ListVisibility
}

const listsQuery = defineQueryContract({
  after: queryString(),
  limit: queryInteger({ minimum: 1, maximum: 100 }),
})

app.route('/api/v1/lists/following').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/lists/following', listsQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/lists/following')
  const query = prepareQueryForValidation(ctx.query, listsQuery.queryContract)
  validateRequestContract(ctx, 'GET:/api/v1/lists/following', { query })
  const { limit, after } = query as { limit?: number; after?: string }
  const result = await searchFollowedLists(currentUser.id, { limit, after })
  const lists = await attachListProvenance(result.results, currentUser)

  ctx.setType('json')
  await ctx.pipeline(
    streamJsonObject({
      results: lists.map(list => ({ __entity_type: 'list' as const, id: list.id })),
      unavailable_list_ids: result.unavailable_list_ids,
      page_info: result.page_info,
      lists: Object.fromEntries(lists.map(list => [list.id, list])),
    }),
  )
})

app
  .route('/api/v1/lists')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/lists', listsQuery)
    const currentUser = await requireAuth(ctx, 'GET:/api/v1/lists')

    const query = prepareQueryForValidation(ctx.query, listsQuery.queryContract)
    validateRequestContract(ctx, 'GET:/api/v1/lists', { query })
    const { limit, after } = query as { limit?: number; after?: string }

    const result = await searchUserLists(currentUser.id, { limit, after })
    const lists = await attachListProvenance(result.results, currentUser)

    ctx.setType('json')
    await ctx.pipeline(
      streamJsonObject({
        results: lists.map(l => ({ __entity_type: 'list' as const, id: l.id })),
        page_info: result.page_info,
        lists: Object.fromEntries(lists.map(l => [l.id, l])),
      }),
    )
  })
  .post(async (ctx: Context) => {
    apiHeaders('POST:/api/v1/lists', {
      request: { 'Idempotency-Key': { type: 'string', format: 'uuid' } },
      responses: {
        409: {
          errors: [
            {
              code: 'IDEMPOTENCY_KEY_REUSED',
              message: 'This Idempotency-Key was already used for a different request.',
            },
          ],
        },
      },
    })
    const currentUser = await requireAuth(ctx, 'POST:/api/v1/lists')
    const provenance = getRequestContentProvenance()
    assertNotSuspended(currentUser)

    const body = (await parseJsonBody(ctx, '1mb')) as CreateListBody
    validateRequestContract(ctx, 'POST:/api/v1/lists', { body, header: ctx.req.headers })

    const list = await createOwnedList(
      currentUser.id,
      provenance,
      body,
      parseIdempotencyKeyHeader(ctx.req.headers['idempotency-key']),
    )

    ctx.setStatus(201)
    ctx.json({ list: await attachWrittenListProvenance(list, currentUser) })
  })
