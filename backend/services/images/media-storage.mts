import {
  DeleteObjectCommand,
  DeleteObjectTaggingCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { S3ImageUploadsClient, browserS3Url, isLocalS3 } from '@modules/aws'
export type MediaInput = { content_type: string; content_length: number }

function location(id: string) {
  const Bucket = process.env.S3_BUCKET_PRIVATE_MEDIA
  if (!Bucket) throw new Error('Private media bucket is not configured')
  return { Bucket, Key: `uploads/${id}` }
}

/* no-mistakes: integration=aws */
export async function signMediaPut(id: string, input: MediaInput) {
  const command = new PutObjectCommand({
    ...location(id),
    ContentLength: input.content_length,
    ContentType: input.content_type,
    IfNoneMatch: '*',
    Tagging: 'pending=true',
  })
  return browserS3Url(
    await getSignedUrl(S3ImageUploadsClient, command, {
      expiresIn: 900,
      signableHeaders: new Set(['content-length', 'content-type', 'if-none-match']),
      unhoistableHeaders: new Set(['x-amz-tagging']),
    }),
  )
}

/* no-mistakes: integration=aws */
export async function readMediaObject(id: string): Promise<{ Body: AsyncIterable<Uint8Array> }> {
  const { Body } = await S3ImageUploadsClient.send(new GetObjectCommand(location(id)), {
    abortSignal: AbortSignal.timeout(90000),
  })
  if (!Body || !(Symbol.asyncIterator in Body)) throw new Error('Missing media body')
  return { Body }
}

/* no-mistakes: integration=aws */
export function retainMediaObject(id: string) {
  return S3ImageUploadsClient.send(new DeleteObjectTaggingCommand(location(id)))
}

/* no-mistakes: integration=aws */
export function removeMediaObject(id: string) {
  return S3ImageUploadsClient.send(new DeleteObjectCommand(location(id)))
}

/* no-mistakes: integration=aws */
export async function listMediaPosterKeys(id: string, limit: number) {
  const { Bucket } = location(id)
  const { Contents } = await S3ImageUploadsClient.send(
    new ListObjectsV2Command({ Bucket, Prefix: `derived/${id}/`, MaxKeys: 100 }),
  )
  return (Contents ?? [])
    .map(object => object.Key)
    .filter((key): key is string => Boolean(key?.includes('-poster.')))
    .toSorted()
    .slice(0, limit)
}

/** External providers cannot fetch a private loopback URL. */
/* no-mistakes: integration=aws */
export async function getMediaModerationUrl(key: string) {
  const Bucket = process.env.S3_BUCKET_PRIVATE_MEDIA
  if (!Bucket) throw new Error('Private media bucket is not configured')
  const command = new GetObjectCommand({ Bucket, Key: key })
  if (isLocalS3()) {
    const { Body, ContentType } = await S3ImageUploadsClient.send(command, {
      abortSignal: AbortSignal.timeout(20000),
    })
    if (!Body) throw new Error('Missing moderation frame body')
    const bytes = await Body.transformToByteArray()
    const type = ContentType?.startsWith('image/') ? ContentType : 'image/jpeg'
    return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
  }
  return getSignedUrl(S3ImageUploadsClient, command, { expiresIn: 300 })
}

/* no-mistakes: integration=aws */
export async function purgeDerived(id: string) {
  const { Bucket } = location(id)
  const { Contents, IsTruncated } = await S3ImageUploadsClient.send(
    new ListObjectsV2Command({ Bucket, Prefix: `derived/${id}/`, MaxKeys: 100 }),
  )
  if (Contents?.length) {
    const result = await S3ImageUploadsClient.send(
      new DeleteObjectsCommand({
        Bucket,
        Delete: { Objects: Contents.map(({ Key }) => ({ Key })) },
      }),
    )
    if (result.Errors?.length) throw new Error('Could not remove media outputs')
  }
  return !IsTruncated
}
