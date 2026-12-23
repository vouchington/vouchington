import { readOptionalSection } from '@/components/shared/read-optional-section'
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
  const reads = Promise.all([rssFeeds, request]).catch(() => null)
  // The layout reports a failed feeds read, and `observeSectionRequest` a streaming viewer's
  // hostnames. Only a page that does not stream still has the hostnames read to report.
  if (!stream) await readOptionalSection(request, 'topic-sources')
  const result = await reads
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
