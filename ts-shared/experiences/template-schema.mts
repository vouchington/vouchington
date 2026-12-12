import { moneyRangeSchema, moneySchema } from './json-schemas.mts'

export type ExperienceField = {
  id: string
  labelKey: string
} & (
  | { kind: 'choice'; options: readonly { value: string; labelKey: string }[] }
  | { kind: 'money' | 'money_range' | 'date' | 'boolean' }
  | { kind: 'integer'; minimum: number; maximum: number }
  | { kind: 'short_text'; maxLength: number }
)

export type ExperienceAttempt = {
  id: string
  labelKey: string
  outcomes: readonly { id: string; labelKey: string }[]
}

export type ExperienceTemplate = {
  id: string
  labelKey: string
  guideSlug?: string
  attempts: readonly ExperienceAttempt[]
  /** Optional fields stored in the display-only details column. */
  fields: readonly ExperienceField[]
  /** Optional fields stored in typed columns, never in details. */
  typedFields: readonly ExperienceField[]
  detailsSchema: {
    $schema: 'http://json-schema.org/draft-07/schema#'
    type: 'object'
    additionalProperties: false
    properties: Record<string, object>
  }
}

export function experienceFieldSchema(field: ExperienceField): object {
  switch (field.kind) {
    case 'choice':
      return { type: 'string', enum: field.options.map(option => option.value) }
    case 'money':
      return moneySchema
    case 'money_range':
      return moneyRangeSchema
    case 'integer':
      return { type: 'integer', minimum: field.minimum, maximum: field.maximum }
    case 'date':
      return { type: 'string', format: 'date' }
    case 'boolean':
      return { type: 'boolean' }
    case 'short_text':
      return { type: 'string', maxLength: field.maxLength }
  }
}

export function defineExperienceTemplate(
  definition: Omit<ExperienceTemplate, 'detailsSchema'>,
): ExperienceTemplate {
  return {
    ...definition,
    detailsSchema: {
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(
        definition.fields.map(field => [field.id, experienceFieldSchema(field)]),
      ),
    },
  }
}
