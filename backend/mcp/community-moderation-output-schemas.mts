import type { ToolApiEndpoint, ToolOutputSchema } from '@vouchington/mcp-server/types'
import { adminOutputSchema } from './untrusted-output.mts'
import {
  COMMUNITY_MODERATION_NO_CONTENT_SCHEMA,
  COMMUNITY_MODERATION_UNTRUSTED_FIELDS,
  communityModerationNamedOutput,
} from './community-moderation-contract.mts'
import { communityModerationRoutes } from './community-moderation-routes.mts'
import { communityModerationReadOutput } from './community-moderation-output-reads.mts'
import {
  communityModerationIsNoContent,
  communityModerationWriteOutput,
} from './community-moderation-output-writes.mts'

export function communityModerationOutputSchema(endpoint: ToolApiEndpoint): ToolOutputSchema {
  const route = communityModerationRoutes.find(
    entry => entry.method === endpoint.method && entry.path === endpoint.path,
  )
  if (!route)
    throw new Error(`Unapproved community moderation route ${endpoint.method}:${endpoint.path}`)
  if (communityModerationIsNoContent(route.option)) return COMMUNITY_MODERATION_NO_CONTENT_SCHEMA
  // The invite tool omits REST's recipient profiles.
  const named = route.option === 'list_invites' ? null : communityModerationNamedOutput(endpoint)
  if (named && route.option === 'list_pending_posts') {
    // The tool returns an empty map when REST would omit the field.
    return { ...named, required: [...(named['required'] as string[]), 'post_link_embeds'] }
  }
  if (named) return named
  const schema =
    communityModerationReadOutput(route.option) ?? communityModerationWriteOutput(route.option)
  if (!schema) throw new Error(`No community moderation output contract for ${route.option}`)
  return adminOutputSchema(schema, [...COMMUNITY_MODERATION_UNTRUSTED_FIELDS]) as ToolOutputSchema
}
