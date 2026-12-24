import { componentSchema } from './route-response-schema.mts'
import type { ToolOutputSchema } from '@vouchington/mcp-server/types'

export type Schema = Record<string, unknown>
export const text: Schema = { type: 'string' }
export const number: Schema = { type: 'number' }
export const boolean: Schema = { type: 'boolean' }
export const nullOr = (value: Schema): Schema => ({ anyOf: [value, { type: 'null' }] })
export const array = (items: Schema): Schema => ({ type: 'array', items })
export const map = (value: Schema): Schema => ({ type: 'object', additionalProperties: value })
export const object = (
  properties: Record<string, Schema>,
  required = Object.keys(properties),
): ToolOutputSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
export const component = (name: string): ToolOutputSchema =>
  componentSchema(name) as ToolOutputSchema
export const reference = (kind: string): Schema =>
  object({ __entity_type: { const: kind }, id: text })
export const pageInfo = () => component('PageInfo')

/** A component-backed entity with only explicitly listed REST-added/omitted fields. */
export function changeComponent(
  name: string,
  add: Record<string, Schema> = {},
  omit: readonly string[] = [],
): ToolOutputSchema {
  const schema = component(name)
  const properties = Object.fromEntries(
    Object.entries(schema['properties'] as Record<string, Schema>).filter(
      ([key]) => !omit.includes(key),
    ),
  )
  return {
    ...schema,
    properties: { ...properties, ...add },
    required: [
      ...((schema['required'] as string[] | undefined) ?? []).filter(key => !omit.includes(key)),
      ...Object.keys(add),
    ],
  }
}

export const ban = (): Schema =>
  object({
    id: text,
    community_id: text,
    user_id: text,
    banned_by_id: nullOr(text),
    reason: nullOr(text),
    expires_at: nullOr(text),
    created_at: text,
    updated_at: text,
    lifted_at: nullOr(text),
    lifted_by_id: nullOr(text),
  })
export const restriction = (): Schema =>
  object({
    id: text,
    community_id: text,
    restriction_type: {
      enum: ['require_post_approval', 'no_new_member_posts', 'no_links', 'approved_members_only'],
    },
    activated_by_id: nullOr(text),
    activated_at: text,
    expires_at: nullOr(text),
    created_at: text,
    updated_at: text,
    lifted_at: nullOr(text),
    lifted_by_id: nullOr(text),
    reason: nullOr(text),
  })

export const moderatorAction = () =>
  object({
    id: text,
    community_id: nullOr(text),
    moderation_transparency_community_id: nullOr(text),
    actor_user_id: nullOr(text),
    action_type: text,
    post_id: nullOr(text),
    target_user_id: nullOr(text),
    report_id: nullOr(text),
    review_dispute_id: nullOr(text),
    community_application_id: nullOr(text),
    moderation_appeal_id: nullOr(text),
    topic_claim_id: nullOr(text),
    report_integrity_flag_id: nullOr(text),
    report_abuse_penalty_id: nullOr(text),
    agent_moderation_id: nullOr(text),
    oauth_client_id: nullOr(text),
    user_moderator_note_id: nullOr(text),
    hostname_crawler_configuration_id: nullOr(text),
    topic_id: nullOr(text),
    operation_request_action_id: nullOr(text),
    queue_name: nullOr(text),
    scheduled_job_key: nullOr(text),
    backfill_key: nullOr(text),
    rss_category_text: nullOr(text),
    admin_import_batch_id: nullOr(text),
    reason: nullOr(text),
    metadata: component('Record_string_unknown'),
    created_at: text,
  })

export const modlogPost = () =>
  object({
    id: text,
    post_type: text,
    state: {
      enum: ['available', 'deleted', 'unavailable'],
      description: 'Whether the title can be shown, not whether the post is published.',
    },
    title: nullOr(text),
    declared_language: nullOr(text),
    lingua_rs_detected_language: nullOr(text),
    can_open: boolean,
    slug: nullOr(text),
    root_post_id: nullOr(text),
    root_post_type: nullOr(text),
    root_slug: nullOr(text),
    reinstate_source_key: {
      ...nullOr(text),
      description: 'Null means Reinstate is not available for the post.',
    },
  })
