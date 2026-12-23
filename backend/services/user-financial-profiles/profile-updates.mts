import sql from 'sql-template-strings'
import type { UserFinancialProfileInput } from './validate.mts'

/**
 * UPDATE SET clauses only for fields that were explicitly provided (not undefined), so null clears
 * a field while omitting a key preserves the existing value.
 */
export function financialProfileUpdates(input: UserFinancialProfileInput) {
  const updates: ReturnType<typeof sql>[] = []
  if (input.credit_score_range !== undefined)
    updates.push(sql`credit_score_range = ${input.credit_score_range}`)
  if (input.stated_income_range !== undefined) {
    updates.push(
      sql`stated_income_minimum_minor_units = ${input.stated_income_range?.minimum.amount ?? null}`,
    )
    updates.push(
      sql`stated_income_maximum_minor_units = ${input.stated_income_range?.maximum?.amount ?? null}`,
    )
  }
  if (input.total_credit_limit !== undefined)
    updates.push(sql`total_credit_limit_minor_units = ${input.total_credit_limit?.amount ?? null}`)
  if (input.currency !== undefined) updates.push(sql`currency_code = ${input.currency}`)
  if (input.years_of_credit_history !== undefined)
    updates.push(sql`years_of_credit_history = ${input.years_of_credit_history}`)
  if (input.hard_inquiries_12m !== undefined)
    updates.push(sql`hard_inquiries_12m = ${input.hard_inquiries_12m}`)
  if (input.cards_opened_24m !== undefined)
    updates.push(sql`cards_opened_24m = ${input.cards_opened_24m}`)
  return updates
}
