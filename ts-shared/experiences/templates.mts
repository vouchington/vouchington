import { type ExperienceTemplate, defineExperienceTemplate } from './template-schema.mts'
import { applicationOutcomes } from './template-outcomes.mts'
import { FINANCIAL_EXPERIENCE_TEMPLATES } from './financial-templates.mts'
export { experienceFieldSchema, type ExperienceField } from './template-schema.mts'

export const EXPERIENCE_TEMPLATES = {
  ...FINANCIAL_EXPERIENCE_TEMPLATES,
  airline_loyalty: defineExperienceTemplate({
    id: 'airline_loyalty',
    labelKey: 'shared.experienceTemplate.airline_loyalty',
    attempts: [
      { id: 'join', labelKey: 'shared.experienceTemplate.join', outcomes: applicationOutcomes },
      { id: 'redeem', labelKey: 'shared.experienceTemplate.redeem', outcomes: applicationOutcomes },
      {
        id: 'status_match',
        labelKey: 'shared.experienceTemplate.status_match',
        outcomes: applicationOutcomes,
      },
    ],
    fields: [],
    typedFields: [],
  }),
  university: defineExperienceTemplate({
    id: 'university',
    labelKey: 'shared.experienceTemplate.university',
    attempts: [
      {
        id: 'apply',
        labelKey: 'shared.experienceTemplate.apply',
        outcomes: [
          ...applicationOutcomes,
          { id: 'waitlisted', labelKey: 'shared.experienceTemplate.waitlisted' },
        ],
      },
      {
        id: 'financial_aid',
        labelKey: 'shared.experienceTemplate.financial_aid',
        outcomes: applicationOutcomes,
      },
    ],
    fields: [],
    typedFields: [],
  }),
  employer: defineExperienceTemplate({
    id: 'employer',
    labelKey: 'shared.experienceTemplate.employer',
    attempts: [
      {
        id: 'apply',
        labelKey: 'shared.experienceTemplate.apply',
        outcomes: [
          ...applicationOutcomes,
          { id: 'offer', labelKey: 'shared.experienceTemplate.offer' },
        ],
      },
      {
        id: 'promotion',
        labelKey: 'shared.experienceTemplate.promotion',
        outcomes: applicationOutcomes,
      },
    ],
    fields: [],
    typedFields: [],
  }),
  citizenship_visa: defineExperienceTemplate({
    id: 'citizenship_visa',
    labelKey: 'shared.experienceTemplate.citizenship_visa',
    attempts: [
      { id: 'apply', labelKey: 'shared.experienceTemplate.apply', outcomes: applicationOutcomes },
      { id: 'renew', labelKey: 'shared.experienceTemplate.renew', outcomes: applicationOutcomes },
    ],
    fields: [],
    typedFields: [],
  }),
  property_management: defineExperienceTemplate({
    id: 'property_management',
    labelKey: 'shared.experienceTemplate.property_management',
    attempts: [
      { id: 'apply', labelKey: 'shared.experienceTemplate.apply', outcomes: applicationOutcomes },
      {
        id: 'maintenance',
        labelKey: 'shared.experienceTemplate.maintenance',
        outcomes: [
          { id: 'completed', labelKey: 'shared.experienceTemplate.completed' },
          { id: 'denied', labelKey: 'shared.experienceTemplate.denied' },
          { id: 'pending', labelKey: 'shared.experienceTemplate.pending' },
        ],
      },
      { id: 'renew', labelKey: 'shared.experienceTemplate.renew', outcomes: applicationOutcomes },
    ],
    fields: [],
    typedFields: [],
  }),
} satisfies Record<string, ExperienceTemplate>

export type BuiltInExperienceTemplateKey = keyof typeof EXPERIENCE_TEMPLATES

export const EXPERIENCE_OUTCOME_KEYS = [
  ...new Set(
    Object.values(EXPERIENCE_TEMPLATES).flatMap(template =>
      template.attempts.flatMap(attempt => attempt.outcomes.map(outcome => outcome.id)),
    ),
  ),
].toSorted()
