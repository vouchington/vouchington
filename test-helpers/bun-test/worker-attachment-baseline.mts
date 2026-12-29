import {
  captureAttachedTestWorkers,
  createWorkerAttachmentLeakError,
  getUnexpectedAttachedTestWorkerQueueNames,
} from '@vouchington/worker-runtime/testing'
import { workerAttachmentChecks } from './worker-attachment-checks.mts'

export async function captureWorkerBaseline() {
  const baseline = await captureAttachedTestWorkers()
  workerAttachmentChecks.add(getUnexpectedAttachedTestWorkerQueueNames)
  return async () => {
    const queues = new Set<string>()
    for (const check of workerAttachmentChecks) {
      const allowed =
        check === getUnexpectedAttachedTestWorkerQueueNames ? baseline : new Set<string>()
      for (const name of await check(allowed)) queues.add(name)
    }
    if (queues.size) throw createWorkerAttachmentLeakError([...queues].toSorted())
  }
}
