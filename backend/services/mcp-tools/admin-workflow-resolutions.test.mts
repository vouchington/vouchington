import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import {
  createStaffResolutionFixture,
  readStaffResolutionState,
} from '@voucha/test-helpers/staff-resolution-history'
import {
  readAdminWorkflowTraining,
  readAdminWorkflowLifecycle,
} from '@voucha/test-helpers/admin-workflow-fixtures'
import { readStaffActionHistory } from '@voucha/test-helpers/staff-action-history'
import { callMcpTool } from './call-tool.mts'
import { ADMIN_MCP_SERVER_CONFIG } from './config.mts'
import type { PrivateUser } from '@services/users/types'

const invoke = (user: PrivateUser, name: string, args: unknown) =>
  callMcpTool(
    name,
    args,
    { ...user, membership_plan: null },
    ['moderation:read', 'moderation:write', 'moderation:approve', 'moderation:ai-rerun'],
    ADMIN_MCP_SERVER_CONFIG,
  )
async function success(user: PrivateUser, name: string, args: unknown) {
  const result = await invoke(user, name, args)
  expect(result).not.toMatchObject({ isError: true })
  return result
}
function error(result: Awaited<ReturnType<typeof invoke>>, status: number) {
  expect(result.isError).toBe(true)
  const block = result.content[0]!
  if (block.type !== 'text') throw new Error('Expected typed error')
  expect(JSON.parse(block.text)).toMatchObject({ error: { status, retryable: false } })
}

describe.each(['appeal', 'dispute'] as const)('registered %s workflows', kind => {
  const action = kind === 'appeal' ? 'deny' : 'dismiss'
  const call = (args: Record<string, unknown>) => ({ option: kind, arguments: args })
  const approval = (id: string) =>
    call(kind === 'appeal' ? { id, public_response: 'Reviewed response' } : { id })

  it('drafts, approves, delivers and resolves with attributed history and no agent training', async () => {
    const admin = await createTestUser({ administrator: true })
    const { id } = await createStaffResolutionFixture(kind, false)
    await success(
      admin,
      'draft_review_response',
      call({
        id,
        public_response: 'Reviewed response',
        internal_notes: 'Private review',
      }),
    )
    await success(admin, 'approve_review_response', approval(id))
    await success(admin, 'deliver_review_response', call({ id }))
    const lifecycle = await readAdminWorkflowLifecycle(kind, id)
    for (const change of ['edit', 'approve', 'send']) {
      expect(lifecycle).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ change_type: change, changed_by_id: admin.id }),
        ]),
      )
    }
    await success(admin, 'resolve_review_case', call({ id, action }))
    expect((await readStaffResolutionState(kind, id)).resolved_at).not.toBeNull()
    expect(await readStaffActionHistory(admin.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining(
          kind === 'appeal'
            ? { action_type: 'dismiss_appeal', moderation_appeal_id: id }
            : { action_type: 'dismiss_report', review_dispute_id: id },
        ),
      ]),
    )
    expect(await readAdminWorkflowTraining(admin.id)).toEqual([])
  })

  it('rejects approval without a draft, delivery without approval and resolution without delivery with no effects', async () => {
    const admin = await createTestUser({ administrator: true })
    const { id } = await createStaffResolutionFixture(kind, false)
    const state = await readStaffResolutionState(kind, id)
    const lifecycle = await readAdminWorkflowLifecycle(kind, id)
    error(await invoke(admin, 'approve_review_response', approval(id)), 404)
    error(await invoke(admin, 'deliver_review_response', call({ id })), 422)
    error(await invoke(admin, 'resolve_review_case', call({ id, action })), 422)
    expect(await readStaffResolutionState(kind, id)).toEqual(state)
    expect(await readAdminWorkflowLifecycle(kind, id)).toEqual(lifecycle)
    expect(await readStaffActionHistory(admin.id)).toEqual([])
    expect(await readAdminWorkflowTraining(admin.id)).toEqual([])
  })

  it('refuses draft edits, approval, repeated delivery and AI reruns after delivery without effects', async () => {
    const admin = await createTestUser({ administrator: true })
    const { id } = await createStaffResolutionFixture(kind)
    const state = await readStaffResolutionState(kind, id)
    const lifecycle = await readAdminWorkflowLifecycle(kind, id)
    error(
      await invoke(admin, 'draft_review_response', call({ id, public_response: 'Replacement' })),
      404,
    )
    error(await invoke(admin, 'approve_review_response', approval(id)), 404)
    error(await invoke(admin, 'deliver_review_response', call({ id })), 422)
    error(await invoke(admin, 'rerun_review_resolution_draft', call({ id })), 422)
    expect(await readStaffResolutionState(kind, id)).toEqual(state)
    expect(await readAdminWorkflowLifecycle(kind, id)).toEqual(lifecycle)
    expect(await readStaffActionHistory(admin.id)).toEqual([])
  })

  it('rejects repeated resolution without adding history or training', async () => {
    const admin = await createTestUser({ administrator: true })
    const { id } = await createStaffResolutionFixture(kind)
    await success(admin, 'resolve_review_case', call({ id, action }))
    const state = await readStaffResolutionState(kind, id)
    const history = await readStaffActionHistory(admin.id)
    error(await invoke(admin, 'resolve_review_case', call({ id, action })), 404)
    expect(await readStaffResolutionState(kind, id)).toEqual(state)
    expect(await readStaffActionHistory(admin.id)).toEqual(history)
    expect(await readAdminWorkflowTraining(admin.id)).toEqual([])
  })
})
