import {
  EXPERIENCE_TEMPLATES,
  toBuiltInExperienceTemplateKey,
  type BuiltInExperienceTemplateKey,
} from '@ts-shared/experiences'
import type { FinancialProfile } from '@/types/my'
import type { CurrencyCode } from '@ts-shared/money'
import type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
export type { ExperienceTemplateKey } from '@voucha/types/entities/experience'

export type StructuredDataState = Record<string, unknown>

export function clearExperienceValuesForSubject(data: StructuredDataState): StructuredDataState {
  return Object.fromEntries(
    Object.entries(data).filter(([key]) =>
      ['topic_ids', 'topic_names', 'topic_name', 'pending_topic_ids'].includes(key),
    ),
  )
}

const CREDIT_CARD_ONLY_KEYS = new Set([
  'hard_inquiries_12m',
  'cards_opened_24m',
  'credit_limit',
  'total_credit_limit_all_cards',
  'years_of_credit_history',
  'is_business_application',
  'application_method',
])
const BANK_ACCOUNT_ONLY_KEYS = new Set([
  'account_type',
  'bonus_amount',
  'bonus_requirements',
  'minimum_balance_requirement',
  'direct_deposit_setup',
])
const MONEY_KEYS = new Set([
  'credit_limit',
  'total_credit_limit_all_cards',
  'bonus_amount',
  'minimum_balance_requirement',
  'stated_income_range',
])

export function prepareDataForVertical(
  vertical: ExperienceTemplateKey,
  structuredData: StructuredDataState,
  userFinancialProfile: FinancialProfile | null | undefined,
): StructuredDataState {
  const keysToRemove = vertical === 'credit_card' ? BANK_ACCOUNT_ONLY_KEYS : CREDIT_CARD_ONLY_KEYS
  const next = Object.fromEntries(
    Object.entries(structuredData).filter(([key]) => !keysToRemove.has(key)),
  )
  if (!userFinancialProfile) return next
  const hasDraftMoney = [...MONEY_KEYS].some(key => next[key] != null)
  next.currency ??= hasDraftMoney ? 'usd' : userFinancialProfile.currency

  seedMissing(next, [
    ['credit_score_range', userFinancialProfile.credit_score_range],
    ...(vertical === 'credit_card'
      ? ([
          ['hard_inquiries_12m', userFinancialProfile.hard_inquiries_12m],
          ['cards_opened_24m', userFinancialProfile.cards_opened_24m],
          ['years_of_credit_history', userFinancialProfile.years_of_credit_history],
        ] as Array<[string, unknown]>)
      : []),
  ])
  if (next.currency === userFinancialProfile.currency) {
    seedMissing(next, [
      ['stated_income_range', userFinancialProfile.stated_income_range],
      ...(vertical === 'credit_card'
        ? ([['total_credit_limit_all_cards', userFinancialProfile.total_credit_limit]] as Array<
            [string, unknown]
          >)
        : []),
    ])
  }
  return next
}

export function changeStructuredDataCurrency(
  previous: StructuredDataState,
  currency: CurrencyCode,
): StructuredDataState {
  return Object.fromEntries(
    Object.entries({ ...previous, currency }).filter(
      ([key, value]) =>
        !MONEY_KEYS.has(key) ||
        (value === null &&
          (key === 'stated_income_range' || key === 'total_credit_limit_all_cards')),
    ),
  )
}

function seedMissing(target: StructuredDataState, fields: Array<[string, unknown]>): void {
  for (const [key, value] of fields) {
    if (value != null && target[key] === undefined) target[key] = value
  }
}

export type ExperienceTemplateValues = {
  templateKey: BuiltInExperienceTemplateKey | null
  attempt: string
  outcome: string
  outcomeText: string
  occurredOn: string
  occurredPrecision: 'day' | 'month'
  details: Record<string, unknown>
  typedFields: Record<string, unknown>
}

export function toTemplateValues(
  templateKey: BuiltInExperienceTemplateKey | null,
  data: StructuredDataState,
): ExperienceTemplateValues {
  const template = templateKey ? EXPERIENCE_TEMPLATES[templateKey] : undefined
  const values = (fields: readonly { id: string }[]) =>
    Object.fromEntries(
      fields.filter(field => data[field.id] !== undefined).map(field => [field.id, data[field.id]]),
    )
  return {
    templateKey,
    attempt: typeof data.attempt === 'string' ? data.attempt : '',
    outcome: typeof data.result === 'string' ? data.result : '',
    outcomeText: typeof data.outcome_text === 'string' ? data.outcome_text : '',
    occurredOn: typeof data.application_date === 'string' ? data.application_date : '',
    occurredPrecision: data.occurred_precision === 'month' ? 'month' : 'day',
    details: values(template?.fields ?? []),
    typedFields: values(template?.typedFields ?? []),
  }
}

const PROFILE_FIELDS = new Set([
  'credit_score_range',
  'stated_income_range',
  'total_credit_limit_all_cards',
  'years_of_credit_history',
  'hard_inquiries_12m',
  'cards_opened_24m',
])

export function updateExperienceTemplateField(
  value: ExperienceTemplateValues,
  group: 'details' | 'typedFields',
  fieldId: string,
  fieldValue: unknown,
): ExperienceTemplateValues {
  const { [fieldId]: _previous, ...remaining } = value[group]
  const nextValue = fieldValue === undefined && PROFILE_FIELDS.has(fieldId) ? null : fieldValue
  return {
    ...value,
    [group]: nextValue === undefined ? remaining : { ...remaining, [fieldId]: nextValue },
  }
}

export function selectExperiencePrimaryTopic(
  data: StructuredDataState,
  templateKey: BuiltInExperienceTemplateKey | null,
  id: string,
  name: string,
  topicTemplateKey: string | null | undefined,
  profile: FinancialProfile | null | undefined,
  prefersFreeForm: boolean,
): { templateKey: BuiltInExperienceTemplateKey | null; data: StructuredDataState } {
  const tags = (data.topic_ids ?? []) as string[]
  if (!id)
    return {
      templateKey,
      data: {
        ...data,
        topic_name: name,
        topic_ids: [],
        pending_topic_ids: tags.length > 0 ? tags.slice(1) : data.pending_topic_ids,
      },
    }
  const nextKey = toBuiltInExperienceTemplateKey(topicTemplateKey)
  const keepsFreeForm =
    templateKey === null &&
    (prefersFreeForm ||
      (typeof data.outcome_text === 'string' && data.outcome_text.trim().length > 0))
  const reportFormat = keepsFreeForm ? null : nextKey
  const additionalTags =
    tags.length > 0 ? tags.slice(1) : ((data.pending_topic_ids as string[] | undefined) ?? [])
  const { pending_topic_ids: _pendingTopicIds, ...current } = data
  const selected = {
    topic_name: name,
    topic_ids: [id, ...additionalTags.filter(tag => tag !== id)],
    topic_names: data.topic_names ?? {},
    topic_template_key: nextKey,
  }
  if (reportFormat === templateKey)
    return { templateKey: reportFormat, data: { ...current, ...selected } }
  const next = {
    ...selected,
    application_date: data.application_date,
    occurred_precision: data.occurred_precision,
  }
  return {
    templateKey: reportFormat,
    data:
      reportFormat === 'credit_card' || reportFormat === 'bank_account'
        ? prepareDataForVertical(reportFormat, next, profile)
        : next,
  }
}
