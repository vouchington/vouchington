import { getUserShares } from '@services/follower-distributions/user-shares'
import { getFollowerDistributionsWorkLimit } from '@services/follower-distributions/work-limits'
import { escapeHtml } from '@ts-shared/utils/html'
import { getPostPagePath } from '@ts-shared/utils/post-paths'
import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import createError from 'http-errors'
import { buildRssXml } from './xml-builder.mts'

export async function buildSharesFeed(idOrSlug: string) {
  const limit = getFollowerDistributionsWorkLimit('shares_rss_entries')
  const page = await getUserShares(null, idOrSlug, { limit })
  if (page.shares_visibility !== 'everyone') throw createError(404, 'Not found')
  const base = SITEMAP_CONFIG.BASE_URL
  return buildRssXml(
    {
      title: `Shared by ${idOrSlug}`,
      link: `${base}/user/${encodeURIComponent(idOrSlug)}/shared`,
      description: 'Recently shared news and posts',
    },
    page.results.flatMap(item => {
      if ('unavailable' in item) return []
      return {
        guid: item.id,
        title: item.title,
        link:
          base +
          (item.entity_type === 'post'
            ? getPostPagePath(item.post_type, item.entity_id)
            : `/news?rss_item=${item.entity_id}`),
        description: escapeHtml(item.note ?? item.title),
        pubDate: new Date(item.shared_at),
      }
    }),
  )
}
