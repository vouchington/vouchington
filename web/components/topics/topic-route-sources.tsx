import { getHostnames } from '@/lib/api/server/hostnames'
import type { getTranslations } from '@/lib/i18n/get-translations'
import type { RssFeedsListResponseBody } from '@/types/api-responses'
import { TopicSourcesAside } from './topic-sources-aside'

interface Props {
  topicId: string
  t: Awaited<ReturnType<typeof getTranslations>>
  rssFeeds: RssFeedsListResponseBody
}

export async function TopicRouteSources({ topicId, t, rssFeeds }: Props) {
  const hostnames = await getHostnames({
    searchParams: { topic: topicId, include_descendants: true, limit: 6 },
  })
  return (
    <TopicSourcesAside
      t={t}
      rssFeeds={rssFeeds}
      hostnames={hostnames}
    />
  )
}
