import { enqueueMissingHackerNewsLookups } from '@services/urls/hacker-news-lookup-enqueue'
import { getUrlById } from '@services/urls/get'
import { getOrCreateCrawlerForHostname } from '@services/crawlers'
import { getFirstPathSegment } from '@ts-shared/utils/urls'
import { enqueueBulkBoilerplateRemoval } from '@queues/crawl-dispatch/enqueues/boilerplate'

export const processUrlCreated = async (
  { id }: { id: string },
  options: Parameters<typeof getUrlById>[1] = {},
) => {
  // Both reads look up the URL whose insert enqueued this job, so neither may lag.
  await enqueueMissingHackerNewsLookups([id], { readOnly: false })

  const url = await getUrlById(id, { readOnly: false, ...options })
  if (!url) return

  if (url.hostname.is_blocked || !url.hostname.is_crawlable) return

  await getOrCreateCrawlerForHostname(null, url.hostname.id, options)

  await triggerBoilerplateRemoval(url.hostname.id, url.pathname)
}

async function triggerBoilerplateRemoval(hostnameId: string, pathname: string) {
  const parentPath = getFirstPathSegment(pathname)
  if (parentPath !== null) {
    await enqueueBulkBoilerplateRemoval([{ hostnameId, parentPath }])
  }
}
