import { readOptionalSection } from '@/components/shared/read-optional-section'
import { getTrendingTopics } from '@/lib/api/server'
import { getTranslations } from '@/lib/i18n/get-translations'
import { TrendingTopicsAsideContent } from './trending-topics-aside-content'

export async function TrendingTopicsAside() {
  const [t, data] = await Promise.all([
    getTranslations(),
    readOptionalSection(getTrendingTopics({ searchParams: { limit: 5 } }), 'trending-topics'),
  ])
  if (!data) return null
  const topics = data.results
    .slice(0, 5)
    .flatMap(r => (data.topics[r.id] ? [data.topics[r.id]!] : []))

  return (
    <TrendingTopicsAsideContent
      heading={t('extracted.asides.trendingTopicsAside.trendingTopics_e84e730e')}
      browseLabel={t('extracted.asides.trendingTopicsAside.browseAllTopics_44e4ba00')}
      topics={topics.map(topic => ({
        id: topic.id,
        name: topic.name,
        topic_type: topic.topic_type,
        slug: topic.slug,
      }))}
    />
  )
}
