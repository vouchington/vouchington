import { setPrivateNoStoreCacheHeaders } from '@voucha/api/cache-headers'
import app from '@voucha/api/app'
import type { Context } from '@jongleberry/api-server'
import { getListForWrite, getListRssItems, getListRssRateLimits } from '@services/lists'
import { getPostsByAnyBatch } from '@services/posts/get-batch'
import { getRssFeedItemsByIdBatch } from '@services/rss-feed-items/get-batch'
import { buildRssXml } from '@services/rss-xml/xml-builder'
import { getSiteUrl, isUUID } from '@modules/utils'
import { checkListRssRateLimit } from '@services/rss-xml/rate-limiter'
import { getPostCommentPagePath, getPostPagePath } from '@ts-shared/utils/post-paths'
import { escapeHtml } from '@ts-shared/utils/html'

app.route('/rss/lists/:id').get(async (ctx: Context) => {
  const listId = ctx.params.id!.toLowerCase()
  ctx.assert(isUUID(listId), 422, 'Invalid list ID')
  if (!ctx.ip) ctx.throw(400, 'IP address required for anonymous access')
  const { limited, retryAfterMs } = await checkListRssRateLimit(
    ctx.ip,
    listId,
    getListRssRateLimits(),
  )
  if (limited) {
    ctx.set('Retry-After', String(Math.max(1, Math.ceil(retryAfterMs / 1000))))
    ctx.throw(429, 'Too Many Requests')
  }
  const list = await getListForWrite(listId)
  ctx.assert(list?.visibility === 'public', 404, 'List not found')

  const results = await getListRssItems(list.id)
  const listUrl = getSiteUrl(`/list/${list.id}`)
  const rssItemIds = results.flatMap(item =>
    item.item_type === 'rss_feed_item' ? [item.entity_id] : [],
  )
  const postIds = results.flatMap(item => (item.item_type === 'post' ? [item.entity_id] : []))
  const rssItems = await getRssFeedItemsByIdBatch(rssItemIds)
  const posts = await getPostsByAnyBatch(postIds)
  const rootPostTypesById = new Map(
    results.flatMap(item =>
      item.item_type === 'post' && item.root_post_type
        ? [[item.entity_id, item.root_post_type] as const]
        : [],
    ),
  )
  const rssItemUrls = new Map(
    rssItems.flatMap((item, index) => (item ? [[rssItemIds[index]!, item.url.url] as const] : [])),
  )
  const postUrls = new Map(
    posts.flatMap(post => {
      if (!post) return []
      const rootPostType = rootPostTypesById.get(post.id)
      if (post.post_type === 'comment') {
        if (!post.root_post_id || !rootPostType) return []
        return [
          [
            post.id,
            getSiteUrl(getPostCommentPagePath(rootPostType, post.root_post_id, post.id)),
          ] as const,
        ]
      }
      return [[post.id, getSiteUrl(getPostPagePath(post.post_type, post.slug ?? post.id))] as const]
    }),
  )
  const completeResults = results.flatMap(item => {
    const urls = item.item_type === 'post' ? postUrls : rssItemUrls
    const link = urls.get(item.entity_id)
    return link ? [{ item, link }] : []
  })
  const xml = buildRssXml(
    {
      title: list.name,
      link: listUrl,
      description: escapeHtml(list.description ?? `Items added to ${list.name}`),
    },
    completeResults.map(({ item, link }) => ({
      title: item.entity_label ?? 'Untitled item',
      link,
      description: escapeHtml(`Added to ${list.name}`),
      pubDate: item.created_at,
      guid: `list-item:${item.id}`,
      categories: [item.item_type],
    })),
  )

  setPrivateNoStoreCacheHeaders(ctx)
  ctx.response.buffer(Buffer.from(xml, 'utf8'), 'application/rss+xml; charset=utf-8')
})
