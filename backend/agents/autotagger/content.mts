import type { Post } from '@services/posts/types'
import type { ViewRssFeedItem } from '@services/rss-feed-items/types'
import { firstSanitizableRssTextField } from '@modules/utils/rss-text-fields'
import {
  sanitizeClassifierExternalContentParts,
  type ClassifierExternalContentPart,
  type ClassifierSafeText,
} from '@agents/classifiers/safe-content'

export async function buildPostClassifierState(post: Post): Promise<ClassifierSafeText> {
  const parts: ClassifierExternalContentPart[] = []
  if (post.title) parts.push({ content: post.title, isTitle: true })
  if (post.markdown) parts.push({ content: post.markdown })
  return sanitizeClassifierExternalContentParts(parts, '\n\n', {
    source: 'post',
    contentType: 'user_post',
  })
}

/** C6 state builder for the tagging classifier's RSS feed item subject. See `buildPostClassifierState`. */
export async function buildRssFeedItemClassifierState(
  item: ViewRssFeedItem,
): Promise<ClassifierSafeText> {
  const parts: ClassifierExternalContentPart[] = []
  if (item.data.title) parts.push({ content: item.data.title, isTitle: true })
  const body = await firstSanitizableRssTextField([
    item.data['content:encoded'],
    item.data.content,
    item.data.description,
    item.data.summary,
    item.data['media:description'],
  ])
  if (body) parts.push({ content: body, isRssHtml: true })
  return sanitizeClassifierExternalContentParts(parts, '\n\n', {
    source: 'rss_feed',
    contentType: item.data.media_type ?? 'article',
  })
}
