import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser, readTestUserVoteWeightColumns } from '@voucha/test-helpers'
import { readStaffActionHistory } from '@voucha/test-helpers/staff-action-history'
import { readAdminWorkflowVoteWeight } from '@voucha/test-helpers/admin-workflow-fixtures'
import { getPrivateUserByAny } from '@services/users'
import { callMcpTool } from './call-tool.mts'
import { ADMIN_MCP_SERVER_CONFIG } from './config.mts'
import type { PrivateUser } from '@services/users/types'

const invoke = (user: PrivateUser, name: string, args: unknown) =>
  callMcpTool(
    name,
    args,
    { ...user, membership_plan: null },
    ['account-enforcement:read', 'account-enforcement:suspend', 'account-enforcement:vote-weight'],
    ADMIN_MCP_SERVER_CONFIG,
  )
function error(result: Awaited<ReturnType<typeof invoke>>, status: number) {
  expect(result.isError).toBe(true)
  const block = result.content[0]!
  if (block.type !== 'text') throw new Error('Expected typed error')
  expect(JSON.parse(block.text)).toMatchObject({ error: { status, retryable: false } })
}

describe('registered account recovery and vote weight tools', () => {
  it('unsuspends an account with attributed history and refuses an already active account', async () => {
    const admin = await createTestUser({ administrator: true })
    const target = await createTestUser()
    expect(
      (
        await invoke(admin, 'set_user_suspension', {
          option: 'suspend',
          arguments: { userId: target.id },
        })
      ).isError,
    ).not.toBe(true)
    expect(
      (
        await invoke(admin, 'set_user_suspension', {
          option: 'unsuspend',
          arguments: { userId: target.id },
        })
      ).isError,
    ).not.toBe(true)
    expect((await getPrivateUserByAny(target.id))?.suspended_at).toBeNull()
    const history = await readStaffActionHistory(admin.id)
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action_type: 'unsuspend', target_user_id: target.id }),
      ]),
    )
    error(
      await invoke(admin, 'set_user_suspension', {
        option: 'unsuspend',
        arguments: { userId: target.id },
      }),
      409,
    )
    expect(await readStaffActionHistory(admin.id)).toEqual(history)
  })

  it('sets and clears an owned vote weight override with history', async () => {
    const admin = await createTestUser({ administrator: true })
    const target = await createTestUser()
    expect(
      (
        await invoke(admin, 'configure_user_vote_weight', {
          option: 'set',
          arguments: { userId: target.id, weight: 7 },
        })
      ).isError,
    ).not.toBe(true)
    expect(await readAdminWorkflowVoteWeight(target.id)).toMatchObject({
      vote_weight: 7,
      vote_weight_override: 7,
    })
    expect(
      (
        await invoke(admin, 'configure_user_vote_weight', {
          option: 'clear',
          arguments: { userId: target.id },
        })
      ).isError,
    ).not.toBe(true)
    expect(await readAdminWorkflowVoteWeight(target.id)).toMatchObject({
      vote_weight_override: null,
    })
    expect(await readStaffActionHistory(admin.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action_type: 'vote_weight_set', target_user_id: target.id }),
        expect.objectContaining({ action_type: 'vote_weight_reset', target_user_id: target.id }),
      ]),
    )
  })

  it('sets and clears external multipliers for several accounts', async () => {
    const admin = await createTestUser({ administrator: true })
    const [first, second] = await Promise.all([createTestUser(), createTestUser()])

    const set = await invoke(admin, 'configure_user_vote_weight', {
      option: 'external_multipliers',
      arguments: {
        multipliers: [
          { user_id: first.id, multiplier: 0.5 },
          { user_id: second.id, multiplier: 10 },
        ],
      },
    })
    expect(set.isError).not.toBe(true)
    expect(set.structuredContent).toEqual({ success: true })
    expect(await readTestUserVoteWeightColumns(first.id)).toMatchObject({
      vote_weight: 0.5,
      vote_weight_external_multiplier: 0.5,
    })
    expect(await readTestUserVoteWeightColumns(second.id)).toMatchObject({
      vote_weight: 10,
      vote_weight_external_multiplier: 10,
    })

    const cleared = await invoke(admin, 'configure_user_vote_weight', {
      option: 'external_multipliers',
      arguments: { multipliers: [{ user_id: first.id, multiplier: null }] },
    })
    expect(cleared.isError).not.toBe(true)
    expect(cleared.structuredContent).toEqual({ success: true })
    expect(await readTestUserVoteWeightColumns(first.id)).toMatchObject({
      vote_weight: 1,
      vote_weight_external_multiplier: null,
    })
  })

  it.each(['set', 'clear'] as const)(
    'configure_user_vote_weight %s rejects an unknown account without history',
    async option => {
      const admin = await createTestUser({ administrator: true })
      const userId = randomUUID()
      error(
        await invoke(admin, 'configure_user_vote_weight', {
          option,
          arguments: option === 'set' ? { userId, weight: 7 } : { userId },
        }),
        404,
      )
      expect(await readStaffActionHistory(admin.id)).toEqual([])
    },
  )
})
