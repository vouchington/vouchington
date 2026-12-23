import { MAX_IMAGE_EMBEDDING_BYTES } from '@services/embeddings/batch/input-size-limits'
import { createPendingScan, type PendingScanOptions } from './scan-options.mts'
import { read } from '@data-stores/psql'
import { readKeysetPages, type KeysetPagesResult } from '@data-stores/psql/keyset-pages'
import { transformImage } from '@vouchington/image-resize'
import { freezeImageUpload, MAX_IMAGE_UPLOAD_BYTES } from '@services/images/freeze-upload'
import { getImageFromS3 } from '@services/images/s3'
import { getDeployEnvironment } from '@ts-shared/deploy-environment'
import { activeBatchMembershipExistsClause } from '@services/embeddings/batch/membership-targets'
import { BatchFileBuilder } from '../orchestrator/file-builder.mts'

const MAX_IMAGE_EMBEDDING_PIXELS = 24_000_000
const MAX_IMAGE_EMBEDDING_DIMENSION = 1024

type PendingImage = {
  id: string
  s3_key: string
  sha_256: Buffer
}

type ImageReadDependencies = {
  getImageFromS3: typeof getImageFromS3
}

const defaultImageReadDependencies: ImageReadDependencies = { getImageFromS3 }

const PENDING_IMAGE_ELIGIBILITY = `deleted_at IS NULL AND quarantine_pending_at IS NULL
    AND openai_omni_moderation_created_at IS NOT NULL AND is_flagged_by_openai_omni_moderation = FALSE
    AND gemini_embedding_2_embedding_created_at IS NULL
    AND NOT ${activeBatchMembershipExistsClause('images', 'images.id')}`

/**
 * The replayed and then the newly scanned images, newest first. Each page's query finishes before
 * its images are yielded, so the consumer holds no connection while it downloads and resizes them.
 */
export async function* streamPendingImages(
  options: PendingScanOptions = {},
): AsyncGenerator<PendingImage, void, unknown> {
  const cursor = options.cursor ?? { sweepStartedAt: new Date().toISOString() }
  const scan = createPendingScan({ ...options, cursor }, true)
  const pendingIds = options.cursor?.pendingImageIds ?? []
  const imageIds = options.imageIds ?? null
  let replayed = 0
  const replayedIds = new Set<string>()
  let replayHasMore = true
  const replayCursor = () => ({
    ...cursor,
    pendingImageIds: replayHasMore ? pendingIds.filter(id => !replayedIds.has(id)) : [],
  })
  // A consumer that stops early leaves hasMore true, with the last image it took.
  let scanStarted = false
  let scanHasMore = true
  let lastScanned: PendingImage | undefined
  try {
    if (pendingIds.length) {
      const pages = readKeysetPages<PendingImage>({
        batchSize: scan.limits.batchSize,
        maxRows: Math.min(pendingIds.length, scan.limits.maxRows),
        readPage: async (after, limit) => {
          const { rows } = await read<PendingImage>(
            `/* replayPendingEmbeddingImages */ SELECT id, s3_key, sha_256 FROM images
            WHERE id < $1::uuid AND id = ANY($2::uuid[]) AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))
              AND ${PENDING_IMAGE_ELIGIBILITY} ORDER BY id DESC LIMIT $4`,
            [after?.id ?? scan.upperId, pendingIds, imageIds, limit],
          )
          return rows
        },
      })
      replayHasMore = yield* yieldPageRows(pages, image => {
        replayed += 1
        replayedIds.add(image.id)
      })
    }
    const remaining = scan.limits.maxRows - replayed
    if (remaining === 0) return

    scanStarted = true
    const pages = readKeysetPages<PendingImage>({
      batchSize: scan.limits.batchSize,
      maxRows: remaining,
      readPage: (after, limit) =>
        readPendingImagePage({
          upperId: scan.upperId,
          afterId: after?.id ?? scan.afterId,
          excludedIds: pendingIds,
          imageIds,
          limit,
        }),
    })
    scanHasMore = yield* yieldPageRows(pages, image => {
      lastScanned = image
    })
  } finally {
    if (scanStarted) scan.complete({ hasMore: scanHasMore, lastRow: lastScanned })
    else options.onComplete?.({ hasMore: true, cursor: replayCursor() })
  }
}

/** Yields each page's rows one at a time and returns whether the walk left rows unread. */
async function* yieldPageRows(
  pages: AsyncGenerator<PendingImage[], KeysetPagesResult<PendingImage>, void>,
  onRow: (image: PendingImage) => void,
): AsyncGenerator<PendingImage, boolean, unknown> {
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- each page starts after the previous page's last row
    const page = await pages.next()
    if (page.done) return page.value.hasMore
    for (const image of page.value) {
      onRow(image)
      yield image
    }
  }
}

async function readPendingImagePage(page: {
  upperId: string
  afterId: string | null
  excludedIds: readonly string[]
  imageIds: readonly string[] | null
  limit: number
}): Promise<PendingImage[]> {
  const { rows } = await read<PendingImage>(
    `/* streamPendingImages */ SELECT id, s3_key, sha_256 FROM images
    WHERE id < $1::uuid AND ($2::uuid IS NULL OR id < $2::uuid)
      AND NOT (id = ANY($3::uuid[])) AND ($4::uuid[] IS NULL OR id = ANY($4::uuid[]))
      AND ${PENDING_IMAGE_ELIGIBILITY} ORDER BY id DESC LIMIT $5`,
    [page.upperId, page.afterId, page.excludedIds, page.imageIds, page.limit],
  )
  return rows
}

export async function addImageToBatch(
  fileBuilder: BatchFileBuilder,
  image: PendingImage,
  maxInputSizeMB: number,
  dependencyOverrides: Partial<ImageReadDependencies> = {},
): Promise<boolean> {
  const dependencies = { ...defaultImageReadDependencies, ...dependencyOverrides }
  const response = await dependencies.getImageFromS3(getDeployEnvironment(), image.s3_key)
  const bytes = await createVertexImageBytes(response.Body, image.id)

  return fileBuilder.addImageIfFits(
    {
      entity_id: image.id,
      image_sha_256: image.sha_256,
      format: 'jpeg',
      bytes: bytes.toString('base64'),
    },
    maxInputSizeMB,
  )
}

async function createVertexImageBytes(body: unknown, imageId: string): Promise<Buffer> {
  const source = await freezeImageUpload(body as AsyncIterable<Uint8Array>, {
    maxBytes: MAX_IMAGE_UPLOAD_BYTES,
  })
  try {
    const bytes = await transformImage(source.filename, {
      width: MAX_IMAGE_EMBEDDING_DIMENSION,
      height: MAX_IMAGE_EMBEDDING_DIMENSION,
      format: 'jpeg',
      quality: 80,
      progressive: true,
      maxInputPixels: MAX_IMAGE_EMBEDDING_PIXELS,
    })
    if (bytes.byteLength > MAX_IMAGE_EMBEDDING_BYTES) {
      throw new Error(`Image ${imageId} exceeds Vertex embedding input limit after conversion`)
    }
    return bytes
  } finally {
    await source.cleanup()
  }
}
