import { notFound, redirect } from 'next/navigation'
import { pageHasContinuation } from '@vouchington/api-client'
import { toTopicExperiencePage } from '@/components/topics/topic-experience-rows'
import { getListSearchErrorMessage } from '@/lib/api/list-search-error'
import { getPosts, getTopic } from '@/lib/api/server'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getDefaultTopicSubpage } from '@ts-shared/utils/topic-default-subpage'

export function createTopicRootPage(slug: string) {
  async function TopicRootPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params
    const topicData = await getTopic(id)
    if (!topicData) notFound()

    const { topic, topic_metrics: metrics } = topicData
    let defaultSubpage = getDefaultTopicSubpage(metrics, topic)
    if (defaultSubpage === 'experiences' && metrics?.viewer_count) {
      const response = await getPosts({
        searchParams: {
          experience_topic: topic.id,
          post_types: 'experience',
          sort: 'new',
          limit: 25,
        },
      }).catch((err: unknown) => {
        if (!getListSearchErrorMessage(err)) throw err
        return null
      })
      const firstPage = response && toTopicExperiencePage(response)
      if (firstPage && firstPage.results.length === 0 && !pageHasContinuation(firstPage.page_info))
        defaultSubpage = getDefaultTopicSubpage(metrics, topic, false)
    }
    redirect(`/${slug}/${topic.slug}/${defaultSubpage}`)
  }

  return { generateMetadata: createNoIndexMetadata, default: TopicRootPage }
}
