import { beginTransaction, write } from '@data-stores/psql'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  backfillCopyrightStaydownExactMatchesPage,
  searchPendingStaydownBackfillEntryIds,
} from '@services/copyright-notices/staydown-backfill'
import { getCopyrightSweepLimits } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

const pageSize = 100
const copyCount = 250

export async function runCopyrightStaydownBackfillScenarios(): Promise<void> {
  const { batchSize } = getCopyrightSweepLimits('staydown')
  assert.equal(batchSize, pageSize)
  try {
    await using transaction = await beginTransaction()
    const sha256 = createHash('sha256').update('explain-staydown-backfill').digest()
    const noticeId = seedUuid(2_900_001, 'aa')
    const placementId = seedUuid(2_900_002, 'aa')
    const targetId = seedUuid(2_900_003, 'aa')
    const restrictionId = seedUuid(2_900_004, 'aa')
    const entryId = seedUuid(2_900_005, 'aa')
    const userIds = Array.from({ length: copyCount }, (_, index) =>
      seedUuid(2_900_100 + index, 'ab'),
    )
    const imageIds = Array.from({ length: copyCount }, (_, index) =>
      seedUuid(2_900_100 + index, 'ac'),
    )

    await transaction(
      `/* seedStaydownBackfill:users */
      INSERT INTO users (id, username)
      SELECT id, 'staydown-explain-' || ordinal
      FROM unnest($1::uuid[]) WITH ORDINALITY AS seeded(id, ordinal)
      ON CONFLICT (id) DO NOTHING`,
      [[seedUser.id, ...userIds]],
    )
    await transaction(
      `/* seedStaydownBackfill:images */
      INSERT INTO images (id, created_by_id, data, sha_256, s3_key, upload_started_at, upload_completed_at)
      SELECT image_id, user_id, '{}'::jsonb, $3::bytea, encode($3::bytea, 'hex') || '-' || image_id::text,
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM unnest($1::uuid[], $2::uuid[]) AS seeded(image_id, user_id)`,
      [imageIds, userIds, sha256],
    )
    await transaction(
      `/* seedStaydownBackfill:case */
      INSERT INTO copyright_notices
        (id, jurisdiction, legal_basis, received_at, claimant_contact_ciphertext, work_description, policy_version)
      VALUES ($1, 'us_dmca', 'copyright', CURRENT_TIMESTAMP, 'synthetic', 'EXPLAIN staydown backfill', 'explain-v1')`,
      [noticeId],
    )
    await transaction(
      `/* seedStaydownBackfill:binding */
      INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
      VALUES ($1, $2, 'post')`,
      [placementId, imageIds[0]],
    )
    await transaction(
      `/* seedStaydownBackfill:placement */
      INSERT INTO media_placements (id, copyright_withheld_at) VALUES ($1, CURRENT_TIMESTAMP)`,
      [placementId],
    )
    await transaction(
      `/* seedStaydownBackfill:target */
      INSERT INTO copyright_notice_targets (id, copyright_notice_id, placement_id, placement_revision, hosted_use_url)
      VALUES ($1, $2, $3, 0, 'https://example.test/staydown-explain')`,
      [targetId, noticeId, placementId],
    )
    await transaction(
      `/* seedStaydownBackfill:submission */
      INSERT INTO copyright_notice_submissions
        (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
      VALUES ($1, $2, 'court_or_ccb_hold', CURRENT_TIMESTAMP, 'staff', 'synthetic-body')`,
      [restrictionId, noticeId],
    )
    await transaction(
      `/* seedStaydownBackfill:assessment */
      INSERT INTO copyright_notice_submission_assessments
        (id, copyright_notice_id, copyright_notice_submission_id, assessed_at, assessed_by_id, is_substantially_compliant)
      VALUES ($1, $2, $1, CURRENT_TIMESTAMP, $3, true)`,
      [restrictionId, noticeId, seedUser.id],
    )
    await transaction(
      `/* seedStaydownBackfill:restriction */
      INSERT INTO copyright_restrictions
        (id, copyright_notice_id, copyright_notice_target_id, copyright_notice_submission_id, imposed_at, imposed_by_id, human_reviewed_at, human_review_action, human_reviewed_by_id)
      VALUES ($1, $2, $3, $1, CURRENT_TIMESTAMP, $4, CURRENT_TIMESTAMP, 'confirm', $4)`,
      [restrictionId, noticeId, targetId, seedUser.id],
    )
    await transaction(
      `/* seedStaydownBackfill:entry */
      INSERT INTO copyright_staydown_entries (id, copyright_restriction_id, image_id, sha_256)
      VALUES ($1, $2, $3, $4)`,
      [entryId, restrictionId, imageIds[0], sha256],
    )
    await transaction(
      '/* analyzeStaydownBackfill */ ANALYZE images, copyright_staydown_entries, copyright_staydown_matches',
    )

    const pendingScenario = 'copyright-staydown-backfill-pending'
    registerScenarioContract(pendingScenario, {
      seededRows: { copyright_staydown_entries: 1 },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'maxProcessedRows', relation: 'copyright_staydown_entries', max: pageSize + 1 },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 0 },
      ],
    })
    await runAndCapture(
      pendingScenario,
      async () => {
        const page = await searchPendingStaydownBackfillEntryIds({
          limit: batchSize,
          query: transaction,
        })
        assert.ok(page.results.includes(entryId))
      },
      'pending',
      'searchPendingStaydownBackfillEntryIds',
      { exactCapturedNames: ['searchPendingStaydownBackfillEntryIds'], transaction },
    )

    const scanScenario = 'copyright-staydown-backfill-scan'
    registerScenarioContract(scanScenario, {
      seededRows: { images: copyCount },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'maxProcessedRows', relation: 'images', max: pageSize * 2 + 1 },
      ],
    })
    await runAndCapture(
      scanScenario,
      async () => {
        const result = await backfillCopyrightStaydownExactMatchesPage(entryId, batchSize, {
          query: transaction,
        })
        assert.equal(result.hasMore, true)
        assert.ok(result.inserted >= pageSize - 1)
      },
      'scan',
      'backfillCopyrightStaydownExactMatchesPage:scan',
      {
        exactCapturedNames: [
          'backfillCopyrightStaydownExactMatchesPage:readEntry',
          'backfillCopyrightStaydownExactMatchesPage:scan',
          'backfillCopyrightStaydownExactMatchesPage:advance',
        ],
        transaction,
      },
    )
  } finally {
    await write(
      '/* analyzeStaydownBackfillCleanup */ ANALYZE images, copyright_staydown_entries, copyright_staydown_matches',
    )
  }
}
