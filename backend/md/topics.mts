import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'
import app from '@voucha/api/app'
import type { Context } from '@jongleberry/api-server'
import {
  getTopicByAnyCachedBatch,
  getTopicByAnyWithRedirectCached,
  getTopicMetricsByAnyCachedBatch,
} from '@services/entity-fetch'
import { getTopicIdsCached } from '@services/entity-fetch/search-caches'
import { parseTopicsSearchParams, toSignedOutSearchQuery } from '@services/search-params'

import { getTopicTypeSlug, topicTypes } from '@voucha/types/entities/topic'
import { toFrontmatter } from '@modules/utils'
import { linkUserText } from './markdown-link.mts'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'
const MD_CONTENT_TYPE = 'text/markdown; charset=utf-8'

function sendMarkdown(ctx: Context, content: string): void {
  ctx.response.buffer(Buffer.from(content, 'utf8'), MD_CONTENT_TYPE)
}

app.route('/md/topics').get(sendTopicList)
app.route('/topics.md').get(sendTopicList)

app.route('/md/topics/:idOrSlug').get(ctx => sendTopic(ctx))
for (const [topicType, { slug }] of Object.entries(topicTypes)) {
  app.route(`/${slug}/:idOrSlug.md`).get(ctx => sendTopic(ctx, topicType))
}

async function sendTopicList(ctx: Context): Promise<void> {
  const { shouldReturnEmpty, searchOptions } = await parseTopicsSearchParams(
    toSignedOutSearchQuery(ctx.query),
    getPaginationLimits(25),
    { anonymous: true },
  )
  searchOptions.limit = clampAnonLimit(searchOptions.limit)
  searchOptions.omitLimit = false

  setPublicCacheHeaders(ctx)

  if (shouldReturnEmpty) {
    const frontmatter = toFrontmatter({
      has_next_page: false,
      end_cursor: null,
      start_cursor: null,
    })
    sendMarkdown(ctx, `${frontmatter}\n\nNo topics found.\n`)
    return
  }

  const result = await getTopicIdsCached(searchOptions)
  const topicIds = result.results.map((r: { id: string }) => r.id)

  const topics = await getTopicByAnyCachedBatch(topicIds)
  const metrics = await getTopicMetricsByAnyCachedBatch(topicIds)

  const metricsMap = new Map(metrics.flatMap(m => (m ? [[m.id, m] as const] : [])))

  const frontmatter = toFrontmatter({
    has_next_page: result.page_info.has_next_page,
    end_cursor: result.page_info.end_cursor,
    start_cursor: result.page_info.start_cursor,
  })

  const lines: string[] = [frontmatter, '']

  for (const topic of topics) {
    if (!topic) continue
    if (topic.is_noindexed) continue
    const slug = getTopicTypeSlug(topic.topic_type)
    const url = `${siteOrigin}/${slug}/${topic.slug}`
    const m = metricsMap.get(topic.id)
    lines.push(`## ${linkUserText(topic.name, url)}`)
    lines.push('')
    lines.push(`- **Type**: ${topic.topic_type}`)
    if (m) {
      const discussions = m.count_capped?.discussions
        ? `${m.count.discussions}+`
        : String(m.count.discussions)
      const reviews = m.count_capped?.reviews ? `${m.count.reviews}+` : String(m.count.reviews)
      lines.push(`- **Discussions**: ${discussions}`)
      lines.push(`- **Reviews**: ${reviews}`)
    }
    lines.push('')
  }

  sendMarkdown(ctx, lines.join('\n'))
}

/** With `topicType`, a topic of another type is not found. */
async function sendTopic(ctx: Context, topicType?: string): Promise<void> {
  // The by-any cache is keyed by the id, slug or alias and follows merges, so a repeat request
  // costs no resolution query.
  const resolved = await getTopicByAnyWithRedirectCached(ctx.params.idOrSlug!)
  ctx.assert(resolved, 404, 'Topic not found')
  const { topic } = resolved
  ctx.assert(!topicType || topic.topic_type === topicType, 404, 'Topic not found')
  ctx.assert(!topic.is_noindexed, 404, 'Topic not found')

  setPublicCacheHeaders(ctx)

  const slug = getTopicTypeSlug(topic.topic_type)
  const url = `${siteOrigin}/${slug}/${topic.slug}`
  const frontmatter = toFrontmatter({
    name: topic.name,
    url,
    topic_type: topic.topic_type,
    slug: topic.slug,
    created_at:
      topic.created_at != null ? new Date(topic.created_at as unknown as string) : undefined,
  })

  sendMarkdown(ctx, `${frontmatter}\n\n# ${topic.name}\n\n${topic.markdown}\n`)
}
