import assert from 'http-assert'
import { isAdminUser, isModerationStaff, assertNotSuspended } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import { SCOPE_DEFINITIONS, type ApiScope } from '@modules/scopes'
import type { Tool, ToolAnnotations, ToolMeta } from '@services/openai-agents/tool-types'
import type { ToolApiEndpoint, ToolOutputSchema } from '@vouchington/mcp-server/types'
import { requirePrivateToolUser } from '../private-user.mts'
import { resolveReferenceFields } from '@services/entity-references'
import { findSchemaViolation } from '@vouchington/mcp-server/schema'
import { adminOutputSchema, wrapAdminOutput } from '../untrusted-output.mts'

type AdminToolConfig<TArgs> = {
  switch?: 'copyright.mcpDecisionTools'
  auditRationale?: true
  name: string
  description: string
  scope: ApiScope
  /** Moderation tools may opt in to the same moderator/admin role as their REST route. */
  authorization?: 'moderation_staff'
  suspendedAccess?: 'free'
  /** One REST endpoint, or several when an option selects which twin the call runs. */
  api: ToolApiEndpoint | readonly ToolApiEndpoint[]
  /** Picks the REST route a call exercises when `api` lists several, so only its limits are charged. */
  selectApi?: ToolMeta['selectApi']
  /** Picks the output schema a call must satisfy when `outputSchema` is a union of the routes' shapes. */
  selectOutputSchema?: ToolMeta['selectOutputSchema']
  parameters: Record<string, unknown>
  outputSchema: ToolOutputSchema
  annotations: ToolAnnotations
  run: (currentUser: PrivateUser, args: TArgs) => Promise<unknown>
}

export function createAdminTool<TArgs>(config: AdminToolConfig<TArgs>): Tool<TArgs> {
  const audience = SCOPE_DEFINITIONS[config.scope].audience
  assert(audience === 'admin' || audience === 'legal', 500, 'Staff tool scope required')
  assert(
    !config.authorization || audience === 'admin',
    500,
    'Moderation staff tools require admin audience',
  )
  const prerequisite = SCOPE_DEFINITIONS[config.scope].requires
  return {
    schema: {
      name: config.name,
      type: 'function',
      description: config.description,
      parameters: config.parameters,
      strict: null,
    },
    roles:
      config.authorization === 'moderation_staff'
        ? { administrator: true, moderator: true, user: false }
        : { administrator: true, user: false },
    meta: {
      title: config.name[0]!.toUpperCase() + config.name.slice(1).replaceAll('_', ' '),
      audience,
      requiredScopes: prerequisite ? [prerequisite as ApiScope, config.scope] : [config.scope],
      annotations: config.annotations,
      api: Array.isArray(config.api) ? [...config.api] : [config.api],
      ...(config.selectApi ? { selectApi: config.selectApi } : {}),
      ...(config.selectOutputSchema ? { selectOutputSchema: config.selectOutputSchema } : {}),
      outputSchema: adminOutputSchema(config.outputSchema) as ToolOutputSchema,
      ...(config.switch ? { switch: config.switch } : {}),
      ...(config.auditRationale ? { auditRationale: true } : {}),
      ...(config.suspendedAccess ? { suspendedAccess: config.suspendedAccess } : {}),
    },
    function: currentUser => async args => {
      const user = await requirePrivateToolUser(currentUser)
      assert(
        config.authorization === 'moderation_staff' ? isModerationStaff(user) : isAdminUser(user),
        403,
        config.authorization === 'moderation_staff'
          ? 'Moderator or administrator role required'
          : 'Administrator role required',
      )
      if (!config.annotations.readOnlyHint) assertNotSuspended(user)
      const error = findSchemaViolation(config.parameters, args)
      assert(!error, 422, 'Invalid tool arguments')
      return wrapAdminOutput(await config.run(user, await resolveAdminReferences(args)))
    },
  }
}

export const UUID_INPUT = { type: 'string', format: 'uuid' }

const ADMIN_REFERENCE_FIELDS = {
  userId: 'user',
  user_id: 'user',
  actor_user_id: 'user',
  accountUserId: 'user',
  topic_id: 'topic',
  referral_program_id: 'topic',
  community_id: 'community',
  communityId: 'community',
} as const

async function resolveAdminReferences<TArgs>(args: TArgs): Promise<TArgs> {
  if (!args || typeof args !== 'object') return args
  const input = { ...(args as Record<string, unknown>) }
  const next = await resolveReferenceFields(input, ADMIN_REFERENCE_FIELDS)
  return next as TArgs
}
export const TEXT_INPUT = { type: 'string', minLength: 1, maxLength: 2000 }
export const PAGE_INPUT = {
  after: { type: 'string' },
  limit: { type: 'integer', minimum: 1, maximum: 100 },
}
export function adminInput(
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> {
  return { type: 'object', properties, required, additionalProperties: false }
}
