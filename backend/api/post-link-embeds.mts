import type { Post } from '@voucha/types/entities/post'
import { getUrlEmbedsByUrlIds, type UrlEmbed } from '@services/rss-feed-items/get-url-embed'

export async function buildLinkEmbedsSidecar(
  posts: (Post | null | undefined)[],
  access: 'administrator' | 'public',
): Promise<Record<string, UrlEmbed> | undefined> {
  const urlIds = [
    ...new Set(posts.flatMap(p => (p?.post_type === 'link' && p.url_id ? [p.url_id] : []))),
  ]
  if (urlIds.length === 0) return undefined
  const embedsByUrlId = await getUrlEmbedsByUrlIds(urlIds, {}, access)
  const record: Record<string, UrlEmbed> = {}
  for (const post of posts) {
    if (post?.post_type === 'link' && post.url_id && embedsByUrlId[post.url_id]) {
      record[post.id] = embedsByUrlId[post.url_id]
    }
  }
  return Object.keys(record).length > 0 ? record : undefined
}
