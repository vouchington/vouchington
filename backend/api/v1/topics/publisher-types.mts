import { setPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { getPublisherTypeTopics } from '@services/topics/publisher-type-topics'

app.route('/api/v1/topics/publisher-types').get(async (ctx: Context) => {
  setPublicCacheHeaders(ctx)
  const publisher_types = await getPublisherTypeTopics()
  ctx.json({ publisher_types })
})
