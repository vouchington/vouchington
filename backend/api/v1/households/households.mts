import { apiHeaders } from '@vouchington/utils/api-response-contract'
import { parseIdempotencyKeyHeader } from '@services/contribution-gating/admit-route-contribution'
import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import type { Context } from '@jongleberry/api-server'
import app from '../../app.mts'
import {
  listHouseholdsWithPreviews,
  createMyHousehold,
  householdsPaginationParser,
  householdsFilterQuery,
} from '@services/individuals-households/households/household-commands'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'

/** Closed empty request body: a household is created without client-supplied fields. */
type CreateHouseholdBody = Record<string, never>

app
  .route('/api/v1/households')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/households', householdsPaginationParser, householdsFilterQuery)
    const currentUser = await requireAuth(ctx, 'GET:/api/v1/households')
    setPrivateNoStoreCacheHeaders(ctx)
    ctx.json(
      await listHouseholdsWithPreviews(currentUser, ctx.query, input =>
        validateRequestContract(ctx, 'GET:/api/v1/households', input),
      ),
    )
  })
  .post(async (ctx: Context) => {
    apiHeaders('POST:/api/v1/households', {
      request: { 'Idempotency-Key': { type: 'string', format: 'uuid' } },
    })
    const currentUser = await requireAuth(ctx, 'POST:/api/v1/households')
    const result = await createMyHousehold(
      currentUser,
      async () => (await parseJsonBody(ctx, '1mb')) as CreateHouseholdBody,
      input =>
        validateRequestContract(ctx, 'POST:/api/v1/households', {
          ...input,
          header: ctx.req.headers,
        }),
      parseIdempotencyKeyHeader(ctx.req.headers['idempotency-key']),
    )
    ctx.setStatus(201)
    ctx.json(result)
  })
