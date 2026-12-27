import { isForeignKeyViolation } from '@vouchington/postgres'
import { beginTransaction, write } from '@data-stores/psql'
import assert from 'http-assert'
import type { Money } from '@ts-shared/money'
import { assertReplayedTopic } from '../idempotent-add.mts'

export type SpendingCategoryData = {
  amount: Money
  spending_frequency?: 'monthly' | 'annually'
  note?: string
}

export async function createSpendingEntryRow({
  householdId,
  individualId,
  spendingCategoryId,
  data,
  idempotencyKey,
}: {
  householdId: string | null
  individualId: string | null
  spendingCategoryId: string
  data: SpendingCategoryData
  idempotencyKey: string | null
}): Promise<string> {
  let rows: { id: string }[]
  try {
    await using query = await beginTransaction()
    ;({ rows } = await write<{ id: string }>(
      `/* createHouseholdSpendingCategory */
      INSERT INTO spending_entries (
        household_id, individual_id, spending_category_topic_id, amount_minor_units,
        currency_code, spending_frequency, note, idempotency_key
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (idempotency_key, individual_id, household_id)
        WHERE idempotency_key IS NOT NULL DO NOTHING
      RETURNING id
    `,
      [
        householdId,
        individualId,
        spendingCategoryId,
        data.amount.amount,
        data.amount.currency,
        data.spending_frequency ?? 'monthly',
        data.note ?? null,
        idempotencyKey,
      ],
      { query },
    ))
    await query.commit()
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      if (err.constraint?.includes('household_id')) {
        assert(false, 422, 'Invalid household_id')
      }
      if (err.constraint === 'spending_entries_spending_category_topic_id_fkey') {
        assert(false, 404, 'Topic not found')
      }
      assert(false, 422, 'Invalid spending_category_topic_id')
    }
    throw err
  }
  const createdId = rows.at(0)?.id
  if (createdId) return createdId

  // Primary: a lagging replica would miss the entry this key already stored.
  const { rows: addedRows } = await write<{ id: string; spending_category_topic_id: string }>(
    `/* createHouseholdSpendingCategory:replay */
    SELECT id, spending_category_topic_id FROM spending_entries
    WHERE idempotency_key = $1
      AND individual_id IS NOT DISTINCT FROM $2
      AND household_id IS NOT DISTINCT FROM $3
    LIMIT 1`,
    [idempotencyKey, individualId, householdId],
  )
  const added = addedRows.at(0)
  assert(added, 404, 'Not found')
  assertReplayedTopic(added.spending_category_topic_id, spendingCategoryId)
  return added.id
}
