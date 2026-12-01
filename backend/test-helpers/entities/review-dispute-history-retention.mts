import { write } from '@data-stores/psql'
import { createMonthlyPartitions } from '@vouchington/postgres/partitions'
import sql from 'sql-template-strings'

const table = 'review_dispute_lifecycle_changes'

export async function createTestReviewDisputeHistoryMonth(monthStart: Date): Promise<void> {
  await createMonthlyPartitions(write, {
    tables: [{ table, pastMonths: 0, futureMonths: 0 }],
    baseDate: monthStart,
  })
}

export async function readTestReviewDisputeHistory(disputeId: string): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* readTestReviewDisputeHistory */
    SELECT id FROM review_dispute_lifecycle_changes
    WHERE review_dispute_id = ${disputeId} ORDER BY id`)
  return rows.map(row => row.id)
}

/** A BEFORE INSERT trigger that rewrites one dispute's rows as they are inserted; returns its removal. */
export async function installTestReviewDisputeHistoryRewriteTrigger(
  disputeId: string,
): Promise<() => Promise<void>> {
  const name = `test_rewrite_${disputeId.replaceAll('-', '')}`
  await write(`/* installTestReviewDisputeHistoryRewriteTrigger */
    CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.metadata := '{"rewritten": true}'::jsonb; RETURN NEW; END $$`)
  await write(`/* installTestReviewDisputeHistoryRewriteTrigger:trigger */
    CREATE TRIGGER ${name} BEFORE INSERT ON ${table}
    FOR EACH ROW WHEN (NEW.review_dispute_id = '${disputeId}'::uuid)
    EXECUTE FUNCTION ${name}()`)
  return async () => {
    await write(
      `/* removeTestReviewDisputeHistoryRewriteTrigger */ DROP TRIGGER ${name} ON ${table}`,
    )
    await write(
      `/* removeTestReviewDisputeHistoryRewriteTrigger:function */ DROP FUNCTION ${name}()`,
    )
  }
}
