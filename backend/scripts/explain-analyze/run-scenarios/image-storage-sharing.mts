import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { readRetiredImageStoragePage } from '@services/images/cleanup-upload-queries'
import { retireImageStorageObjectIfUnused } from '@services/images/storage-objects'
import { listFlaggedImageHashPage } from '@services/openai-moderation/delete-flagged'
import { loadHashQuarantineState } from '@services/openai-moderation/image-moderation-queries'
import { listPendingFlaggedHashDeletionPage } from '@services/openai-moderation/quarantine-page'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const PAGE_SIZE = 25

/** Covers the live-use check by hash, retired-row page, flagged-hash page, and quarantine state. */
export async function runImageStorageSharingScenarios(): Promise<void> {
  const hash = randomBytes(32)
  const otherHashes = Array.from({ length: 20 }, () => randomBytes(32))
  const { rows: users } = await write<{ id: string }>(
    `/* seedImageStorageUserExplain */ SELECT id FROM users ORDER BY id LIMIT 1`,
  )
  const userId = users[0]!.id
  const seededStorageIds: string[] = []
  const seededImageIds: string[] = []

  try {
    // Seed committed fixture rows so EXPLAIN ANALYZE replays in fresh transactions see real rows.
    const { rows: targetRows } = await write<{ id: string; s3_key: string }>(
      `/* seedImageStorageLiveUseExplain */
      WITH minted AS (SELECT uuidv7() AS id)
      INSERT INTO image_storage_objects (id, sha_256, s3_key)
      SELECT id, $1, encode($1, 'hex') || '-' || id::text FROM minted
      RETURNING id, s3_key`,
      [hash],
    )
    const target = targetRows[0]!
    seededStorageIds.push(target.id)

    const { rows: otherRows } = await write<{ id: string }>(
      `/* seedImageStorageOtherHashesExplain */
      INSERT INTO image_storage_objects (id, sha_256, s3_key)
      SELECT id, digest, encode(digest, 'hex') || '-' || id::text
      FROM (SELECT uuidv7() AS id, unnest($1::bytea[]) AS digest) s
      RETURNING id`,
      [otherHashes],
    )
    seededStorageIds.push(...otherRows.map(row => row.id))

    const { rows: imgRows } = await write<{ id: string }>(
      `/* seedFlaggedHashImageExplain */
      INSERT INTO images (id, created_by_id, sha_256, s3_key, data, upload_started_at, upload_completed_at)
      VALUES (uuidv7(), $1, $2, $3, '{}', NOW(), NOW())
      RETURNING id`,
      [userId, hash, target.s3_key],
    )
    seededImageIds.push(imgRows[0]!.id)

    const unusedHash = randomBytes(32)
    const { rows: unusedTargetRows } = await write<{ id: string; s3_key: string }>(
      `/* seedImageStorageUnusedExplain */
      WITH minted AS (SELECT uuidv7() AS id)
      INSERT INTO image_storage_objects (id, sha_256, s3_key)
      SELECT id, $1, encode($1, 'hex') || '-' || id::text FROM minted
      RETURNING id, s3_key`,
      [unusedHash],
    )
    const unusedTarget = unusedTargetRows[0]!
    seededStorageIds.push(unusedTarget.id)

    registerScenarioContract('image-storage-live-use-by-hash', {
      expectations: [{ kind: 'usesIndexes', indexes: ['idx_images__sha_256_id'] }],
    })
    await runAndCapture(
      'image-storage-live-use-by-hash',
      async () => {
        await using transaction = await beginTransaction()
        const result = await retireImageStorageObjectIfUnused(unusedTarget.s3_key, {
          query: transaction,
        })
        assert.equal(result.retired, true)
        await transaction.rollback()
      },
      undefined,
      'retireImageStorageObjectIfUnused:retire',
    )

    const { rows: retiredRows } = await write<{ id: string; staged_at: string }>(
      `/* seedRetiredStorageExplain */
      INSERT INTO image_storage_objects (id, sha_256, s3_key, retired_at)
      SELECT id, digest, encode(digest, 'hex') || '-' || id::text, CURRENT_TIMESTAMP
      FROM (SELECT uuidv7() AS id, sha256(int4send(n + 1000)) AS digest FROM generate_series(1, 30) n) s
      RETURNING id, to_char(retired_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at`,
    )
    seededStorageIds.push(...retiredRows.map(row => row.id))
    const { rows: newestRetired } = await write<{ id: string; staged_at: string }>(
      `/* seedRetiredStorageUpperExplain */
      SELECT id, to_char(retired_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at
      FROM image_storage_objects
      WHERE id = ANY($1::uuid[]) AND retired_at IS NOT NULL
      ORDER BY retired_at DESC, id DESC
      LIMIT 1`,
      [retiredRows.map(row => row.id)],
    )

    registerScenarioContract('upload-cleanup-retired-storage-page', {
      expectations: [{ kind: 'usesIndexes', indexes: ['idx_image_storage_objects__retired'] }],
    })
    await runAndCapture(
      'upload-cleanup-retired-storage-page',
      async () => {
        await using transaction = await beginTransaction()
        const page = await readRetiredImageStoragePage(
          transaction,
          {
            upper: { id: newestRetired[0]!.id, stagedAt: newestRetired[0]!.staged_at },
            done: false,
          },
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
        assert.equal(rows.length, 1)
        await transaction.rollback()
      },
      undefined,
      'listFlaggedImageHashPage',
    )

    registerScenarioContract('hash-quarantine-state', {
      expectations: [{ kind: 'usesIndexes', indexes: ['idx_images__sha_256_id'] }],
    })
    await runAndCapture(
      'hash-quarantine-state',
      async () => {
        await using transaction = await beginTransaction()
        const state = await loadHashQuarantineState(hash, target.s3_key, { query: transaction })
        assert.deepEqual(state, { needsQuarantine: false, alreadyQuarantinedForKey: false })
        await transaction.rollback()
      },
      undefined,
      'loadHashQuarantineState',
    )

    registerScenarioContract('flagged-hash-deletion-pending-page', {
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_images__flagged_hash_deletion_pending'] },
      ],
    })
    await runAndCapture(
      'flagged-hash-deletion-pending-page',
      async () => {
        await using transaction = await beginTransaction()
        await transaction(
          `/* seedPendingFlaggedHashDeletionExplain */
          UPDATE images
          SET is_flagged_by_openai_omni_moderation = TRUE,
              openai_omni_moderation_created_at = NOW(),
              flagged_hash_deletion_completed_at = NULL
          WHERE id = $1`,
          [imgRows[0]!.id],
        )
        const pending = await listPendingFlaggedHashDeletionPage({ query: transaction })
        assert.ok(pending.some(row => row.id === imgRows[0]!.id))
        await transaction.rollback()
      },
      undefined,
      'listPendingFlaggedHashDeletionPage',
    )
  } finally {
    if (seededImageIds.length) {
      await write(
        `/* cleanupImageStorageExplainImages */ DELETE FROM images WHERE id = ANY($1::uuid[])`,
        [seededImageIds],
      )
    }
    if (seededStorageIds.length) {
      await write(
        `/* cleanupImageStorageExplainObjects */ DELETE FROM image_storage_objects WHERE id = ANY($1::uuid[])`,
        [seededStorageIds],
      )
    }
  }
}
