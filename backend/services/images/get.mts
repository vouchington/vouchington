import { read, write, type QueryExecutor } from '@data-stores/psql'
import { isUUID } from '@modules/utils'
import type { ImageLookupRow, ImageUploadState } from './get-types.mts'

type GetImageOptions = {
  includeQuarantinePending?: boolean
}

/** Columns of an image row including its upload state; shared by the upload-state lookups. */
const IMAGE_UPLOAD_STATE_COLUMNS = `
      id,
      created_by_id,
      created_at,
      updated_at,
      deleted_at,
      deleted_by_id,
      data,
      sha_256,
      s3_key,
      upload_started_at,
      upload_promoted_at,
      upload_completed_at,
      upload_failed_at,
      upload_error,
      upload_staged_at,
      upload_source_deleted_at,
      quarantine_pending_at,
      quarantined_at,
      quarantine_s3_key,
      openai_omni_moderation_results,
      is_flagged_by_openai_omni_moderation,
      openai_omni_moderation_created_at
`

export const getImageByAny = async (
  string: string | Buffer,
  { includeQuarantinePending = false }: GetImageOptions = {},
): Promise<ImageLookupRow | null> => {
  if (!string || typeof string !== 'string' || !isUUID(string)) return null

  const filters = ['deleted_at IS NULL', 'id = $1']
  if (!includeQuarantinePending) filters.push('quarantine_pending_at IS NULL')

  const result = await read<ImageLookupRow>(
    `/* getImageByAny */
    SELECT
      id,
      created_by_id,
      created_at,
      updated_at,
      deleted_at,
      deleted_by_id,
      data,
      sha_256,
      s3_key,
      upload_staged_at,
      upload_source_deleted_at,
      quarantine_pending_at,
      quarantined_at,
      quarantine_s3_key,
      openai_omni_moderation_results,
      is_flagged_by_openai_omni_moderation,
      openai_omni_moderation_created_at
    FROM images
    WHERE ${filters.join(' AND ')}
    LIMIT 1
  `,
    [string],
  )

  return result.rows[0] || null
}

export const getImageById = async (
  id: string,
  includeDeleted = false,
  { includeQuarantinePending = false }: GetImageOptions = {},
): Promise<(ImageLookupRow & ImageUploadState) | null> => {
  const filters = []
  const values = []

  filters.push(`id = $${values.push(id)}`)

  if (!includeDeleted) {
    filters.push('deleted_at IS NULL')
  }
  if (!includeQuarantinePending) filters.push('quarantine_pending_at IS NULL')

  const result = await read<ImageLookupRow & ImageUploadState>(
    `/* getImageById */
    SELECT
      ${IMAGE_UPLOAD_STATE_COLUMNS}
    FROM images
    WHERE ${filters.join(' AND ')}
    LIMIT 1
  `,
    values,
  )

  return result.rows[0] || null
}

/** Read an image from the primary so workers do not observe a lagging replica immediately after completion. */
export const getImageByIdFromPrimary = async (
  id: string,
  includeDeleted = false,
  { includeQuarantinePending = false }: GetImageOptions = {},
): Promise<(ImageLookupRow & ImageUploadState) | null> => {
  const filters = [`id = $1`]
  if (!includeDeleted) {
    filters.push('deleted_at IS NULL')
  }
  if (!includeQuarantinePending) filters.push('quarantine_pending_at IS NULL')

  const result = await write<ImageLookupRow & ImageUploadState>(
    `/* getImageByIdFromPrimary */
    SELECT
      ${IMAGE_UPLOAD_STATE_COLUMNS}
    FROM images
    WHERE ${filters.join(' AND ')}
    LIMIT 1
  `,
    [id],
  )

  return result.rows[0] || null
}

export const getImageByUploaderAndHash = async (
  createdById: string,
  hash: Buffer,
  includeDeleted = false,
  { includeQuarantinePending = false }: GetImageOptions = {},
): Promise<(ImageLookupRow & ImageUploadState) | null> => {
  const filters = ['created_by_id = $1', 'sha_256 = $2']

  if (!includeDeleted) {
    filters.push('deleted_at IS NULL')
  }
  if (!includeQuarantinePending) filters.push('quarantine_pending_at IS NULL')

  const result = await write<ImageLookupRow & ImageUploadState>(
    `/* getImageByUploaderAndHash */
    SELECT
      ${IMAGE_UPLOAD_STATE_COLUMNS}
    FROM images
    WHERE ${filters.join(' AND ')}
    LIMIT 1
  `,
    [createdById, hash],
  )

  return result.rows[0] || null
}

/** Check across all accounts whether a file hash was previously flagged, quarantined, or deleted. */
export const hasFlaggedOrDeletedImageByHash = async (
  hash: Buffer,
  query: QueryExecutor = write,
): Promise<boolean> => {
  const { rows } = await query(
    `/* hasFlaggedOrDeletedImageByHash */
    SELECT 1
    FROM images
    WHERE sha_256 = $1
      AND (
        deleted_at IS NOT NULL
        OR quarantine_pending_at IS NOT NULL
        OR is_flagged_by_openai_omni_moderation IS TRUE
      )
    LIMIT 1
  `,
    [hash],
  )

  return rows.length > 0
}
