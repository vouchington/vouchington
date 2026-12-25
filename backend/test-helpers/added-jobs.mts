type AddedJob = { name: string; data: unknown }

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
    close: () => queue.off('added', onAdded),
    waitFor: (matches: (job: AddedJob) => boolean) => {
      if (added.some(matches)) return Promise.resolve()
      return new Promise<void>(resolve => {
        waiters.push({ matches, resolve })
      })
    },
  }
}

/** Matches the language detection job of one RSS feed item. */
export function rssFeedItemLanguageJobFor(id: string) {
  return (job: AddedJob) =>
    job.name === 'content-analysis.rss_feed_item' &&
    typeof job.data === 'object' &&
    job.data !== null &&
    'id' in job.data &&
    job.data.id === id
}
