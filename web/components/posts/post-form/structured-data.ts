import type { StructuredDataState } from '../experience-fields-state'
import type { Post } from '@/types/posts'

type ExperienceSubmission = {
  structuredData: StructuredDataState
  experienceTemplateKey: string | null
}

export function getPostStructuredData(input: ExperienceSubmission) {
  const {
    topic_name: _topicName,
    topic_names: _topicNames,
    topic_template_key: _topicTemplateKey,
    pending_topic_ids: _pendingTopicIds,
    vertical: _vertical,
    schema_version: _schemaVersion,
    ...fields
  } = input.structuredData
  const data = Object.fromEntries(
    Object.entries(fields).filter(
      ([key, value]) =>
        value != null &&
        !(key === 'occurred_precision' && !fields.application_date) &&
        !(input.experienceTemplateKey === 'bank_account' && key === 'total_credit_limit_all_cards'),
    ),
  )
  if (
    input.experienceTemplateKey === 'credit_card' ||
    input.experienceTemplateKey === 'bank_account'
  ) {
    data.currency ??= 'usd'
  }
  return data
}

export function hasExperienceSubmissionChanged(input: ExperienceSubmission, post: Post): boolean {
  const savedTemplateKey = post.experience_template_key ?? null
  if (input.experienceTemplateKey !== savedTemplateKey) return true

  const current = getPostStructuredData(input)
  const saved = getPostStructuredData({
    experienceTemplateKey: savedTemplateKey,
    structuredData: (post.structured_data as StructuredDataState | null) ?? {},
  })
  return JSON.stringify(sortJsonValue(current)) !== JSON.stringify(sortJsonValue(saved))
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, child]) => [key, sortJsonValue(child)]),
  )
}
