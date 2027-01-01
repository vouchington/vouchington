import app from '../../app.mts'
import { Readable } from 'node:stream'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import {
  readUserRssFeedsForExport,
  streamUserRssFeedsAsCsv,
  streamUserRssFeedsAsOpml,
  type ExportRssFeed,
  userRssFeedExportExceedsLimit,
} from '@services/user-import-export/export-rss-feeds'
import { getUserImportExportConfig } from '@services/user-import-export/config'
import {
  readUserTopicsForExport,
  streamUserTopicsAsJsonArray as streamTopicsJson,
  type ExportTopic,
  userTopicExportExceedsLimit,
} from '@services/user-import-export/export-topics'
import { SYNC_EXPORT_TOO_LARGE } from '@modules/on-error/error-codes'
import { defineQueryContract, queryEnum } from '@vouchington/pagination'
import { VALID_FEED_TYPES } from '@services/search-params/parse-rss-feeds'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'

const SYNC_EXPORT_TOO_LARGE_ERROR =
  'Export is too large for a synchronous download. Ask an administrator to adjust user-import-export-config.sync_export_max_items or retry after reducing followed items.'

const PREFLIGHT = queryEnum(['1'], {
  description:
    'Set to 1 to answer 204 without a body when the export fits the limit, instead of streaming it. Any other value answers 422.',
})

const rssFeedsExportQuery = defineQueryContract({
  feed_type: queryEnum(VALID_FEED_TYPES, {
    description:
      'Only export feeds of this type: article, podcast, video or mixed. An empty value means no filter; any other value answers 422.',
  }),
  format: queryEnum(['json', 'csv', 'opml'], {
    description: 'Export format. Omitted means opml; any other value answers 422.',
    default: 'opml',
  }),
  preflight: PREFLIGHT,
})

const topicsExportQuery = defineQueryContract({
  download: queryEnum(['1'], {
    description:
      'Set to 1 to stream the bare JSON array instead of a results object. Any other value answers 422.',
  }),
  preflight: PREFLIGHT,
})

app.route('/api/v1/my/export/rss-feeds').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/export/rss-feeds', rssFeedsExportQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/export/rss-feeds')

  validateRequestContract(ctx, 'GET:/api/v1/my/export/rss-feeds', {
    query: omitEmptyFeedType(ctx.query),
  })
  const format = (ctx.query.format ?? 'opml') as 'json' | 'csv' | 'opml'
  const feedType = (ctx.query.feed_type === '' ? undefined : ctx.query.feed_type) as
    | string
    | undefined
  const { sync_export_max_items } = getUserImportExportConfig()
  if (ctx.query.preflight === '1') {
    const exceedsMaxItems = await userRssFeedExportExceedsLimit(
      currentUser.id,
      sync_export_max_items,
      feedType,
    )
    assertSyncExportWithinLimit(ctx, exceedsMaxItems)
    ctx.setStatus(204)
    return
  }
  // Read before the headers: a failed read still answers with an error response.
  // Fetch limit + 1 to detect oversized exports in one query without a separate COUNT.
  const feeds = await readUserRssFeedsForExport(currentUser.id, sync_export_max_items + 1, feedType)
  assertSyncExportWithinLimit(ctx, feeds.length > sync_export_max_items)

  if (format === 'json') {
    ctx.set('Content-Type', 'application/json; charset=utf-8')
    ctx.set('Content-Disposition', 'attachment; filename="rss-feeds.json"')
    const streamedResults = Readable.from(feeds) as unknown as ExportRssFeed[]
    await ctx.pipeline(streamJsonObject({ results: streamedResults }))
    return
  }

  if (format === 'csv') {
    ctx.set('Content-Type', 'text/csv; charset=utf-8')
    ctx.set('Content-Disposition', 'attachment; filename="rss-feeds.csv"')
    await ctx.pipeline(Readable.from(streamUserRssFeedsAsCsv(feeds)))
    return
  }

  ctx.set('Content-Type', 'application/xml; charset=utf-8')
  ctx.set('Content-Disposition', 'attachment; filename="rss-feeds.opml"')
  await ctx.pipeline(Readable.from(streamUserRssFeedsAsOpml(feeds)))
})

app.route('/api/v1/my/export/topics').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/export/topics', topicsExportQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/export/topics')
  validateRequestContract(ctx, 'GET:/api/v1/my/export/topics', { query: ctx.query })
  const { sync_export_max_items } = getUserImportExportConfig()
  if (ctx.query.preflight === '1') {
    const exceedsMaxItems = await userTopicExportExceedsLimit(currentUser.id, sync_export_max_items)
    assertSyncExportWithinLimit(ctx, exceedsMaxItems)
    ctx.setStatus(204)
    return
  }
  // Fetch limit + 1 to detect oversized exports in one query without a separate COUNT.
  const topics = await readUserTopicsForExport(currentUser.id, sync_export_max_items + 1)
  assertSyncExportWithinLimit(ctx, topics.length > sync_export_max_items)
  ctx.set('Content-Type', 'application/json; charset=utf-8')
  ctx.set('Content-Disposition', 'attachment; filename="topics.json"')
  if (ctx.query.download === '1') {
    const download = Readable.from(streamTopicsJson(topics)) as unknown as ExportTopic[]
    await ctx.pipeline(
      apiResponse('GET:/api/v1/my/export/topics#download', download) as unknown as Readable,
    )
    return
  }
  const results = Readable.from(topics) as unknown as ExportTopic[]
  await ctx.pipeline(
    streamJsonObject(apiResponse('GET:/api/v1/my/export/topics#default', { results })),
  )
})

function assertSyncExportWithinLimit(ctx: Context, exceededMaxItems: boolean): void {
  if (exceededMaxItems) ctx.throw(413, SYNC_EXPORT_TOO_LARGE_ERROR, SYNC_EXPORT_TOO_LARGE)
}

// An empty `feed_type` has always meant "no filter", so it is dropped before validation. Every other
// value and every other param reaches the contract exactly as the client sent it.
function omitEmptyFeedType(query: Context['query']): Context['query'] {
  if (query.feed_type !== '') return query
  return Object.fromEntries(Object.entries(query).filter(([key]) => key !== 'feed_type'))
}
