import { suspendUser, unsuspendUser } from '@services/users'
import { adminSetVoteWeight, adminClearVoteWeight } from '@services/vote-weight/admin-set'
import { setVoteWeightExternalMultipliers } from '@services/vote-weight/external-multipliers'
import { createAdminTool, adminInput, TEXT_INPUT } from './create-admin-tool.mts'
import { userReferenceSchema } from '../entity-reference-schema.mts'
import { adminRouteOutputSchema } from './output-schema.mts'

const successSchema = {
  type: 'object' as const,
  properties: { success: { const: true } },
  required: ['success'],
  additionalProperties: false,
}
export const adminAccountControlTools = [
  createAdminTool<{ userId: string; reason?: string }>({
    name: 'suspend_user',
    description:
      'Suspend an account. Self, staff (administrator or moderator) and platform account targets are refused; a platform account is any account whose account_type is not null (official, system or ai_agent).',
    scope: 'account-enforcement:suspend',
    api: { method: 'PUT', path: '/api/v1/users/:userId/suspension' },
    parameters: adminInput({ userId: userReferenceSchema, reason: TEXT_INPUT }, ['userId']),
    outputSchema: adminRouteOutputSchema({
      method: 'PUT',
      path: '/api/v1/users/:userId/suspension',
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    run: async (user, args) => ({
      user: await suspendUser(user, args.userId, 'refuse', args.reason),
    }),
  }),
  createAdminTool<{ userId: string }>({
    name: 'unsuspend_user',
    description: 'Lift an active suspension unless a copyright termination remains in effect.',
    scope: 'account-enforcement:suspend',
    api: { method: 'DELETE', path: '/api/v1/users/:userId/suspension' },
    parameters: adminInput({ userId: userReferenceSchema }, ['userId']),
    outputSchema: adminRouteOutputSchema({
      method: 'DELETE',
      path: '/api/v1/users/:userId/suspension',
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    run: async (user, args) => ({ user: await unsuspendUser(user, args.userId) }),
  }),
  createAdminTool<{ userId: string; weight: number }>({
    name: 'set_user_vote_weight',
    description: 'Set an existing account vote weight between zero and one million.',
    scope: 'account-enforcement:vote-weight',
    api: { method: 'PUT', path: '/api/v1/users/:userId/vote-weight' },
    parameters: adminInput(
      { userId: userReferenceSchema, weight: { type: 'number', minimum: 0, maximum: 1000000 } },
      ['userId', 'weight'],
    ),
    outputSchema: successSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    run: async (user, args) => {
      await adminSetVoteWeight(user.id, args.userId, args.weight)
      return { success: true }
    },
  }),
  createAdminTool<{ userId: string }>({
    name: 'clear_user_vote_weight',
    description: 'Clear an existing account override so its calculated vote weight applies again.',
    scope: 'account-enforcement:vote-weight',
    api: { method: 'DELETE', path: '/api/v1/users/:userId/vote-weight' },
    parameters: adminInput({ userId: userReferenceSchema }, ['userId']),
    outputSchema: successSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    run: async (user, args) => {
      await adminClearVoteWeight(user.id, args.userId)
      return { success: true }
    },
  }),
  createAdminTool<{ multipliers: { user_id: string; multiplier: number | null }[] }>({
    name: 'set_user_vote_weight_external_multipliers',
    description:
      'Set or clear (null) the external vote-weight multiplier, from zero to ten, for up to 500 accounts. It applies on top of the calculated weight, not an override.',
    scope: 'account-enforcement:vote-weight',
    api: { method: 'PUT', path: '/api/v1/vote-weight/external-multipliers' },
    parameters: adminInput(
      {
        multipliers: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          items: {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid', description: 'User id' },
              multiplier: {
                anyOf: [{ type: 'number', minimum: 0, maximum: 10 }, { type: 'null' }],
              },
            },
            required: ['user_id', 'multiplier'],
            additionalProperties: false,
          },
        },
      },
      ['multipliers'],
    ),
    outputSchema: successSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    run: async (_user, args) => {
      await setVoteWeightExternalMultipliers(
        args.multipliers.map(({ user_id, multiplier }) => ({ userId: user_id, multiplier })),
      )
      return { success: true }
    },
  }),
]
