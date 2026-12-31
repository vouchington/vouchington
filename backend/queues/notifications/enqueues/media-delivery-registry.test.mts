import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { background as notifications } from '@queues/background/queues'
import {
  enqueueBulkApplyMediaDeliveryRegistryRecordGenerations,
  enqueueReconcileMediaDeliveryRegistry,
  enqueueSyncMediaDeliveryRegistryImages,
} from './media-delivery-registry.mts'

describe('media delivery registry enqueue wiring', () => {
  it('enqueues per-image sync jobs with simple dedup and generation-keyed apply jobs', async () => {
    const imageA = randomUUID()
    const imageB = randomUUID()
    await enqueueSyncMediaDeliveryRegistryImages([])
    await enqueueSyncMediaDeliveryRegistryImages([imageA, imageA, imageB])
    for (const imageId of [imageA, imageB]) {
      const jobs = await notifications.searchJobs({
        name: 'notifications.processSyncMediaDeliveryRegistryImage',
        data: { imageId },
      })
      expect(jobs).toHaveLength(1)
      expect(jobs[0]?.opts.deduplication).toEqual({
        id: `media-delivery-registry-image:${imageId}`,
        mode: 'simple',
      })
    }
    const recordId = randomUUID()
    await enqueueBulkApplyMediaDeliveryRegistryRecordGenerations([
      { mediaDeliveryRegistryRecordId: recordId, generation: '1' },
      { mediaDeliveryRegistryRecordId: recordId, generation: '2' },
    ])
    const applyJobs = await notifications.searchJobs({
      name: 'notifications.processApplyMediaDeliveryRegistryRecord',
      data: { mediaDeliveryRegistryRecordId: recordId },
    })
    expect(
      applyJobs
        .map(job => job.opts.deduplication)
        .toSorted((a, b) => (a?.id ?? '').localeCompare(b?.id ?? '')),
    ).toEqual([
      { id: `media-delivery-registry:${recordId}:1`, mode: 'simple' },
      { id: `media-delivery-registry:${recordId}:2`, mode: 'simple' },
    ])
    await enqueueReconcileMediaDeliveryRegistry()
    const reconcileJobs = await notifications.searchJobs({
      name: 'notifications.processReconcileMediaDeliveryRegistry',
    })
    expect(
      reconcileJobs.some(
        job =>
          job.opts.deduplication?.id === 'media-delivery-registry-reconciliation' &&
          job.opts.deduplication?.mode === 'throttle' &&
          job.opts.deduplication?.ttl === 300_000,
      ),
    ).toBe(true)
  })
})
