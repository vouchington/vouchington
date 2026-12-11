import assert from 'http-assert'
import { CURRENCIES, isMoney, isMoneyRange } from '@ts-shared/money'
import {
  EXPERIENCE_TEMPLATES,
  experienceFieldSchema,
  type BuiltInExperienceTemplateKey,
} from '@ts-shared/experiences'
import { ajv, assertValidStructuredData, structuredDataSchemaError } from './validate.mts'

const experienceSubmissionProperties = {
  topic_ids: {
    type: 'array',
    minItems: 1,
    uniqueItems: true,
    items: { type: 'string', format: 'uuid' },
  },
  application_date: { type: 'string', format: 'date' },
  occurred_precision: { type: 'string', enum: ['day', 'month'] },
}

const templateValidators = new Map(
  Object.values(EXPERIENCE_TEMPLATES).map(template => [
    template.id,
    ajv.compile({
      ...template.detailsSchema,
      required: ['topic_ids', 'result'],
      properties: {
        ...template.detailsSchema.properties,
        ...Object.fromEntries(
          template.typedFields.map(field => [field.id, experienceFieldSchema(field)]),
        ),
        ...experienceSubmissionProperties,
        attempt: { type: 'string' },
        result: { type: 'string' },
        currency: { type: 'string', enum: CURRENCIES.map(currency => currency.code) },
      },
    }),
  ]),
)

const freeFormValidator = ajv.compile({
  type: 'object',
  additionalProperties: false,
  required: ['topic_ids', 'outcome_text'],
  properties: {
    ...experienceSubmissionProperties,
    outcome_text: { type: 'string', minLength: 1, maxLength: 140, pattern: '\\S' },
  },
})

export function validateExperienceSubmission(
  templateKey: string | null | undefined,
  value: unknown,
  topicIdsMaxItems: number,
  previous?: SavedExperienceFields,
): string[] {
  assert(
    value !== null && typeof value === 'object' && !Array.isArray(value),
    422,
    'structured_data must be an object',
  )
  const data = value as Record<string, unknown>
  // Released Swift and .NET compose clients still submit the version-1 financial report shape.
  if (data.schema_version === 1 && data.attempt === undefined && templateKey) {
    return assertValidStructuredData(templateKey, data, { topicIdsMaxItems }).topic_ids
  }
  const validate = templateKey ? templateValidators.get(templateKey) : freeFormValidator
  assert(validate, 422, 'Invalid experience_template_key')
  if (!validate(data)) throw structuredDataSchemaError(validate.errors)
  const topicIds = data.topic_ids as string[]
  assert(topicIds.length <= topicIdsMaxItems, 422, 'Too many experience topics')
  const sameReport = previous?.topic_ids?.[0] === topicIds[0]
  if (data.application_date === undefined && !(sameReport && previous.application_date == null)) {
    throw missingRequiredField('application_date')
  }
  if (data.occurred_precision === 'month') {
    assert(
      typeof data.application_date === 'string' && data.application_date.endsWith('-01'),
      422,
      'A month must use its first day',
    )
  }
  if (templateKey) {
    const template = EXPERIENCE_TEMPLATES[templateKey as BuiltInExperienceTemplateKey]
    const attempt = template.attempts.find(item => item.id === data.attempt)
    const keepsUnknownAttempt =
      sameReport && previous.attempt == null && previous.result === data.result
    if (data.attempt === undefined && !keepsUnknownAttempt) throw missingRequiredField('attempt')
    assert(
      data.attempt === undefined || attempt?.outcomes.some(outcome => outcome.id === data.result),
      422,
      'Outcome is invalid for this attempt',
    )
    for (const field of [...template.fields, ...template.typedFields]) {
      const fieldValue = data[field.id]
      if (field.kind === 'money' && isMoney(fieldValue)) {
        assert(fieldValue.currency === data.currency, 422, 'Experience money must use its currency')
      }
      if (field.kind === 'money_range' && fieldValue !== undefined) {
        assert(isMoneyRange(fieldValue), 422, 'Invalid experience money range')
        assert(
          fieldValue.minimum.currency === data.currency,
          422,
          'Experience money must use its currency',
        )
      }
    }
  }
  return topicIds
}

export type SavedExperienceFields = {
  topic_ids?: string[]
  application_date?: string | null
  attempt?: string | null
  result?: string | null
}

function missingRequiredField(field: 'application_date' | 'attempt') {
  return structuredDataSchemaError([
    {
      keyword: 'required',
      instancePath: '',
      schemaPath: '#/required',
      message: `must have required property '${field}'`,
      params: { missingProperty: field },
    },
  ])
}
