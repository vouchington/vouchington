import contracts from '@voucha/api-contracts/v1/request-contracts.json' with { type: 'json' }
import {
  postReferenceSchema,
  communityReferenceSchema,
  topicReferenceSchema,
} from './entity-reference-schema.mts'
import { inlineSchemaReferences, successSchema } from '@vouchington/mcp-server/schema'
import { mcpPostSchema } from './mcp-post-output.mts'

export const POST_WRITE_SCOPES = ['posts:read', 'posts:write'] as const
export const POST_WRITE_RESULT_SCHEMA = successSchema({ post: mcpPostSchema() })
export { postReferenceSchema }

/** Reuse the current REST input contract without changing or regenerating REST contracts. */
export function postWriteParameters(
  operation: 'POST:/api/v1/posts' | 'PATCH:/api/v1/posts/:idOrSlug',
) {
  const source = contracts as unknown as {
    components: Record<string, Record<string, unknown>>
    operations: Record<string, { body: Record<string, unknown> }>
  }
  const schema = inlineSchemaReferences(source.operations[operation]!.body, source.components)
  const properties = schema['properties'] as Record<string, Record<string, unknown>>
  const fields = Object.fromEntries(
    Object.entries(properties).filter(
      ([name]) =>
        ![
          'hp_website',
          'hp_phone',
          'cf_turnstile_response',
          'recaptcha_token',
          // Post scopes alone do not grant access to household financial profiles.
          'subject_individual_id',
        ].includes(name) &&
        !(operation.startsWith('POST:') && name === 'root_post_id') &&
        !(
          operation.startsWith('PATCH:') &&
          [
            'images',
            'post_type',
            'parent_post_id',
            'root_post_id',
            'community_id',
            'url',
            'url_id',
          ].includes(name)
        ),
    ),
  )
  if (operation.startsWith('POST:'))
    fields['post_type'] = {
      type: 'string',
      enum: [
        'discussion',
        'review',
        'experience',
        'topic_recommendation',
        'comment',
        'story',
        'link',
        'article',
        'blog_post',
      ],
    }
  return { ...schema, type: 'object', properties: fields, additionalProperties: false }
}

export { loadWritablePost } from '@services/posts/authorization'

export function postCreateParameters() {
  const parameters = postWriteParameters('POST:/api/v1/posts')
  const postProperties = parameters.properties as Record<string, Record<string, unknown>>
  const properties = Object.fromEntries(
    Object.entries(postProperties).map(([name, field]) => [
      name,
      loosenTopicIdentifiers(describeReferenceField(name, field)),
    ]),
  )

  return { ...parameters, properties }
}

/** A natural-key reference replaces the UUID format with the reference description. */
function describeReferenceField(
  name: string,
  field: Record<string, unknown>,
): Record<string, unknown> {
  const description =
    name === 'community_id'
      ? communityReferenceSchema.description
      : name === 'parent_post_id' || name === 'follow_up_to_post_id'
        ? postReferenceSchema.description
        : undefined
  if (description === undefined) return field
  const { format: _format, ...rest } = field
  return { ...rest, description }
}

function loosenTopicIdentifiers(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(loosenTopicIdentifiers)
  const record = value as Record<string, unknown>
  const loosened =
    record.topic_id && typeof record.topic_id === 'object' && !Array.isArray(record.topic_id)
      ? (() => {
          const { format: _format, ...topic } = record.topic_id as Record<string, unknown>
          return {
            ...record,
            topic_id: { ...topic, description: topicReferenceSchema.description },
          }
        })()
      : record
  return Object.fromEntries(
    Object.entries(loosened).map(([key, child]) => [key, loosenTopicIdentifiers(child)]),
  )
}
