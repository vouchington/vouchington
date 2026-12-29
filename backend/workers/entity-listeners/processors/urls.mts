import { enqueueMissingHackerNewsLookups } from '@services/urls/hacker-news-lookup-enqueue'
import { getUrlById } from '@services/urls/get'
import { getOrCreateCrawlerForHostname } from '@services/crawlers/get-or-create'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { getFirstPathSegment } from '@ts-shared/utils/urls'
import { enqueueBulkBoilerplateRemoval } from '@queues/crawl-dispatch/enqueues/boilerplate'

export const processUrlCreated = async (
  { id }: { id: string },
  options: Parameters<typeof getUrlById>[1] = {},
) => {
  const url = await getUrlById(id, options)
  if (!url) throw new ReplicaRowMissingError('url', id)

  await enqueueMissingHackerNewsLookups([id], { readOnly: true })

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
