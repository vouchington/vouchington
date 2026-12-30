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
import { getDeployEnvironment } from '@ts-shared/deploy-environment'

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
  const response = await S3ImagesClient.send(
    new DeleteObjectsCommand({
      Bucket: S3Buckets.renders,
      Delete: {
        Objects: objects.map(obj => ({ Key: obj.Key! })),
        Quiet: true,
      },
    }),
  )
  if (response.Errors?.length) {
    const details = response.Errors.map(err => `${err.Key ?? 'unknown'}: ${err.Code ?? 'Error'}`)
    throw new Error(`Failed to delete image renders for ${s3Key}: ${details.join(', ')}`)
  }
}

export function getImageReadBucket(env: string, currentEnv = getDeployEnvironment()): string {
  const requestedEnvKey = getS3EnvironmentKey(env)
  if (requestedEnvKey !== getS3EnvironmentKey(currentEnv)) {
    throw new Error('Cross-environment image reads are disabled')
  }
  return S3Buckets.images
}
