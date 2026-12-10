import type { StructuredDataState } from '../experience-fields-state'

export function getPostStructuredData(input: {
  structuredData: StructuredDataState
  experienceTemplateKey: string | null
}) {
  const {
    topic_name: _topicName,
    topic_names: _topicNames,
    vertical: _vertical,
    schema_version: _schemaVersion,
    ...fields
  } = input.structuredData
  if (input.experienceTemplateKey !== 'bank_account') return fields
  const { total_credit_limit_all_cards: _profileOnly, ...submitted } = fields
  return submitted
}
