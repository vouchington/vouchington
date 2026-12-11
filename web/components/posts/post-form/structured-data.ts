import type { ExperienceTemplateKey, StructuredDataState } from '../experience-fields'

export function getPostStructuredData(input: {
  structuredData: StructuredDataState
  experienceTemplateKey: ExperienceTemplateKey | null
}) {
  const schemaStructuredData =
    input.experienceTemplateKey === 'bank_account'
      ? Object.fromEntries(
          Object.entries(input.structuredData).filter(
            ([key]) => key !== 'total_credit_limit_all_cards',
          ),
        )
      : input.structuredData
  return {
    ...schemaStructuredData,
    topic_name: undefined,
    vertical: input.experienceTemplateKey,
    schema_version: 1,
  }
}
