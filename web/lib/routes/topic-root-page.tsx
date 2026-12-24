import { notFound, redirect } from 'next/navigation'
import { getTopic } from '@/lib/api/server'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getDefaultTopicSubpage } from '@ts-shared/utils/topic-default-subpage'

export function createTopicRootPage(slug: string) {
  async function TopicRootPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params
    const topicData = await getTopic(id)
    if (!topicData) notFound()

    const { topic, topic_metrics: metrics } = topicData
    const defaultSubpage = getDefaultTopicSubpage(metrics, topic)
    redirect(`/${slug}/${topic.slug}/${defaultSubpage}`)
  }

  return { generateMetadata: () => createNoIndexMetadata(), default: TopicRootPage }
}
