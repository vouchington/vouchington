import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import { getPostPagePath } from '@ts-shared/utils/post-paths'
import type { SitemapFamilyEntry, SitemapPost, SitemapUrl } from './types.mts'

const getBaseUrl = (): string => SITEMAP_CONFIG.BASE_URL.replace(/\/$/, '')

const buildPostUrl = (post: SitemapPost): string => {
  return getBaseUrl() + getPostPagePath(post.post_type, post.slug)
}

export const buildSitemapUrl = (path: string): string => {
  const cleanPath = path.startsWith('/') ? path.slice(1) : path
  return `${getBaseUrl()}/${cleanPath}`
}

export const buildPostSitemapUrl = (post: SitemapPost): SitemapUrl => {
  // Use max of post.updated_at and review.updated_at
  const postUpdated = new Date(post.updated_at)
  const reviewUpdated = post.review_updated_at ? new Date(post.review_updated_at) : null

  const lastmod = reviewUpdated && reviewUpdated > postUpdated ? reviewUpdated : postUpdated

  return {
    loc: buildPostUrl(post),
    lastmod: lastmod.toISOString(),
  }
}

export const buildFamilySitemapUrl = (entry: SitemapFamilyEntry): SitemapUrl => ({
  loc: buildSitemapUrl(entry.path),
  lastmod: new Date(entry.updated_at).toISOString(),
})
