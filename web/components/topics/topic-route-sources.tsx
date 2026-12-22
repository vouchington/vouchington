import { observeSectionRequest, sectionError } from '@/components/shared/stream-section'
import { getHostnames } from '@/lib/api/server/hostnames'
import type { getTranslations } from '@/lib/i18n/get-translations'
import type { RssFeedsListResponseBody } from '@/types/api-responses'
import { TopicSourcesAside } from './topic-sources-aside'

interface Props {
  topicId: string
  t: Awaited<ReturnType<typeof getTranslations>>
  stream: boolean
  rssFeeds: Promise<RssFeedsListResponseBody>
}

export async function TopicRouteSources({ topicId, t, rssFeeds, stream }: Props) {
  const request = getHostnames({
    searchParams: { topic: topicId, include_descendants: true, limit: 6 },
  })
  if (stream) observeSectionRequest(request, 'topic-hostnames')
  const result = await Promise.all([rssFeeds, request]).catch((err: unknown) => {
    if (!stream) throw err
    return null
  })
  if (!result) return sectionError(t)
  const [feeds, hostnames] = result
  return (
    <TopicSourcesAside
      t={t}
      rssFeeds={feeds}
      hostnames={hostnames}
    />
  )
}
