import { ErrorCode } from '@modelcontextprotocol/sdk/types.js'
import { updateModerationAppealDraft } from '@services/moderation-appeals'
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
  const approval = (id: string, revision = id) => call({ id, latest_lifecycle_change_id: revision })

  it('drafts, approves, delivers and resolves with attributed history and no agent training', async () => {
    const admin = await createTestUser({ administrator: true })
    const { id } = await createStaffResolutionFixture(kind, false)
    const draft = await success(
      admin,
      'draft_review_response',
      call({
        id,
        public_response: 'Reviewed response',
        internal_notes: 'Private review',
      }),
    )
    const reviewed = draft.structuredContent?.[kind] as { latest_lifecycle_change_id: string }
    await success(
      admin,
      'approve_review_response',
      approval(id, reviewed.latest_lifecycle_change_id),
    )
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

describe('appeal approval by revision', () => {
  it('refuses a current revision containing only Unicode whitespace', async () => {
    const admin = await createTestUser({ administrator: true })
    const { id } = await createStaffResolutionFixture('appeal', false)
    const draft = await updateModerationAppealDraft(admin.id, id, {
      publicResponse: '\u00a0\ufeff\u202f',
    })
    const lifecycle = await readAdminWorkflowLifecycle('appeal', id)
    error(
      await invoke(admin, 'approve_review_response', {
        option: 'appeal',
        arguments: { id, latest_lifecycle_change_id: draft.latest_lifecycle_change_id },
      }),
      422,
    )
    expect(await readStaffResolutionState('appeal', id)).toMatchObject({
      approved_at: null,
      approved_by_id: null,
    })
    expect(await readAdminWorkflowLifecycle('appeal', id)).toEqual(lifecycle)
  })

  it('approves a long fenced response by its reviewed revision and rejects a stale one', async () => {
    const admin = await createTestUser({ administrator: true })
    const { id } = await createStaffResolutionFixture('appeal', false)
    const text = 'The original decision was reviewed. '.repeat(70)
    const earlier = await updateModerationAppealDraft(admin.id, id, { publicResponse: 'Original' })
    await updateModerationAppealDraft(admin.id, id, { publicResponse: text })
    const read = await success(admin, 'read_moderation_appeal', {
      option: 'get',
      arguments: { id },
    })
    const appeal = read.structuredContent?.['appeal'] as {
      public_response: string
      latest_lifecycle_change_id: string
    }
    expect(appeal.public_response).toContain('<external-content')
    expect(appeal.public_response).toContain(text.trim())
    const approve = (revision: string | null) =>
      invoke(admin, 'approve_review_response', {
        option: 'appeal',
        arguments: { id, latest_lifecycle_change_id: revision },
      })
    error(await approve(earlier.latest_lifecycle_change_id), 409)
    const result = await approve(appeal.latest_lifecycle_change_id)
    expect(result.isError).not.toBe(true)
    expect(result.structuredContent).toMatchObject({ appeal: { approved_by_id: admin.id } })
  })
})

describe('dispute approval', () => {
  it('requires the dispute revision from the reviewed detail and rejects a superseded draft', async () => {
    const [admin, second, { id }] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: true }),
      createStaffResolutionFixture('dispute', false),
    ])
    const draft = (public_response: string) =>
      success(second, 'draft_review_response', {
        option: 'dispute',
        arguments: { id, public_response },
      })
    await draft('The original decision.')
    const detail = await success(admin, 'read_review_dispute', { option: 'get', arguments: { id } })
    const reviewed = detail.structuredContent?.['dispute'] as {
      latest_lifecycle_change_id: string
      public_response: string
    }
    expect(reviewed.public_response).toContain('<external-content')
    expect(reviewed.public_response).toContain('The original decision.')
    await draft('The revised decision.')
    const before = await readAdminWorkflowLifecycle('dispute', id)
    await expect(
      invoke(admin, 'approve_review_response', { option: 'dispute', arguments: { id } }),
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams })
    error(
      await invoke(admin, 'approve_review_response', {
        option: 'dispute',
        arguments: { id, latest_lifecycle_change_id: reviewed.latest_lifecycle_change_id },
      }),
      409,
    )
    expect(await readAdminWorkflowLifecycle('dispute', id)).toEqual(before)
    expect(await readStaffResolutionState('dispute', id)).toMatchObject({
      approved_at: null,
      public_response: 'The revised decision.',
    })
  })
})
