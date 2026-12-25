import type { Post } from '@services/posts/types'
import type { ViewPostElection } from '@services/elections-votes/post/types'
import { getPostPagePath, hasPostPage } from '@ts-shared/utils/post-paths'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

export function getPostUrl(post: Post): string {
  return siteOrigin + getPostPagePath(post.post_type ?? '', post.slug ?? post.id)
}

export function canIndexMarkdownPost(
  post: Post,
  election: ViewPostElection | null | undefined,
): boolean {
  if (!hasPostPage(post.post_type ?? '')) return false
  if (!election || election.votes_count_up - election.votes_count_down <= 0) return false
  return true
}
