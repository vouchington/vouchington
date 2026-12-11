import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { UserFinancialProfile } from './types.mts'
import type { UserFinancialProfileInput } from './validate.mts'
import { toUserFinancialProfile, type UserFinancialProfileRow } from './get.mts'
import assert from 'http-assert'
import type { CurrencyCode } from '@ts-shared/money'

const DEFAULT_FINANCIAL_PROFILE_CURRENCY: CurrencyCode = 'usd'

export async function upsertUserFinancialProfile(
  userId: string,
  input: UserFinancialProfileInput,
  experiencePostId?: string,
): Promise<UserFinancialProfile> {
  await using transactionQuery = await beginTransaction()
  const ownerResult =
    experiencePostId === undefined
      ? await transactionQuery<{
          individual_id: string
        }>(sql`/* upsertUserFinancialProfile:getOwner */
        SELECT i.id AS individual_id
        FROM users u
        JOIN individuals i ON i.id = u.individual_id
        WHERE u.id = ${userId}
      `)
      : await transactionQuery<{
          individual_id: string
        }>(sql`/* upsertUserFinancialProfile:getExperienceSubject */
        SELECT experience.subject_individual_id AS individual_id
        FROM experiences experience
        JOIN posts post ON post.id = experience.post_id
        WHERE experience.post_id = ${experiencePostId}
          AND post.created_by_id = ${userId} AND post.deleted_at IS NULL
          AND experience.subject_individual_id IS NOT NULL
          AND experience.template_key IN ('credit_card', 'bank_account')
          AND (
            experience.subject_household_member_id IS NULL OR EXISTS (
              SELECT 1 FROM users subject
              WHERE subject.individual_id = experience.subject_individual_id AND subject.deleted_at IS NULL
            )
          )
      `)
  const individualId = ownerResult.rows[0]?.individual_id
  assert(
    individualId,
    404,
    experiencePostId === undefined ? 'User not found' : 'Experience subject not found',
  )
  const existingResult = await transactionQuery<{
    currency_code: CurrencyCode
  }>(sql`/* upsertUserFinancialProfile */
      SELECT currency_code
      FROM individual_financial_profiles ifp
      WHERE individual_id = ${individualId}
    `)
  const existingCurrency = existingResult.rows[0]?.currency_code
  if (input.currency !== undefined && existingCurrency && input.currency !== existingCurrency) {
    assert(
      input.stated_income_range !== undefined && input.total_credit_limit !== undefined,
      422,
      'changing currency requires replacing or clearing every monetary field',
    )
  }
  const moneyCurrencies = [
    input.stated_income_range?.minimum.currency,
    input.total_credit_limit?.currency,
  ].filter(value => value !== undefined)
  const currency =
    input.currency ?? existingCurrency ?? moneyCurrencies[0] ?? DEFAULT_FINANCIAL_PROFILE_CURRENCY
  assert(
    moneyCurrencies.every(value => value === currency),
    422,
    'all financial profile money must use the profile currency',
  )

  // Build UPDATE SET clause only for fields that were explicitly provided (not undefined).
  // This allows null to clear a field while omitting a key preserves the existing value.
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

  // lock-reason: prevents: delegated financial-profile write after revocation; writer: membership removal and account deletion.
  const statement = sql`/* upsertUserFinancialProfile */
    INSERT INTO individual_financial_profiles (
      individual_id,
      credit_score_range,
      stated_income_minimum_minor_units,
      stated_income_maximum_minor_units,
      total_credit_limit_minor_units,
      currency_code,
      years_of_credit_history,
      hard_inquiries_12m,
      cards_opened_24m
    )
    SELECT
      ${individualId},
      ${input.credit_score_range ?? null},
      ${input.stated_income_range?.minimum.amount ?? null},
      ${input.stated_income_range?.maximum?.amount ?? null},
      ${input.total_credit_limit?.amount ?? null},
      ${currency},
      ${input.years_of_credit_history ?? null},
      ${input.hard_inquiries_12m ?? null},
      ${input.cards_opened_24m ?? null}
      WHERE ${experiencePostId ?? null}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM experiences experience
        JOIN posts post ON post.id = experience.post_id
        WHERE experience.post_id = ${experiencePostId ?? null}
          AND post.created_by_id = ${userId} AND post.deleted_at IS NULL
          AND experience.subject_individual_id = ${individualId}
          AND experience.template_key IN ('credit_card', 'bank_account')
          AND (
            experience.subject_household_member_id IS NULL OR EXISTS (
              SELECT 1 FROM users subject
              JOIN household_members member ON member.individual_id = subject.individual_id
              WHERE subject.individual_id = ${individualId} AND subject.deleted_at IS NULL
                AND member.id = experience.subject_household_member_id
              -- lock-reason: prevents: delegated writes after account or membership revocation; writer: account deletion and household membership removal.
              FOR SHARE OF subject NOWAIT
              FOR KEY SHARE OF member NOWAIT
            )
          )
      )`
  statement.append(sql` ON CONFLICT (individual_id) DO UPDATE SET `)
  if (updates.length === 0)
    updates.push(sql`currency_code = individual_financial_profiles.currency_code`)
  for (const [index, update] of updates.entries()) {
    if (index > 0) statement.append(sql`, `)
    statement.append(update)
  }
  if (input.currency !== undefined || moneyCurrencies.length > 0) {
    // The row may have gained or changed its currency after the validation read.
    statement.append(sql`
      WHERE individual_financial_profiles.currency_code = ${existingCurrency ?? currency}`)
  }
  statement.append(sql`
    RETURNING
      individual_id,
      credit_score_range,
      stated_income_minimum_minor_units::TEXT AS stated_income_minimum_minor_units,
      stated_income_maximum_minor_units::TEXT AS stated_income_maximum_minor_units,
      total_credit_limit_minor_units::TEXT AS total_credit_limit_minor_units,
      currency_code,
      years_of_credit_history,
      hard_inquiries_12m,
      cards_opened_24m,
      updated_at
  `)

  let rows: UserFinancialProfileRow[]
  try {
    ;({ rows } = await transactionQuery<UserFinancialProfileRow>(statement))
  } catch (err) {
    const pgError = err as { code?: string }
    if (pgError.code === '55P03')
      assert(false, 409, 'The experience subject is changing. Try again.')
    if (pgError.code === '23503') assert(false, 422, 'currency must be supported')
    if (pgError.code === '23514' || pgError.code === '22003') {
      assert(false, 422, 'financial profile money is outside the supported range')
    }
    throw err
  }
  const row = rows[0]
  assert(
    row,
    409,
    experiencePostId === undefined
      ? 'Financial profile currency changed concurrently. Reload the profile and try again.'
      : 'The experience subject or financial profile changed. Reload and try again.',
  )
  const result = toUserFinancialProfile(row)
  await transactionQuery.commit()
  return result
}
