import type { PostsResponseBody } from '@/types/api-responses'
import { getCanonicalPostPath } from '@/lib/post-helpers'

export interface TopicExperienceRow {
  id: string
  href: string
  title: string
  language: string
  outcome: string | null
  outcomeText: string | null
  occurredOn: string | null
  monthOnly: boolean
}

export function toTopicExperiencePage(data: PostsResponseBody) {
  return {
    page_info: data.page_info,
    results: data.results.flatMap(({ id, entity_id }) => {
      const post = data.posts[entity_id ?? id]
      if (!post || post.post_type !== 'experience' || data.bookmarks?.[post.id]?.hide) return []

      const facts = data.post_experience_facts?.[post.id]
      return [
        {
          id: post.id,
          href: getCanonicalPostPath(post),
          title: post.title,
          language: post.lingua_rs_detected_language ?? '',
          outcome: facts?.outcome ?? null,
          outcomeText: facts?.outcome_text ?? null,
          occurredOn: facts?.occurred_on ?? null,
          monthOnly: facts?.occurred_precision === 'month',
        } satisfies TopicExperienceRow,
      ]
    }),
  }
}
