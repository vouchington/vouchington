import { beginTransaction, write } from '@data-stores/psql'
import onError from '@modules/on-error'
import { isUUID } from '@modules/utils'
import { repairFailedImageDeliveryMutation } from '@services/media-delivery-safety'
import { processImageDeletionPage, type ImageDeletionOptions } from './delete-page.mts'

export async function deleteImageById(
  imageId: string | Buffer,
  options: ImageDeletionOptions & { includeQuarantinePending?: boolean } = {},
) {
  const byId = typeof imageId === 'string' && isUUID(imageId)
  const digest = Buffer.isBuffer(imageId)
    ? imageId
    : typeof imageId === 'string' && /^[0-9a-f]{64}$/.test(imageId)
      ? Buffer.from(imageId, 'hex')
      : null
  if (!byId && !digest) return
  const { rows } = await write<{ id: string }>(
    `/* deleteImageById:resolve */
    SELECT id FROM images WHERE ${byId ? 'id' : 'sha_256'} = $1
      AND ($2::boolean OR quarantine_pending_at IS NULL) LIMIT 1`,
    [byId ? imageId : digest, options.includeQuarantinePending ?? false],
  )
  const image = rows[0]
  if (!image) return
  const fenced = await fenceDeletedImage(image.id, options).catch(async (err: unknown) => {
    await repairFailedImageDeliveryMutation({ imageIds: [image.id] }).catch(onError)
    throw err
  })
  if (fenced) await processImageDeletionPage(image.id, options)
}

async function fenceDeletedImage(imageId: string, options: ImageDeletionOptions): Promise<boolean> {
  await using transaction = await (options.beginTransaction ?? beginTransaction)()
  const result = await transaction(
    `/* deleteImageById:fence */
    UPDATE images
    SET deleted_at = CURRENT_TIMESTAMP
    WHERE id = $1
      AND deleted_at IS NULL
      AND (quarantine_pending_at IS NULL OR quarantined_at IS NOT NULL)`,
    [imageId],
  )
  if (result.rowCount === 1) {
    await transaction.commit()
    return true
  }
  const { rows } = await transaction<{
    deleted_at: Date | null
    quarantine_pending_at: Date | null
    quarantined_at: Date | null
  }>(
    `/* deleteImageById:fenceCheck */
    SELECT deleted_at, quarantine_pending_at, quarantined_at
    FROM images WHERE id = $1`,
    [imageId],
  )
  await transaction.commit()
  const current = rows[0]
  if (!current) return false
  // Keep the row eligible for quarantine-copy reconciliation if admission won the lookup race.
  if (current.quarantine_pending_at && !current.quarantined_at) return false
  return current.deleted_at !== null
}
