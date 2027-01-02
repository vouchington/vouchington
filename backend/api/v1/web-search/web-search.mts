import { addFollowingNotes } from '@services/web-search/following-notes'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import { clampAnonLimit, clampLimit } from '@services/pagination'
import type { Context } from '@jongleberry/api-server'
import app from '../../app.mts'
import {
  WEB_SEARCH_SORTS,
  validWebSearchSort,
  randomLink,
  type WebSearchSort,
  canSearchWeb,
  searchLinks,
  WEB_SEARCH_SCOPES,
  type WebSearchScope,
} from '@services/web-search'
import { toPublicViewHostname } from '@services/urls-hostnames'
import {
  EMPTY_PAGE_INFO,
  getOptionalAuthAndRateLimit,
  validateRequestContract,
} from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import {
  defineQueryContract,
  queryEnum,
  queryInteger,
  queryUuid,
  queryString,
} from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { DEFAULT_LIMIT } from '@modules/search-utils'

const webSearchQuery = defineQueryContract({
  query: queryString({
    description: 'Search text. `site:example.com` keeps one site and its subdomains.',
  }),
  scope: queryEnum(WEB_SEARCH_SCOPES, { default: 'web' }),
  sort: queryEnum(WEB_SEARCH_SORTS),
  after: queryString({ description: 'Opaque cursor from page_info.end_cursor.' }),
  limit: queryInteger({ minimum: 1, maximum: 100, default: DEFAULT_LIMIT }),
})

app.route('/api/v1/web-search').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/web-search', webSearchQuery)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/web-search')

  const query = ctx.query.query ? String(ctx.query.query).trim() : ''
  const validationQuery = prepareQueryForValidation(ctx.query, webSearchQuery.queryContract)
  validationQuery.query = query
  validateRequestContract(ctx, 'GET:/api/v1/web-search', { query: validationQuery })

  const parsedLimit = ctx.query.limit !== undefined ? Number(ctx.query.limit) : undefined
  const limit = Math.trunc(
    currentUser ? clampLimit(parsedLimit) : clampAnonLimit(clampLimit(parsedLimit)),
  )

  const scope = (ctx.query.scope ?? 'web') as WebSearchScope
  const sort = ctx.query.sort as WebSearchSort | undefined
  ctx.assert(validWebSearchSort(scope, sort), 422, 'Invalid sort for scope')
  ctx.assert(scope !== 'following' || currentUser, 401, 'Unauthorized')
  if (scope === 'web' && !canSearchWeb(query)) {
    setAnonymousPublicCacheHeaders(ctx, currentUser)
    ctx.json({ results: [], page_info: EMPTY_PAGE_INFO })
    return
  }

  const after = typeof ctx.query.after === 'string' ? ctx.query.after : undefined
  const { results, page_info } = await searchLinks(currentUser, scope, {
    query,
    sort,
    limit,
    after,
  })

  const links = scope === 'following' ? await addFollowingNotes(results) : results
  const publicResults = links.map(r => ({
    ...r,
    url: {
      ...r.url,
      hostname: r.url.hostname ? toPublicViewHostname(r.url.hostname) : null,
    },
  }))

  setAnonymousPublicCacheHeaders(ctx, currentUser)

  ctx.json({ results: publicResults, page_info })
})

const randomQuery = defineQueryContract({
  scope: queryEnum(['community', 'following'] as const, { default: 'community' }),
  query: queryString(),
  previous: queryUuid(),
})
app.route('/api/v1/web-search/random').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/web-search/random', randomQuery)
  const viewer = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/web-search/random')
  validateRequestContract(ctx, 'GET:/api/v1/web-search/random', {
    query: prepareQueryForValidation(ctx.query, randomQuery.queryContract),
  })
  let result = await randomLink(
    viewer,
    ctx.query.scope === 'following' ? 'following' : 'community',
    String(ctx.query.query ?? '').trim(),
    typeof ctx.query.previous === 'string' ? ctx.query.previous : null,
  )
  if (result && ctx.query.scope === 'following') result = (await addFollowingNotes([result]))[0]!
  ctx.set('Cache-Control', 'private, no-store')
  ctx.json({
    result: result && {
      ...result,
      url: {
        ...result.url,
        hostname: result.url.hostname ? toPublicViewHostname(result.url.hostname) : null,
      },
    },
  })
})
