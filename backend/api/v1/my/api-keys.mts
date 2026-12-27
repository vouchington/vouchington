import { API_KEY_LABEL_MAX_LENGTH } from '@ts-shared/utils/validation-core'
import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  createApiKey,
  searchApiKeys,
  revokeApiKey,
  rotateApiKey,
  type ApiKeyLifetimeDays,
  API_KEY_TYPES,
  validateApiKeyCreationPermissions,
} from '@services/api-keys'
import type { ReAuthenticationClaim } from '@services/mfa/recent-authentication'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import {
  createPaginationParser,
  decodeScopedUuidCursor,
  encodeScopedUuidCursor,
} from '@modules/pagination'
import { assertNotSuspended } from '@services/users'

interface CreateApiKeyBody {
  label: string
  permissions: string[]
  type?: 'rss' | 'mcp'
  lifetime_days?: ApiKeyLifetimeDays
  re_auth_token?: string
}

type RotateApiKeyBody = { re_auth_token?: string }

const apiKeysParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, max: 100, default: 25 },
})

async function reAuthenticationClaim(
  ctx: Context,
  currentUser: { id: string; ui_locale?: string | null },
  reAuthToken: string | undefined,
): Promise<ReAuthenticationClaim> {
  return {
    userId: currentUser.id,
    session: await ctx.getSessionTokenData(),
    reAuthToken,
    uiLocale: currentUser.ui_locale,
  }
}

// GET /api/v1/my/api-keys — list current user's API keys
app.route('/api/v1/my/api-keys').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/api-keys', apiKeysParser)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/api-keys')

  const options = parseRuntimePagination(apiKeysParser, ctx.query)
  const query = prepareQueryForValidation(ctx.query, apiKeysParser.queryContract)
  if (ctx.query.limit !== undefined) query.limit = options.limit
  validateRequestContract(ctx, 'GET:/api/v1/my/api-keys', { query })
  const scope = `my-api-keys:${currentUser.id}`
  const afterId = options.after
    ? decodeScopedUuidCursor(options.after, scope, 'Invalid cursor format').id
    : undefined
  const { results, hasNextPage } = await searchApiKeys(currentUser.id, {
    limit: options.limit,
    afterId,
  })
  ctx.json({
    results,
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: results[0] ? encodeScopedUuidCursor(results[0].id, scope) : null,
      end_cursor:
        hasNextPage && results.at(-1) ? encodeScopedUuidCursor(results.at(-1)!.id, scope) : null,
    },
  })
})

// POST /api/v1/my/api-keys — create new API key
app.route('/api/v1/my/api-keys').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/api-keys')
  assertNotSuspended(currentUser)

  const body = (await parseJsonBody(ctx, '10kb')) as CreateApiKeyBody
  validateRequestContract(ctx, 'POST:/api/v1/my/api-keys', { body })

  ctx.assert(
    typeof body.label === 'string' && body.label.trim().length > 0,
    400,
    'label is required',
  )
  ctx.assert(
    typeof body.label === 'string' && body.label.trim().length <= API_KEY_LABEL_MAX_LENGTH,
    400,
    `label must be ${API_KEY_LABEL_MAX_LENGTH} characters or fewer`,
  )
  ctx.assert(Array.isArray(body.permissions), 400, 'permissions must be an array')
  ctx.assert((body.permissions as unknown[]).length > 0, 400, 'permissions must not be empty')
  ctx.assert(
    (body.permissions as unknown[]).every(p => typeof p === 'string'),
    400,
    'permissions must be an array of strings',
  )
  const rawType = body.type ?? 'rss'
  ctx.assert(
    typeof rawType === 'string' && (API_KEY_TYPES as readonly string[]).includes(rawType),
    400,
    `invalid type — valid values: ${API_KEY_TYPES.join(', ')}`,
  )

  const type = rawType as (typeof API_KEY_TYPES)[number]

  const label = (body.label as string).trim()
  const permissions = body.permissions as string[]
  const permissionError = validateApiKeyCreationPermissions(type, permissions)
  ctx.assert(permissionError == null, 400, permissionError ?? 'invalid permissions')

  ctx.assert(
    body.lifetime_days === undefined ||
      body.lifetime_days === null ||
      [30, 90, 365].includes(body.lifetime_days),
    400,
    'Invalid API key lifetime',
  )
  const { apiKey, rawKey } = await createApiKey(
    await reAuthenticationClaim(ctx, currentUser, body.re_auth_token),
    type,
    label,
    permissions,
    body.lifetime_days,
  )

  ctx.setStatus(201)
  ctx.json({ api_key: apiKey, raw_key: rawKey })
})

// DELETE /api/v1/my/api-keys/:id — revoke an API key
app.route('/api/v1/my/api-keys/:id').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'DELETE:/api/v1/my/api-keys/:id')
  assertNotSuspended(currentUser)

  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'DELETE:/api/v1/my/api-keys/:id', { path: ctx.params })

  const revoked = await revokeApiKey(currentUser.id, id)
  ctx.assert(revoked, 404, 'API key not found')

  ctx.setStatus(204)
})

app.route('/api/v1/my/api-keys/:id/rotate').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/api-keys/:id/rotate')
  assertNotSuspended(currentUser)
  const id = validateUUIDParam(ctx, 'id')
  const body = ctx.request.is('json')
    ? ((await parseJsonBody(ctx, '10kb')) as RotateApiKeyBody)
    : {}
  validateRequestContract(ctx, 'POST:/api/v1/my/api-keys/:id/rotate', { path: ctx.params, body })
  const { apiKey, rawKey } = await rotateApiKey(
    await reAuthenticationClaim(ctx, currentUser, body.re_auth_token),
    id,
  )
  ctx.setStatus(201)
  ctx.json({ api_key: apiKey, raw_key: rawKey })
})
