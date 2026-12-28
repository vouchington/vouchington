import { afterAll } from 'vitest'
import {
  captureAttachedTestWorkers,
  createWorkerAttachmentLeakError,
  getUnexpectedAttachedTestWorkerQueueNames,
} from '@vouchington/worker-runtime/testing'

// Load last, after the intentional setup workers and before collecting the isolated file.
// Bun runs this preload's afterAll after file cleanup, even when collection fails.
const { Bun } = globalThis as unknown as { Bun: { main: string } }
const file = Bun.main
const baseline = await captureAttachedTestWorkers()
// oxlint-disable-next-line vitest/require-top-level-describe -- A preload must observe the entire file, including failed collection.
afterAll(async () => {
  if (Bun.main !== file) {
    throw new Error('Worker attachment checks require Bun file isolation. Remove --no-isolate.')
  }
  const queues = await getUnexpectedAttachedTestWorkerQueueNames(baseline)
  if (queues.length) throw createWorkerAttachmentLeakError(queues)
})
