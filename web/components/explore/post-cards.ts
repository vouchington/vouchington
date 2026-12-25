import { getPostPath } from '@/lib/post-helpers'
import type { PostsResponseBody } from '@/types/api-responses'
import type { LandingCard } from './landing-cards'

/** One card per post, without the posts this viewer hid. */
export function postCards(
  data: Pick<PostsResponseBody, 'results' | 'posts' | 'bookmarks'>,
  postType: 'experience' | 'review',
  untitled: string,
): LandingCard[] {
  return data.results.flatMap(({ id }) => {
    const post = data.posts[id]
    if (!post || data.bookmarks?.[id]?.hide) return []
    const title = post.title?.trim()
    return [
      {
        id,
        href: getPostPath(postType, post),
        title: title || untitled,
        language: title
          ? {
              declared_language: post.declared_language,
              lingua_rs_detected_language: post.lingua_rs_detected_language,
            }
          : undefined,
        createdAt: post.created_at,
      },
    ]
  })
}
