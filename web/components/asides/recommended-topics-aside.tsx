import { renderOptionalSection } from '@/components/shared/stream-section'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getRecommendedTopics } from '@/lib/api/server'
import { RecommendedTopicsAsideContent } from './recommended-topics-aside-content'

export async function RecommendedTopicsAside() {
  const user = await getCurrentUser()
  if (!user) return null

  return renderOptionalSection(
    getRecommendedTopics({ searchParams: { limit: 20 } }),
    'recommended-topics',
    data => {
      const bookmarks = data.bookmarks ?? {}
      const topics = data.results
        .flatMap(({ id }) => {
          const topic = data.topics[id]
          if (!topic) return []
          const bookmark = bookmarks[topic.id]
          return bookmark?.['block'] || bookmark?.['follow'] || bookmark?.['dismiss_recommendation']
            ? []
            : [topic]
        })
        .slice(0, 5)

      if (topics.length === 0) return null

      return (
        <RecommendedTopicsAsideContent
          topics={topics}
          initialBookmarks={bookmarks}
        />
      )
    },
  )
}
