import { createBackgroundBulkEnqueue, createBackgroundEnqueue } from '@queues/background/enqueues'
import type {
  ReconcileMediaDeliveryRegistryData,
  ReplayMediaDeliveryRegistryData,
  SyncMediaDeliveryRegistryImageData,
} from '@queues/background/enqueues/notifications-domain'
import {
  NOTIFICATIONS_APPLY_MEDIA_REGISTRY_RECORD_JOB,
  NOTIFICATIONS_RECONCILE_MEDIA_REGISTRY_JOB,
  NOTIFICATIONS_REPLAY_MEDIA_REGISTRY_JOB,
} from '@queues/background/enqueues/notifications-jobs'
import { NOTIFICATIONS_SYNC_MEDIA_REGISTRY_IMAGE_JOB } from '@queues/background/enqueues/sync-media-registry-image-job'
import type { EnqueueReturnType } from '@voucha/types'

export type {
  ReconcileMediaDeliveryRegistryData,
  ReplayMediaDeliveryRegistryData,
  SyncMediaDeliveryRegistryImageData,
}
const FIVE_MINUTES_MS = 5 * 60 * 1000

/** One batched add of apply-record jobs, each with its own per-record dedup id. */
export const enqueueBulkApplyMediaDeliveryRegistryRecords = createBackgroundBulkEnqueue(
  NOTIFICATIONS_APPLY_MEDIA_REGISTRY_RECORD_JOB,
  (mediaDeliveryRegistryRecordId: string) => ({
    data: { mediaDeliveryRegistryRecordId },
    opts: {
      deduplication: {
        id: `media-delivery-registry:${mediaDeliveryRegistryRecordId}`,
        mode: 'throttle' as const,
        ttl: FIVE_MINUTES_MS,
      },
    },
  }),
)
const enqueueReconcile = createBackgroundEnqueue(NOTIFICATIONS_RECONCILE_MEDIA_REGISTRY_JOB)

export function enqueueReconcileMediaDeliveryRegistry(): EnqueueReturnType {
  return enqueueReconcile(
    {},
    {
      deduplication: {
        id: 'media-delivery-registry-reconciliation',
        mode: 'throttle',
        ttl: FIVE_MINUTES_MS,
      },
    },
  )
}

export function enqueueContinueMediaDeliveryRegistryReconciliation(
  data: Extract<ReconcileMediaDeliveryRegistryData, { scanBefore: string }>,
): EnqueueReturnType {
  return enqueueReconcile(data, {
    deduplication: {
      id: `media-delivery-registry-continuation:${data.scanBefore}:${data.after}`,
      mode: 'throttle',
      ttl: FIVE_MINUTES_MS,
    },
  })
}

export function enqueueContinueMediaDeliveryRegistryStaging(
  staging: NonNullable<ReconcileMediaDeliveryRegistryData['staging']>,
): EnqueueReturnType {
  return enqueueReconcile(
    { staging },
    {
      deduplication: {
        id: `media-delivery-registry-staging:${staging.scanBefore}:${staging.after.placement_id}:${staging.after.placement_revision}:${staging.after.image_id}`,
        mode: 'throttle',
        ttl: FIVE_MINUTES_MS,
      },
    },
  )
}

const enqueueReplay = createBackgroundEnqueue(NOTIFICATIONS_REPLAY_MEDIA_REGISTRY_JOB)

export function enqueueReplayMediaDeliveryRegistry(
  data: ReplayMediaDeliveryRegistryData,
): EnqueueReturnType {
  return enqueueReplay(data, {
    deduplication: {
      id: `media-delivery-registry-replay:${data.actorUserId}:${data.after ?? 'start'}`,
      mode: 'throttle',
      ttl: FIVE_MINUTES_MS,
    },
  })
}

/** One batched add of apply-record jobs keyed by record generation so a rapid retirement runs. */
export const enqueueBulkApplyMediaDeliveryRegistryRecordGenerations = createBackgroundBulkEnqueue(
  NOTIFICATIONS_APPLY_MEDIA_REGISTRY_RECORD_JOB,
  (record: { mediaDeliveryRegistryRecordId: string; generation: string }) => ({
    data: { mediaDeliveryRegistryRecordId: record.mediaDeliveryRegistryRecordId },
    opts: {
      deduplication: {
        id: `media-delivery-registry:${record.mediaDeliveryRegistryRecordId}:${record.generation}`,
        mode: 'simple' as const,
      },
    },
  }),
)

const enqueueBulkSyncMediaRegistryImage = createBackgroundBulkEnqueue(
  NOTIFICATIONS_SYNC_MEDIA_REGISTRY_IMAGE_JOB,
  (imageId: string) => ({
    data: { imageId },
    opts: {
      deduplication: {
        id: `media-delivery-registry-image:${imageId}`,
        mode: 'simple' as const,
      },
    },
  }),
)

export function enqueueSyncMediaDeliveryRegistryImages(
  imageIds: readonly string[],
): EnqueueReturnType {
  const unique = [...new Set(imageIds.filter(Boolean))]
  return enqueueBulkSyncMediaRegistryImage(unique)
}

const enqueueSyncMediaRegistryImage = createBackgroundEnqueue(
  NOTIFICATIONS_SYNC_MEDIA_REGISTRY_IMAGE_JOB,
)

export function enqueueContinueSyncMediaDeliveryRegistryImage(
  data: SyncMediaDeliveryRegistryImageData,
): EnqueueReturnType {
  const id = data.afterRecordId
    ? `media-delivery-registry-image-apply:${data.imageId}:${data.afterRecordId}`
    : data.after
      ? `media-delivery-registry-image-staging:${data.imageId}:${data.scanBefore ?? ''}:${data.after.placement_id}:${data.after.placement_revision}`
      : `media-delivery-registry-image:${data.imageId}`
  return enqueueSyncMediaRegistryImage(data, { deduplication: { id, mode: 'simple' } })
}
