import type { Post } from '@services/posts/types'
import type { ViewPostElection } from '@services/elections-votes/post/types'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'
const POST_ROUTE_SLUGS = new Map<string, string>([
  ['article', 'article'],
  ['blog_post', 'blog-post'],
  ['experience', 'experience'],
  ['discussion', 'discussion'],
  ['link', 'link'],
  ['review', 'review'],
  ['story', 'story'],
])

export function getPostUrl(post: Post): string {
  const routeSlug = POST_ROUTE_SLUGS.get(post.post_type ?? '') ?? 'discussion'
  return `${siteOrigin}/${routeSlug}/${post.slug ?? post.id}`
}

export function canIndexMarkdownPost(
  post: Post,
  election: ViewPostElection | null | undefined,
): boolean {
  if (!POST_ROUTE_SLUGS.has(post.post_type ?? '')) return false
  if (!election || election.votes_count_up - election.votes_count_down <= 0) return false
  return true
}
