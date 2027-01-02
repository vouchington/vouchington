import { verifyCopyrightCaseChildPage } from '@services/copyright-notices/retention-case-purge-children'
import { COPYRIGHT_CASE_PURGE_PHASES } from '@services/copyright-notices/retention-case-purge-order'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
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
import { seedEntry } from './copyright-staydown-entry.mts'

const pageSize = 100
const copyCount = 250

export async function runCopyrightStaydownBackfillScenarios(): Promise<void> {
  const { batchSize } = getCopyrightSweepLimits('staydown')
  assert.equal(batchSize, pageSize)
  try {
    await using transaction = await beginTransaction()
    const sha256 = createHash('sha256').update('explain-staydown-backfill').digest()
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
    const { noticeId, entryId } = await seedEntry(transaction, 0, imageIds[0]!, sha256)
    await transaction(
      '/* analyzeStaydownBackfill */ ANALYZE images, copyright_staydown_entries, copyright_staydown_matches',
    )

    const pendingScenario = 'copyright-staydown-backfill-pending'
    registerScenarioContract(pendingScenario, {
      seededRows: { copyright_staydown_entries: 1 },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'maxProcessedRows', relation: 'copyright_staydown_entries', max: pageSize + 1 },
        // The reverse sort to extract the last key sees only the materialized page.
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
        { kind: 'maxProcessedRows', relation: 'images', max: pageSize + 1 },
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
    await runMatchPurge(transaction, noticeId, entryId, imageIds, sha256)
  } finally {
    await write(
      '/* analyzeStaydownBackfillCleanup */ ANALYZE images, copyright_staydown_entries, copyright_staydown_matches',
    )
  }
}

async function runMatchPurge(
  transaction: TransactionQuery,
  noticeId: string,
  entryId: string,
  imageIds: string[],
  sha256: Buffer,
) {
  const purgeSize = 25
  const entries = [entryId]
  for (let i = 1; i < 16; i++)
    entries.push((await seedEntry(transaction, i, imageIds[i]!, sha256)).entryId)
  // Interleave 16 cases in ID order, alternating reviewed and open uploads per case.
  // Scatter heap order so a primary-key scan cannot rely on physical clustering.
  const count = 8192
  const ids = Array.from({ length: count }, (_, index) => seedUuid(3_000_000 + index, 'ad'))
  await transaction(
    `/* seedStaydownPurge */
    WITH uploads AS (
      INSERT INTO retained_media_upload_identities (id, created_by_id)
      SELECT id, $2 FROM unnest($1::uuid[]) id RETURNING id
    )
    INSERT INTO copyright_staydown_matches
      (id, copyright_staydown_entry_id, media_upload_id, uploaded_by_id, match_kind, hamming_distance, reviewed_at)
    SELECT id, ($3::uuid[])[1 + get_byte(uuid_send(id), 15) % 16], id, $2, 'exact', 0, CASE WHEN get_byte(uuid_send(id), 15) / 16 % 2 = 0 THEN now() END
    FROM uploads ORDER BY hashtextextended(id::text, 0)`,
    [ids, seedUser.id, entries],
  )
  await transaction('/* analyzeStaydownPurge */ ANALYZE copyright_staydown_matches')
  const relation = 'copyright_staydown_matches'
  const phase = COPYRIGHT_CASE_PURGE_PHASES.findIndex(item => item[0] === relation)
  assert.ok(phase >= 0)
  const first = await verifyCopyrightCaseChildPage(
    transaction,
    noticeId,
    phase,
    undefined,
    purgeSize,
  )
  assert.equal(first.childFrames?.at(-1)?.after?.id, ids[(purgeSize - 1) * 16])
  const scenario = 'copyright-staydown-match-purge-page'
  registerScenarioContract(scenario, {
    seededRows: { copyright_staydown_matches: count + pageSize },
    expectations: [
      {
        kind: 'boundedIndexRead',
        relation,
        index: 'idx_copyright_staydown_matches__entry_id',
        keys: ['copyright_staydown_entry_id'],
      },
      { kind: 'maxProcessedRows', relation, max: purgeSize },
      // The reverse sort to extract the last key sees only the materialized page.
      { kind: 'maxInputRows', nodeType: 'Sort', max: purgeSize },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const page = await verifyCopyrightCaseChildPage(
        transaction,
        noticeId,
        phase,
        first.childFrames,
        purgeSize,
      )
      assert.equal(page.processed, purgeSize)
      assert.equal(page.blocked, false)
      assert.equal(page.childFrames?.at(-1)?.after?.id, ids[(2 * purgeSize - 1) * 16])
    },
    undefined,
    'verifyCopyrightCaseChildPage',
    { transaction },
  )
}
