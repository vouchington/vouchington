import { setPrivateNoStoreCacheHeaders } from '@voucha/api/cache-headers'
import app from '@voucha/api/app'
import type { Context } from '@jongleberry/api-server'
import { getListForWrite, getListRssEntryLimit, searchListItems } from '@services/lists'
import { getPostsByAnyBatch } from '@services/posts/get-batch'
import { getRssFeedItemsByIdBatch } from '@services/rss-feed-items/get-batch'
import { buildRssXml } from '@services/rss-xml/xml-builder'
import { getSiteUrl, isUUID } from '@modules/utils'
import { checkRssRateLimit } from '@services/rss-xml/rate-limiter'
import { getPostPagePath } from '@ts-shared/utils/post-paths'
import { escapeHtml } from '@ts-shared/utils/html'

app.route('/rss/lists/:id').get(async (ctx: Context) => {
  const listId = ctx.params.id!
  ctx.assert(isUUID(listId), 422, 'Invalid list ID')
  const list = await getListForWrite(listId)
  ctx.assert(list?.visibility === 'public', 404, 'List not found')

  if (!ctx.ip) ctx.throw(400, 'IP address required for anonymous access')
  const limited = await checkRssRateLimit(`anon:${ctx.ip}`, ctx.ip, 'rss-list')
  if (limited) ctx.throw(429, 'Too Many Requests')

  const { results } = await searchListItems(list.id, { limit: getListRssEntryLimit() })
  const listUrl = getSiteUrl(`/list/${list.id}`)
  const rssItemIds = results.flatMap(item =>
    item.item_type === 'rss_feed_item' ? [item.entity_id] : [],
  )
  const postIds = results.flatMap(item => (item.item_type === 'post' ? [item.entity_id] : []))
  const rssItems = await getRssFeedItemsByIdBatch(rssItemIds)
  const posts = await getPostsByAnyBatch(postIds)
  const rssItemUrls = new Map(
    rssItems.flatMap((item, index) => (item ? [[rssItemIds[index]!, item.url.url] as const] : [])),
  )
  const postUrls = new Map(
    posts.flatMap((post, index) =>
      post
        ? [
            [
              postIds[index]!,
              getSiteUrl(getPostPagePath(post.post_type, post.slug ?? post.id)),
            ] as const,
          ]
        : [],
    ),
  )
  const xml = buildRssXml(
    {
      title: list.name,
      link: listUrl,
      description: escapeHtml(list.description ?? `Items added to ${list.name}`),
    },
    results.map(item => ({
      title: item.entity_label ?? 'Untitled item',
      link: rssItemUrls.get(item.entity_id) ?? postUrls.get(item.entity_id) ?? listUrl,
      description: escapeHtml(`Added to ${list.name}`),
      pubDate: item.created_at,
      guid: `list-item:${item.id}`,
      categories: [item.item_type],
    })),
  )

  setPrivateNoStoreCacheHeaders(ctx)
  ctx.response.buffer(Buffer.from(xml, 'utf8'), 'application/rss+xml; charset=utf-8')
})
