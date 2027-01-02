import type { Context } from '@jongleberry/api-server'
import { defineQueryContract, queryInteger, queryString } from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { visibleVouchAuthor } from '@services/users/visible-sharer'
import { listVouchedLinks, getUrlVouchSummaries } from '@services/web-search'
import { clampAnonLimit } from '@services/pagination'
import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'

const listQuery = defineQueryContract({
  after: queryString({ description: 'Cursor from page_info.end_cursor' }),
  limit: queryInteger({ minimum: 1, maximum: 100, default: 25 }),
})

app.route('/api/v1/users/:idOrSlug/vouched-links').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/users/:idOrSlug/vouched-links', listQuery)
  setPrivateNoStoreCacheHeaders(ctx)
  const viewer = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/users/:idOrSlug/vouched-links')
  validateRequestContract(ctx, 'GET:/api/v1/users/:idOrSlug/vouched-links', {
    path: ctx.params,
    query: prepareQueryForValidation(ctx.query, listQuery.queryContract),
  })
  const owner = await visibleVouchAuthor(viewer, ctx.params.idOrSlug!)
  ctx.assert(owner, 404, 'User not found')
  const limit = Number(ctx.query.limit ?? 25)
  const page = await listVouchedLinks(owner, {
    query: '',
    sort: 'newest',
    limit: viewer ? limit : clampAnonLimit(limit),
    after: typeof ctx.query.after === 'string' ? ctx.query.after : undefined,
  })
  const summaries = await getUrlVouchSummaries(
    viewer?.id ?? null,
    page.results.map(row => row.id),
  )
  ctx.json({
    author_id: owner,
    ...page,
    results: page.results.map(row => ({ ...row, vouches: summaries.get(row.id)! })),
  })
})
