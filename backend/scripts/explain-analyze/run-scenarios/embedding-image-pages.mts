import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { streamPendingImages } from '@services/embeddings-batch/entities/images'
import { createTestUser } from '@voucha/test-helpers'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const PENDING_IMAGES = 2_000
const PAGE_ROWS = 100

/** A resumed page of the image embedding sweep, and a full replay of carried-over images. */
export async function runEmbeddingImagePageScenarios(): Promise<void> {
  const ids = await seedPendingImages((await createTestUser()).id)
  const sweepStartedAt = new Date(Date.now() + 60_000).toISOString()
  const pages = [
    ['pending-embedding-images-page-resumed', { sweepStartedAt, afterId: ids[1000] }],
    [
      'pending-embedding-images-replay-page',
      { sweepStartedAt, pendingImageIds: ids.slice(500, 500 + PAGE_ROWS) },
    ],
  ] as const
  for (const [scenario, cursor] of pages) {
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation: 'images', max: 121 },
        { kind: 'usesIndexes', indexes: ['images_pkey'], noSort: true },
      ],
    })
    await runAndCapture(scenario, async () => {
      let count = 0
      for await (const _ of streamPendingImages({
        cursor,
        // A replay of exactly the row cap runs no scan after it.
        limits: { batchSize: PAGE_ROWS, maxRows: PAGE_ROWS },
      }))
        count++
      assert.equal(count, PAGE_ROWS)
    })
  }
}

/** Moderated images with no embedding, returned newest first. */
async function seedPendingImages(userId: string): Promise<string[]> {
  const { rows } = await write<{ id: string }>(
    `/* seedExplainPendingEmbeddingImages */
    INSERT INTO images (
      created_by_id, sha_256, upload_started_at, upload_completed_at, data, s3_key,
      openai_omni_moderation_results, is_flagged_by_openai_omni_moderation,
      openai_omni_moderation_created_at
    )
    SELECT $1::uuid, sha256(convert_to(gen_random_uuid()::text, 'UTF8')), NOW(), NOW(), '{}',
      'explain/' || gen_random_uuid(), '[]'::jsonb, FALSE, NOW()
    FROM generate_series(1, $2)
    RETURNING id`,
    [userId, PENDING_IMAGES],
  )
  await write('/* analyzeExplainPendingEmbeddingImages */ ANALYZE images')
  return rows
    .map(row => row.id)
    .toSorted()
    .toReversed()
}
