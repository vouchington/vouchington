import { backgroundCpu } from '@queues/background-cpu/queues'
import { waitForRealGlideEvent } from './real-glide-terminal-deadline.mts'

type AddedJob = { name: string; data: unknown }

/** A matcher that says which job it waits for. */
type AddedJobMatcher = ((job: AddedJob) => boolean) & { label: string }

type ObservableQueue = {
  on: (event: 'added', listener: (job: AddedJob) => void) => unknown
  off: (event: 'added', listener: (job: AddedJob) => void) => unknown
}

/** Records jobs as a queue accepts them, for work a caller queues without awaiting. */
export function observeAddedJobs(queue: ObservableQueue) {
  const added: AddedJob[] = []
  const waiters: Array<{ matches: (job: AddedJob) => boolean; resolve: () => void }> = []
  const onAdded = (job: AddedJob) => {
    added.push(job)
    for (const waiter of waiters) if (waiter.matches(job)) waiter.resolve()
  }
  queue.on('added', onAdded)
  return {
    added,
    close: () => queue.off('added', onAdded),
    /** A job that is never queued rejects with the matcher's label. */
    waitFor: (matches: AddedJobMatcher) => {
      if (added.some(matches)) return Promise.resolve()
      return waitForRealGlideEvent(
        new Promise<void>(resolve => {
          waiters.push({ matches, resolve })
        }),
        matches.label,
      )
    },
  }
}

/** Matches a language detection job whose batch holds the RSS feed item. */
export function rssFeedItemLanguageJobFor(id: string): AddedJobMatcher {
  const matches = (job: AddedJob) =>
    job.name === 'content-analysis.rss_feed_items' &&
    typeof job.data === 'object' &&
    job.data !== null &&
    'ids' in job.data &&
    Array.isArray(job.data.ids) &&
    job.data.ids.includes(id)
  return Object.assign(matches, { label: `language detection job of RSS feed item ${id}` })
}

/** Finds the queued language detection jobs whose batch holds the RSS feed item. */
export async function searchRssFeedItemLanguageJobs(id: string) {
  const jobs = await backgroundCpu.searchJobs({
    name: 'content-analysis.rss_feed_items',
    limit: 10_000,
  })
  return jobs.filter(rssFeedItemLanguageJobFor(id))
}
