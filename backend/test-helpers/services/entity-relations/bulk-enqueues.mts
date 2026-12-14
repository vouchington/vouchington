import { vi } from 'vitest'
import { backgroundQueue } from '../../shared-background-queue.mts'
import { removeEnqueuedJobs } from '../../queue-jobs.mts'

/** Observe real bulk adds and remove only jobs returned by this test’s calls. */
export function trackBulkEnqueues() {
  const addBulk = vi.spyOn(backgroundQueue, 'addBulk')
  const pending = () =>
    addBulk.mock.results.flatMap(result => (result.type === 'return' ? [result.value] : []))
  return {
    settle: async () => {
      await Promise.all(pending())
    },
    remove: (name: string) => removeEnqueuedJobs(pending(), name),
  }
}
