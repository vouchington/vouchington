import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { MODERATION_APPEAL_HISTORY_RETENTION_MONTHS } from '@services/moderation-appeals/config'
import { listModerationAppealPage } from '@services/moderation-appeals/list-page'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { contentHash } from '../seed-data/common.mts'

const PAGE_SIZE = 100
const APPELLANT_PENDING = 2 * PAGE_SIZE + 1
const APPEAL_COUNT = 2_401
const APPELLANT_COUNT = 24

export async function runModerationAppealListCapacity(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedAppeals(transaction)
    await transaction('/* analyzeModerationAppealListCapacity */ ANALYZE moderation_appeals')
    await capturePendingPages(transaction, 'moderation-appeals-staff-at-cap', fixture.pendingIds)
    await capturePendingPages(
      transaction,
      'moderation-appeals-appellant-at-cap',
      fixture.appellantPendingIds,
      fixture.appellantId,
    )
    const history = 'moderation-appeals-appellant-history-at-cap'
    // Of 331 rows for this member, 65 have expired. Custom plans can bitmap-scan
    // all 331 on page one and the 204 below its cursor on page two. Generic plans
    // walk the index in order and skip at most 28 expired decisions per page.
    registerScenarioContract(history, {
      seededRows: { moderation_appeals: APPEAL_COUNT },
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_moderation_appeals__appellant'], maxRows: 331 },
        ...[331, 204].map((max, captureIndex) => ({
          kind: 'maxProcessedRows' as const,
          relation: 'moderation_appeals',
          max,
          captureIndex,
          maxByPlanCacheMode: { force_generic_plan: PAGE_SIZE + 1 + 28 },
        })),
      ],
    })
    await capturePages(transaction, history, fixture.historyIds, {
      appellantUserId: fixture.appellantId,
    })
  } finally {
    await write('/* restoreModerationAppealListStats */ ANALYZE moderation_appeals')
  }
}

async function capturePendingPages(
  transaction: TransactionQuery,
  scenario: string,
  expectedIds: string[],
  appellantUserId?: string,
) {
  // The compact 2,401-row fixture puts all 201 of the user's pending rows on ~40 heap pages, so
  // forced custom plans can bitmap-scan and sort those 201 indexed pending rows on page 1 instead
  // of 101 random heap fetches; continuation and forced generic plans stay at PAGE_SIZE + 1 (101).
  const rowBounds = appellantUserId
    ? [APPELLANT_PENDING, PAGE_SIZE + 1]
    : [PAGE_SIZE + 1, PAGE_SIZE + 1]
  registerScenarioContract(scenario, {
    seededRows: { moderation_appeals: APPEAL_COUNT },
    expectations: [
      ...rowBounds.map((max, captureIndex) => ({
        kind: 'maxProcessedRows' as const,
        relation: 'moderation_appeals',
        max,
        captureIndex,
      })),
      {
        kind: 'usesIndexes',
        indexes: [
          appellantUserId
            ? 'idx_moderation_appeals__appellant_pending'
            : 'idx_moderation_appeals__status_created',
        ],
        noSort: !appellantUserId,
      },
      ...rowBounds.map((max, captureIndex) => ({
        kind: 'maxInputRows' as const,
        nodeType: 'Sort' as const,
        max,
        captureIndex,
      })),
    ],
  })
  await capturePages(transaction, scenario, expectedIds, { status: 'pending', appellantUserId })
}

async function capturePages(
  transaction: TransactionQuery,
  scenario: string,
  expectedIds: string[],
  filter: { status?: 'pending'; appellantUserId?: string },
) {
  const name = 'listModerationAppeals'
  const args = { ...filter, limit: PAGE_SIZE, query: transaction }
  let continuation: string | null = null
  await runAndCapture(
    scenario,
    async () => {
      for (const offset of [0, PAGE_SIZE]) {
        const page = await listModerationAppealPage({ ...args, after: continuation ?? undefined })
        assert.deepEqual(
          page.appeals.map(row => row.id),
          expectedIds.slice(offset, offset + PAGE_SIZE),
        )
        assert.equal(page.page_info.has_next_page, true)
        continuation = page.page_info.end_cursor
        assert.ok(continuation)
      }
    },
    undefined,
    name,
    {
      exactCapturedNames: [name, name],
      transaction,
      afterCapture: async () => {
        if (!filter.appellantUserId) return
        assert.ok(continuation)
        const last = await listModerationAppealPage({ ...args, after: continuation })
        assert.deepEqual(
          last.appeals.map(row => row.id),
          expectedIds.slice(2 * PAGE_SIZE),
        )
        assert.equal(last.page_info.has_next_page, false)
        assert.equal(last.page_info.end_cursor, null)
      },
    },
  )
}

async function seedAppeals(query: TransactionQuery) {
  const prefix = `appeal-capacity-${randomUUID()}`
  const { rows: users } = await query<{ id: string; username: string }>(sql`
    /* seedModerationAppealListUsers */
    INSERT INTO users (username)
    SELECT ${prefix} || '-' || n FROM generate_series(0, ${APPELLANT_COUNT - 1}) n
    RETURNING id, username`)
  const appellantId = users.find(user => user.username === `${prefix}-0`)!.id
  const userIds = users.filter(user => user.id !== appellantId).map(user => user.id)
  const hash = contentHash('moderation-appeal-list-capacity')
  const { rows: posts } = await query<{ id: string; created_by_id: string; title: string }>(sql`
    /* seedModerationAppealListPosts */
    INSERT INTO posts (created_by_id, post_type, title, markdown, created_via, broadcast, privacy,
      gemini_embedding_2_content_sha256, llm_moderation_content_sha256)
    SELECT CASE WHEN n <= ${APPELLANT_PENDING} OR n % 17 = 0 THEN ${appellantId}::uuid
                ELSE (${userIds}::uuid[])[1 + n % ${userIds.length}] END,
           'discussion', n::text, 'Synthetic appeal target', 'system', 'everyone', 'public', ${hash}, ${hash}
    FROM generate_series(1, ${APPEAL_COUNT}) n
    RETURNING id, created_by_id, title`)
  const postIds = posts.map(post => post.id)
  const { rows: appeals } = await query<{
    id: string
    appellant_user_id: string
    pending: boolean
    expired: boolean
  }>(sql`
    /* seedModerationAppealListRows */
    WITH cases AS (
      INSERT INTO moderation_cases (post_id)
      SELECT id FROM posts WHERE id = ANY(${postIds}::uuid[])
      RETURNING id, post_id
    ), targets AS (
      SELECT p.id, p.created_by_id, cases.id AS case_id, p.title::integer AS n
      FROM cases JOIN posts p ON p.id = cases.post_id
    )
    INSERT INTO moderation_appeals
      (created_via, appellant_user_id, post_id, post_removal_kind, appeal_reason, case_id,
        resolved_at, resolution_action)
    SELECT 'api', created_by_id, id, 'platform', 'EXPLAIN capacity fixture', case_id,
      CASE
        WHEN n > ${APPELLANT_PENDING} AND n % 34 = 0
          THEN CURRENT_TIMESTAMP - make_interval(months => ${MODERATION_APPEAL_HISTORY_RETENTION_MONTHS + 1})
        WHEN n > ${APPELLANT_PENDING} AND (n % 17 = 0 OR n % 4 <> 0)
          THEN CURRENT_TIMESTAMP - make_interval(months => ${MODERATION_APPEAL_HISTORY_RETENTION_MONTHS - 1})
      END,
      CASE WHEN n > ${APPELLANT_PENDING} AND n % 17 = 0 THEN 'accept'::moderation_appeal_actions
        WHEN n > ${APPELLANT_PENDING} AND n % 4 <> 0 THEN 'deny'::moderation_appeal_actions END
    FROM targets
    ORDER BY n % 11, n
    RETURNING id, appellant_user_id, resolved_at IS NULL AS pending,
      COALESCE(resolved_at < CURRENT_TIMESTAMP - make_interval(months => ${MODERATION_APPEAL_HISTORY_RETENTION_MONTHS}), false) AS expired`)
  const ordered = appeals.toSorted((a, b) => b.id.localeCompare(a.id))
  const pending = ordered.filter(row => row.pending)
  const own = ordered.filter(row => row.appellant_user_id === appellantId)
  assert.equal(own.length, 331)
  assert.equal(own.filter(row => row.expired).length, 65)
  assert.equal(own.filter(row => !row.pending && !row.expired).length, 65)
  return {
    appellantId,
    historyIds: own.filter(row => !row.expired).map(row => row.id),
    pendingIds: pending.map(row => row.id),
    appellantPendingIds: own.filter(row => row.pending).map(row => row.id),
  }
}
