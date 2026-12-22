import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { insertTestTopic } from './topics.mts'
import { createRandomString } from '../data.mts'
import type { Money } from '@ts-shared/money'

const DEFAULT_SPENDING_AMOUNT = { amount: 100, currency: 'usd' } satisfies Money

/**
 * Insert a test spending category topic
 */
export async function insertTestSpendingCategory(data: {
  name?: string
  createdById: string
}): Promise<string> {
  const slug = `spending-${createRandomString(10)}`
  const name = data.name || `Test Spending Category ${createRandomString(8)}`
  const topicId = await insertTestTopic({
    name,
    slug,
    createdById: data.createdById,
  })

  // Insert into spending_category_topics table
  await write(
    sql`/* insertTestSpendingCategory */
    INSERT INTO spending_category_topics (topic_id)
    VALUES (${topicId})
  `,
  )

  return topicId
}

export async function insertTestSpendingEntry(data: {
  individualId: string
  spendingCategoryId: string
  amount?: Money
}): Promise<void> {
  const amount = data.amount ?? DEFAULT_SPENDING_AMOUNT
  await write(
    sql`/* insertTestSpendingEntry */
    INSERT INTO spending_entries (
      individual_id, spending_category_topic_id, amount_minor_units, currency_code
    )
    VALUES (
      ${data.individualId}, ${data.spendingCategoryId}, ${amount.amount}, ${amount.currency}
    )
  `,
  )
}

export async function insertTestHouseholdSpendingEntry(data: {
  householdId: string
  spendingCategoryId: string
  amount?: Money
}): Promise<void> {
  const amount = data.amount ?? DEFAULT_SPENDING_AMOUNT
  await write(
    sql`/* insertTestHouseholdSpendingEntry */
    INSERT INTO spending_entries (
      household_id, spending_category_topic_id, amount_minor_units, currency_code
    )
    VALUES (
      ${data.householdId}, ${data.spendingCategoryId}, ${amount.amount}, ${amount.currency}
    )
  `,
  )
}

export async function countTestHouseholdSpendingEntries(householdId: string): Promise<number> {
  const { rows } = await read<{ count: number }>(sql`/* countTestHouseholdSpendingEntries */
    SELECT COUNT(*)::int AS count FROM spending_entries WHERE household_id = ${householdId}
  `)
  return rows[0]?.count ?? 0
}

export async function readStoredSpendingEntry(id: string) {
  const { rows } = await read(
    sql`/* readStoredSpendingEntry */
    SELECT household_id, individual_id, spending_category_topic_id,
           amount_minor_units::text, currency_code, spending_frequency, note
    FROM spending_entries WHERE id = ${id}`,
    { readOnly: false },
  )
  return rows[0]
}
