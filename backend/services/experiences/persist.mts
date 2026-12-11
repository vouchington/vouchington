import { write, type QueryOptions } from '@data-stores/psql'
import type { Money } from '@ts-shared/money'
import sql from 'sql-template-strings'
import type { ExperienceSubject } from './subjects.mts'

type ExperienceInputData = {
  topic_ids: string[]
  result?: string
  outcome_text?: string
  attempt?: string
  application_date?: string | null
  occurred_precision?: 'day' | 'month'
  credit_score_range?: string | null
  credit_limit?: Money | null
  bonus_requirements?: string | null
  vertical?: string
  schema_version?: number
}

/** The owning post transaction serializes writes to the report and its subtypes. */
export async function persistExperience(
  postId: string,
  templateKey: string | null | undefined,
  input: unknown,
  subject: ExperienceSubject | null,
  options: QueryOptions,
): Promise<void> {
  const {
    result,
    outcome_text,
    attempt,
    application_date,
    occurred_precision,
    credit_score_range,
    credit_limit,
    bonus_requirements,
    topic_ids: _topicIds,
    vertical: _vertical,
    schema_version: _schemaVersion,
    ...details
  } = input as ExperienceInputData
  await write(
    sql`/* persistExperience */
    WITH saved AS (
      INSERT INTO experiences (
        post_id, template_key, attempt_key, outcome, outcome_text,
        occurred_on, occurred_precision, subject_individual_id, subject_household_member_id, details
      )
      VALUES (
        ${postId}, ${templateKey ?? null}, ${attempt ?? null}, ${result ?? null}, ${outcome_text ?? null},
        ${application_date ?? null}, ${application_date ? (occurred_precision ?? 'day') : null},
        ${subject?.individualId ?? null}, ${subject?.membershipId ?? null}, ${JSON.stringify(details)}::jsonb
      )
      ON CONFLICT (post_id) DO UPDATE SET
        template_key = EXCLUDED.template_key,
        attempt_key = EXCLUDED.attempt_key,
        outcome = EXCLUDED.outcome,
        outcome_text = EXCLUDED.outcome_text,
        occurred_on = EXCLUDED.occurred_on,
        occurred_precision = EXCLUDED.occurred_precision,
        details = EXCLUDED.details
      RETURNING post_id
    ), removed_score AS (
      DELETE FROM financial_experiences subtype USING saved
      WHERE subtype.post_id = saved.post_id AND ${credit_score_range ?? null}::experience_credit_score_ranges IS NULL
    ), saved_score AS (
      INSERT INTO financial_experiences (post_id, credit_score_range)
      SELECT saved.post_id, ${credit_score_range ?? null}::experience_credit_score_ranges
      FROM saved WHERE ${credit_score_range ?? null}::experience_credit_score_ranges IS NOT NULL
      ORDER BY saved.post_id ASC NULLS LAST
      ON CONFLICT (post_id) DO UPDATE SET credit_score_range = EXCLUDED.credit_score_range
    ), removed_credit AS (
      DELETE FROM credit_card_experiences subtype USING saved
      WHERE subtype.post_id = saved.post_id AND ${credit_limit?.amount ?? null}::bigint IS NULL
    ), saved_credit AS (
      INSERT INTO credit_card_experiences (post_id, credit_limit_minor_units, credit_limit_currency_code)
      SELECT saved.post_id, ${credit_limit?.amount ?? null}::bigint, ${credit_limit?.currency ?? null}::currency_codes
      FROM saved WHERE ${credit_limit?.amount ?? null}::bigint IS NOT NULL
      ORDER BY saved.post_id ASC NULLS LAST
      ON CONFLICT (post_id) DO UPDATE SET
        credit_limit_minor_units = EXCLUDED.credit_limit_minor_units,
        credit_limit_currency_code = EXCLUDED.credit_limit_currency_code
    ), removed_bank AS (
      DELETE FROM bank_account_experiences subtype USING saved
      WHERE subtype.post_id = saved.post_id AND ${bonus_requirements ?? null}::text IS NULL
    )
    INSERT INTO bank_account_experiences (post_id, bonus_requirements)
    SELECT saved.post_id, ${bonus_requirements ?? null}::text
    FROM saved WHERE ${bonus_requirements ?? null}::text IS NOT NULL
    ORDER BY saved.post_id ASC NULLS LAST
    ON CONFLICT (post_id) DO UPDATE SET bonus_requirements = EXCLUDED.bonus_requirements
  `,
    options,
  )
}
