import type { CurrencyCode } from '@ts-shared/money'
import type { Post } from '@voucha/types/entities/post'

export type PostViewRow = Omit<Post, 'structured_data'> & {
  is_flagged_by_openai_omni_moderation?: boolean | null
  experience_attempt_key: string | null
  experience_outcome: string | null
  experience_outcome_text: string | null
  experience_occurred_on: Date | string | null
  experience_occurred_precision: 'day' | 'month' | null
  experience_details: Record<string, unknown> | null
  experience_topic_ids: string[] | null
  experience_credit_score_range: string | null
  experience_credit_limit_minor_units: string | number | null
  experience_credit_limit_currency_code: CurrencyCode | null
  experience_bonus_requirements: string | null
}

/** Shape the current API post from the relational projection before caching or returning it. */
export function postFromView<T extends PostViewRow>(row: T) {
  const {
    is_flagged_by_openai_omni_moderation: _isFlaggedByOpenaiOmniModeration,
    experience_attempt_key: attempt,
    experience_outcome: result,
    experience_outcome_text: outcome_text,
    experience_occurred_on: occurredOn,
    experience_occurred_precision: occurred_precision,
    experience_details: details,
    experience_topic_ids: topic_ids,
    experience_credit_score_range: credit_score_range,
    experience_credit_limit_minor_units: creditLimit,
    experience_credit_limit_currency_code: currency,
    experience_bonus_requirements: bonus_requirements,
    ...post
  } = row
  const structured_data =
    details == null
      ? null
      : {
          ...details,
          topic_ids,
          ...Object.fromEntries(
            Object.entries({
              attempt,
              result,
              outcome_text,
              application_date:
                occurredOn instanceof Date ? formatCalendarDate(occurredOn) : occurredOn,
              occurred_precision,
              credit_score_range,
              credit_limit:
                creditLimit === null || currency === null
                  ? null
                  : { amount: Number(creditLimit), currency },
              bonus_requirements,
            }).filter(([, value]) => value !== null),
          ),
        }
  // Object rest above already made a fresh post. Reuse it without copying every column again.
  return Object.assign(post, { structured_data })
}

// node-postgres reads DATE at local midnight; JSON row projections already carry a date string.
function formatCalendarDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
