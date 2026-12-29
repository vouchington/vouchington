import { readFile } from 'node:fs/promises'
import type { MediaBody } from '@vouchington/media'
import { freezeImageUpload } from './freeze-upload.mts'
import {
  GetObjectCommand,
  CopyObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { isLocalS3, getS3EnvironmentKey, S3Buckets, S3ImagesClient } from '@modules/aws'
import { getS3DeleteBatchSize } from '@modules/aws/s3-delete-work-limits'
import { getDeployEnvironment } from '@ts-shared/deploy-environment'

interface ImageRecord {
  id?: string
  s3_key?: string
  hash?: Buffer
  sha_256?: Buffer | null
  upload_staged_at?: Date | null
}

/* no-mistakes: integration=aws */
export async function deleteImagesFromS3(images: ImageRecord[], batchSize = 1000): Promise<void> {
  const limit = getS3DeleteBatchSize(batchSize)
  const objects = images.map(image => {
    const key = image.s3_key || (image.hash || image.sha_256)?.toString('hex')
    if (!key) throw new Error('No S3 key or hash provided for deletion')
    return { Key: key }
  })
  if (objects.length === 0) return

  const errors: Error[] = []
  for (let offset = 0; offset < objects.length; offset += limit) {
    const chunk = objects.slice(offset, offset + limit)
    try {
      // oxlint-disable-next-line no-await-in-loop -- S3 accepts at most 1,000 objects per delete request, and every bounded chunk must be attempted.
      const result = await S3ImagesClient.send(
        new DeleteObjectsCommand({
          Bucket: S3Buckets.images,
          Delete: { Objects: chunk, Quiet: true },
        }),
      )
      errors.push(
        ...(result.Errors ?? []).map(
          error =>
            new Error(
              `Failed to delete image ${error.Key ?? 'unknown'}: ${error.Message ?? error.Code}`,
            ),
        ),
      )
    } catch (err) {
      errors.push(err instanceof Error ? err : new Error(String(err)))
    }
  }
  if (errors.length > 0) {
    throw new AggregateError(errors, 'Failed to delete one or more images from S3')
  }
}

/* no-mistakes: integration=aws */
export const getImageFromS3 = async (env: string, key: string) => {
  const bucket = getImageReadBucket(env)

  return S3ImagesClient.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  )
}

/** External providers cannot fetch a private loopback URL. */
/* no-mistakes: integration=aws */
export async function getImageModerationUrl(key: string): Promise<string> {
  const command = new GetObjectCommand({ Bucket: S3Buckets.images, Key: key })
  if (!isLocalS3()) return getSignedUrl(S3ImagesClient, command, { expiresIn: 300 })

  const { Body, ContentType } = await S3ImagesClient.send(command)
  if (!Body) throw new Error('Missing moderation image body')
  const image = await freezeImageUpload(Body as unknown as MediaBody)
  try {
    if (!ContentType?.startsWith('image/')) throw new Error('Missing moderation image type')
    return `data:${ContentType};base64,${await readFile(image.filename, 'base64')}`
  } finally {
    await image.cleanup()
  }
}

/* no-mistakes: integration=aws */
export async function copyImageToQuarantine(image: { s3_key: string }): Promise<void> {
  await S3ImagesClient.send(
    new CopyObjectCommand({
      Bucket: S3Buckets.quarantine,
      Key: image.s3_key,
      CopySource: `${S3Buckets.images}/${image.s3_key}`,
    }),
  )
}

/* no-mistakes: integration=aws */
export async function deleteImageRenders(s3Key: string): Promise<void> {
  const list = await S3ImagesClient.send(
    new ListObjectsV2Command({
      Bucket: S3Buckets.renders,
      Prefix: `${s3Key}--`,
    }),
  )
  const objects = list.Contents?.filter(obj => obj.Key != null) ?? []
  if (objects.length === 0) return
  await S3ImagesClient.send(
    new DeleteObjectsCommand({
      Bucket: S3Buckets.renders,
      Delete: {
        Objects: objects.map(obj => ({ Key: obj.Key! })),
        Quiet: true,
      },
    }),
  )
}

export function getImageReadBucket(env: string, currentEnv = getDeployEnvironment()): string {
  const requestedEnvKey = getS3EnvironmentKey(env)
  if (requestedEnvKey !== getS3EnvironmentKey(currentEnv)) {
    throw new Error('Cross-environment image reads are disabled')
  }
  return S3Buckets.images
}
