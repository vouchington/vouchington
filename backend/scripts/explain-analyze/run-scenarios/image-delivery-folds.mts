import { imageIdRead } from '../plan-index-reads.mts'
import { beginTransaction } from '@data-stores/psql'
import { assertImagesReadyForSurface } from '@services/media-delivery-safety'
import { lockPostImageAdmission } from '@services/posts/prepare-locked-image-update'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

type Transaction = Awaited<ReturnType<typeof beginTransaction>>

// Seeded by seedViewPostsHydration: ready images (tag d1), two per post (tag 05), one placement each.
const imageIds = (count: number) => Array.from({ length: count }, (_, i) => seedUuid(i, 'd1'))

// Each folded statement runs its production caller inside a rolled-back transaction, so the
// transaction-local delivery contract holds and no lock outlives the capture.
async function inRolledBackTransaction(work: (tx: Transaction) => Promise<unknown>) {
  await using transaction = await beginTransaction()
  await work(transaction)
  await transaction.rollback()
}

// Share-lock and readiness check for ten images by primary key, with the authority marker.
async function runImagesReadyForSurface(): Promise<void> {
  registerScenarioContract('image-ready-for-surface', {
    expectations: [
      imageIdRead,
      { kind: 'usesIndexes', indexes: ['images_pkey'] },
      { kind: 'maxProcessedRows', relation: 'images', max: 12 },
    ],
  })
  await runAndCapture(
    'image-ready-for-surface',
    () => inRolledBackTransaction(tx => assertImagesReadyForSurface(imageIds(10), tx)),
    undefined,
    'assertImagesReadyForSurface',
  )
}

// The post-image admission share lock folds the authority marker into its images read.
async function runPostImageLock(): Promise<void> {
  registerScenarioContract('post-image-lock', {
    expectations: [
      imageIdRead,
      { kind: 'usesIndexes', indexes: ['images_pkey'] },
      { kind: 'maxProcessedRows', relation: 'images', max: 12 },
    ],
  })
  await runAndCapture(
    'post-image-lock',
    () => inRolledBackTransaction(tx => lockPostImageAdmission(tx, imageIds(10))),
    undefined,
    'setPostImages:lockImages',
  )
}

export async function runImageDeliveryFoldScenarios(): Promise<void> {
  await runImagesReadyForSurface()
  await runPostImageLock()
}
