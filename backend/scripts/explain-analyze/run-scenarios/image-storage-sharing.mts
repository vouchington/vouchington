import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { readRetiredImageStoragePage } from '@services/images/cleanup-upload-queries'
import { retireImageStorageObjectIfUnused } from '@services/images/storage-objects'
import { listFlaggedImageHashPage } from '@services/openai-moderation/delete-flagged'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const PAGE_SIZE = 25

/** Covers the live-use check by hash, retired-row page, and flagged-hash page. */
export async function runImageStorageSharingScenarios(): Promise<void> {
  const hash = randomBytes(32)
  registerScenarioContract('image-storage-live-use-by-hash', {
    expectations: [{ kind: 'usesIndexes', indexes: ['idx_images__sha_256_id'] }],
  })
  await runAndCapture(
    'image-storage-live-use-by-hash',
    async () => {
      await using transaction = await beginTransaction()
      const { rows } = await transaction<{ id: string; s3_key: string }>(
        `/* seedImageStorageLiveUseExplain */
        WITH minted AS (SELECT uuidv7() AS id)
        INSERT INTO image_storage_objects (id, sha_256, s3_key)
        SELECT id, $1, encode($1, 'hex') || '-' || id::text FROM minted
        RETURNING id, s3_key`,
        [hash],
      )
      const result = await retireImageStorageObjectIfUnused(rows[0]!.s3_key, { query: transaction })
      assert.equal(result.retired, true)
      await transaction.rollback()
    },
    undefined,
    'retireImageStorageObjectIfUnused',
  )

  registerScenarioContract('upload-cleanup-retired-storage-page', {
    expectations: [{ kind: 'usesIndexes', indexes: ['idx_image_storage_objects__retired'] }],
  })
  await runAndCapture(
    'upload-cleanup-retired-storage-page',
    async () => {
      await using transaction = await beginTransaction()
      const { rows: seeded } = await transaction<{ id: string; staged_at: string }>(
        `/* seedRetiredStorageExplain */
        INSERT INTO image_storage_objects (id, sha_256, s3_key, retired_at)
        SELECT id, digest, encode(digest, 'hex') || '-' || id::text, CURRENT_TIMESTAMP
        FROM (SELECT uuidv7() AS id, sha256(int4send(n)) AS digest FROM generate_series(1, 30) n) s
        ORDER BY retired_at DESC, id DESC LIMIT 1
        RETURNING id, to_char(retired_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at`,
      )
      const page = await readRetiredImageStoragePage(
        transaction,
        { upper: { id: seeded[0]!.id, stagedAt: seeded[0]!.staged_at }, done: false },
        PAGE_SIZE,
      )
      assert.equal(page.length, PAGE_SIZE + 1)
      await transaction.rollback()
    },
    undefined,
    'readRetiredImageStoragePage',
  )

  registerScenarioContract('flagged-image-hash-page', {
    expectations: [{ kind: 'usesIndexes', indexes: ['idx_images__sha_256_id'] }],
  })
  await runAndCapture(
    'flagged-image-hash-page',
    async () => {
      await using transaction = await beginTransaction()
      const rows = await listFlaggedImageHashPage({
        sha256: hash,
        limit: PAGE_SIZE,
        query: transaction,
      })
      assert.deepEqual(rows, [])
      await transaction.rollback()
    },
    undefined,
    'listFlaggedImageHashPage',
  )
}
