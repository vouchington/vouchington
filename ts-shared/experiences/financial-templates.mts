import { EXPERIENCE_TEMPLATE_LABELS } from './template-labels.mts'
import { type ExperienceField, defineExperienceTemplate } from './template-schema.mts'
import { applicationOutcomes, offerOutcomes } from './template-outcomes.mts'

// These fields can be shared across templates and populated from a person's profile.
export const EXPERIENCE_CONTEXT_FIELDS = {
  credit_score_range: {
    id: 'credit_score_range',
    labelKey: 'shared.experienceTemplate.credit_score_range.label',
    kind: 'choice',
    options: [
      { value: '300-579', labelKey: 'shared.experienceTemplate.credit_score_range.range_300_579' },
      { value: '580-669', labelKey: 'shared.experienceTemplate.credit_score_range.range_580_669' },
      { value: '670-739', labelKey: 'shared.experienceTemplate.credit_score_range.range_670_739' },
      { value: '740-799', labelKey: 'shared.experienceTemplate.credit_score_range.range_740_799' },
      { value: '800-850', labelKey: 'shared.experienceTemplate.credit_score_range.range_800_850' },
    ],
  },
  stated_income_range: {
    id: 'stated_income_range',
    labelKey: 'shared.experienceTemplate.stated_income_range',
    kind: 'money_range',
  },
  existing_relationship: {
    id: 'existing_relationship',
    labelKey: 'shared.experienceTemplate.existing_relationship',
    kind: 'boolean',
  },
} as const satisfies Record<string, ExperienceField>

export const FINANCIAL_EXPERIENCE_TEMPLATES = {
  credit_card: defineExperienceTemplate({
    id: 'credit_card',
    guideSlug: 'credit-cards',
    labelKey: EXPERIENCE_TEMPLATE_LABELS.credit_card,
    attempts: [
      {
        id: 'apply',
        labelKey: 'shared.experienceTemplate.apply',
        outcomes: [
          ...applicationOutcomes,
          { id: 'counter_offer', labelKey: 'shared.experienceTemplate.counter_offer' },
        ],
      },
      {
        id: 'credit_limit_increase',
        labelKey: 'shared.experienceTemplate.credit_limit_increase',
        outcomes: applicationOutcomes,
      },
      {
        id: 'retention_call',
        labelKey: 'shared.experienceTemplate.retention_call',
        outcomes: [
          ...offerOutcomes,
          { id: 'retention_offer', labelKey: 'shared.experienceTemplate.retention_offer' },
        ],
      },
      {
        id: 'sign_up_bonus',
        labelKey: 'shared.experienceTemplate.sign_up_bonus',
        outcomes: [
          ...offerOutcomes,
          { id: 'sign_up_bonus', labelKey: 'shared.experienceTemplate.sign_up_bonus' },
        ],
      },
    ],
    fields: [
      EXPERIENCE_CONTEXT_FIELDS.stated_income_range,
      EXPERIENCE_CONTEXT_FIELDS.existing_relationship,
      {
        id: 'application_method',
        labelKey: 'shared.experienceTemplate.application_method.label',
        kind: 'choice',
        options: [
          { value: 'online', labelKey: 'shared.experienceTemplate.application_method.online' },
          {
            value: 'in_branch',
            labelKey: 'shared.experienceTemplate.application_method.in_branch',
          },
          { value: 'phone', labelKey: 'shared.experienceTemplate.application_method.phone' },
          {
            value: 'pre_approved',
            labelKey: 'shared.experienceTemplate.application_method.pre_approved',
          },
        ],
      },
      {
        id: 'is_business_application',
        labelKey: 'shared.experienceTemplate.is_business_application',
        kind: 'boolean',
      },
      {
        id: 'hard_inquiries_12m',
        labelKey: 'shared.experienceTemplate.hard_inquiries_12m',
        kind: 'integer',
        minimum: 0,
        maximum: 100,
      },
      {
        id: 'cards_opened_24m',
        labelKey: 'shared.experienceTemplate.cards_opened_24m',
        kind: 'integer',
        minimum: 0,
        maximum: 100,
      },
      {
        id: 'years_of_credit_history',
        labelKey: 'shared.experienceTemplate.years_of_credit_history',
        kind: 'integer',
        minimum: 0,
        maximum: 100,
      },
      {
        id: 'total_credit_limit_all_cards',
        labelKey: 'shared.experienceTemplate.total_credit_limit_all_cards',
        kind: 'money',
      },
    ],
    typedFields: [
      EXPERIENCE_CONTEXT_FIELDS.credit_score_range,
      { id: 'credit_limit', labelKey: 'shared.experienceTemplate.credit_limit', kind: 'money' },
    ],
  }),
  bank_account: defineExperienceTemplate({
    id: 'bank_account',
    guideSlug: 'bank-accounts',
    labelKey: EXPERIENCE_TEMPLATE_LABELS.bank_account,
    attempts: [
      { id: 'apply', labelKey: 'shared.experienceTemplate.apply', outcomes: applicationOutcomes },
      {
        id: 'sign_up_bonus',
        labelKey: 'shared.experienceTemplate.sign_up_bonus',
        outcomes: [
          ...offerOutcomes,
          { id: 'sign_up_bonus', labelKey: 'shared.experienceTemplate.sign_up_bonus' },
        ],
      },
    ],
    fields: [
      EXPERIENCE_CONTEXT_FIELDS.stated_income_range,
      EXPERIENCE_CONTEXT_FIELDS.existing_relationship,
      {
        id: 'account_type',
        labelKey: 'shared.experienceTemplate.account_type.label',
        kind: 'choice',
        options: [
          { value: 'checking', labelKey: 'shared.experienceTemplate.account_type.checking' },
          { value: 'savings', labelKey: 'shared.experienceTemplate.account_type.savings' },
          { value: 'cd', labelKey: 'shared.experienceTemplate.account_type.cd' },
          {
            value: 'money_market',
            labelKey: 'shared.experienceTemplate.account_type.money_market',
          },
        ],
      },
      { id: 'bonus_amount', labelKey: 'shared.experienceTemplate.bonus_amount', kind: 'money' },
      {
        id: 'minimum_balance_requirement',
        labelKey: 'shared.experienceTemplate.minimum_balance_requirement',
        kind: 'money',
      },
      {
        id: 'direct_deposit_setup',
        labelKey: 'shared.experienceTemplate.direct_deposit_setup',
        kind: 'boolean',
      },
    ],
    typedFields: [
      EXPERIENCE_CONTEXT_FIELDS.credit_score_range,
      {
        id: 'bonus_requirements',
        labelKey: 'shared.experienceTemplate.bonus_requirements',
        kind: 'short_text',
        maxLength: 500,
      },
    ],
  }),
}
