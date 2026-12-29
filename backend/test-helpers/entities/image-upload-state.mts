import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { registerTestImageStorageObject } from './images-insert.mts'

export async function markTestImageUploadStaged(imageId: string): Promise<void> {
  await write(
    sql`/* markTestImageUploadStaged */
    UPDATE images
    SET upload_staged_at = CURRENT_TIMESTAMP,
        upload_source_deleted_at = NULL
    WHERE id = ${imageId}
  `,
  )
}

export async function setTestImageHashWhileProcessing(
  imageId: string,
  sha256: Buffer,
): Promise<string> {
  const { s3Key } = await registerTestImageStorageObject(sha256)
  await write(
    sql`/* setTestImageHashWhileProcessing */
    UPDATE images
    SET sha_256 = ${sha256},
        s3_key = ${s3Key},
        upload_started_at = CURRENT_TIMESTAMP
    WHERE id = ${imageId}
  `,
  )
  return s3Key
}

export async function recordTestImageUploadSourceAcknowledgement(
  query: TransactionQuery,
  imageId: string,
  deletedAt: Date,
): Promise<void> {
  await query(sql`/* recordTestImageUploadSourceAcknowledgement */
    UPDATE images
    SET upload_source_deleted_at = ${deletedAt}
    WHERE id = ${imageId} AND upload_source_deleted_at IS NULL
  `)
}
