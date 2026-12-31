import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import app from '@voucha/api/app'
import type { Context } from '@jongleberry/api-server'
import { getListForWrite, searchListItems } from '@services/lists'
import { buildRssXml } from '@services/rss-xml/xml-builder'
import { getSiteUrl, isUUID } from '@modules/utils'
import { checkRssRateLimit } from '@services/rss-xml/rate-limiter'

app.route('/rss/lists/:id').get(async (ctx: Context) => {
  const listId = ctx.params.id
  ctx.assert(isUUID(listId), 422, 'Invalid list ID')
  const list = await getListForWrite(listId)
  ctx.assert(list?.visibility === 'public', 404, 'List not found')

  if (!ctx.ip) ctx.throw(400, 'IP address required for anonymous access')
  const limited = await checkRssRateLimit(`anon:${ctx.ip}`, ctx.ip, 'rss-list')
  if (limited) ctx.throw(429, 'Too Many Requests')

  const { results } = await searchListItems(list.id, { limit: 100 })
  const listUrl = getSiteUrl(`/list/${list.id}`)
  const xml = buildRssXml(
    {
      title: list.name,
      link: listUrl,
      description: list.description ?? `Items added to ${list.name}`,
    },
    results.map(item => ({
      title: item.entity_label ?? 'Untitled item',
      link: listUrl,
      description: `Added to ${list.name}`,
      pubDate: item.created_at,
      guid: `list-item:${item.id}`,
      categories: [item.item_type],
    })),
  )

  setPublicCacheHeaders(ctx)
  ctx.response.buffer(Buffer.from(xml, 'utf8'), 'application/rss+xml; charset=utf-8')
})
