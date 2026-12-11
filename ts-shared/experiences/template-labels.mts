export const EXPERIENCE_TEMPLATE_LABELS = {
  credit_card: 'shared.experienceTemplate.credit_card',
  bank_account: 'shared.experienceTemplate.bank_account',
  airline_loyalty: 'shared.experienceTemplate.airline_loyalty',
  university: 'shared.experienceTemplate.university',
  employer: 'shared.experienceTemplate.employer',
  citizenship_visa: 'shared.experienceTemplate.citizenship_visa',
  property_management: 'shared.experienceTemplate.property_management',
} as const

export type BuiltInExperienceTemplateKey = keyof typeof EXPERIENCE_TEMPLATE_LABELS

export function toBuiltInExperienceTemplateKey(
  value: unknown,
): BuiltInExperienceTemplateKey | null {
  return typeof value === 'string' && Object.hasOwn(EXPERIENCE_TEMPLATE_LABELS, value)
    ? (value as BuiltInExperienceTemplateKey)
    : null
}
