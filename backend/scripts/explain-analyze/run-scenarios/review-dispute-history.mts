import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { listReviewDisputePage } from '@services/review-disputes/list-page'
import { withRollbackFixture } from './rollback-fixture.mts'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const scenario = 'review-dispute-history'
const count = 2403

export async function runReviewDisputeHistory(): Promise<void> {
  try {
    await withRollbackFixture(async query => {
      const {
        rows: [member],
      } = await query<{ id: string }>(sql`/* seedDisputeHistoryMember */
      INSERT INTO users (username) VALUES (${crypto.randomUUID()}) RETURNING id`)
      assert.ok(member)
      // Three disputes for the member, with an expired decision between the two visible rows.
      const { rows } = await query<{ id: string }>(sql`/* seedDisputeHistory */
      WITH inserted AS (
        INSERT INTO review_disputes (post_id, topic_id, disputed_rating, disputant_user_id,
          reason, claim_text, resolved_at, resolution_action)
        SELECT p.id, t.id, 3, CASE WHEN n <= 3 THEN ${member.id}::uuid ELSE p.created_by_id END,
          'other', 'History fixture',
          CASE WHEN n = 3 THEN NULL WHEN n = 2 THEN now() - interval '25 months' ELSE now() - interval '1 month' END,
          CASE WHEN n <> 3 THEN 'dismiss'::review_dispute_actions END
        FROM (SELECT id, created_by_id FROM posts WHERE created_by_id IS NOT NULL ORDER BY id LIMIT 1) p
        CROSS JOIN (SELECT id FROM topics ORDER BY id LIMIT 1) t
        CROSS JOIN generate_series(1, ${count}::int) n
        ORDER BY n
        RETURNING id, disputant_user_id
      )
      SELECT id FROM inserted WHERE disputant_user_id = ${member.id} ORDER BY id DESC`)
      assert.equal(rows.length, 3)
      await query('/* analyzeDisputeHistory */ ANALYZE review_disputes')
      registerScenarioContract(scenario, {
        seededRows: { review_disputes: count },
        expectations: [
          { kind: 'usesIndexes', indexes: ['idx_review_disputes__disputant'], noSort: true },
          { kind: 'maxProcessedRows', relation: 'review_disputes', max: 3 },
        ],
      })
      await runAndCapture(
        scenario,
        async () => {
          const options = { audience: 'member' as const, disputantUserId: member.id, limit: 1 }
          const first = await listReviewDisputePage(options)
          assert.deepEqual(
            first.disputes.map(row => row.id),
            [rows[0]!.id],
          )
          assert.equal(first.page_info.has_next_page, true)
          const after = first.page_info.end_cursor
          assert.ok(after)
          const next = await listReviewDisputePage({ ...options, after })
          assert.deepEqual(
            next.disputes.map(row => row.id),
            [rows[2]!.id],
          )
          assert.equal(next.page_info.has_next_page, false)
        },
        undefined,
        'listReviewDisputes',
        {
          transaction: query,
          exactCapturedNames: ['listReviewDisputes', 'listReviewDisputes'],
        },
      )
    })
  } finally {
    await write('/* restoreDisputeHistoryStats */ ANALYZE review_disputes')
  }
}
