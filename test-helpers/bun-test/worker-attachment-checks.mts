import type { getUnexpectedAttachedTestWorkerQueueNames } from '@vouchington/worker-runtime/testing'

// The preload retains a reference to every queue registry across vi.resetModules().
export const workerAttachmentChecks = new Set<typeof getUnexpectedAttachedTestWorkerQueueNames>()
