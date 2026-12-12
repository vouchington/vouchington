import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestReportIntegrityFlag,
  insertTestReportAbusePenalty,
  getTestReportAbusePenaltiesByUserId,
} from '@voucha/test-helpers'
import {
  readStaffActionHistory,
  readStaffActionTarget,
} from '@voucha/test-helpers/staff-action-history'
import type { PrivateUser } from '@services/users/types'
import { SCOPE_DEFINITIONS, type ApiScope } from '@modules/scopes'
import { callMcpTool } from './call-tool.mts'
import { ADMIN_MCP_SERVER_CONFIG } from './config.mts'

const scopes = Object.keys(SCOPE_DEFINITIONS).filter(
  scope => SCOPE_DEFINITIONS[scope as ApiScope].audience === 'admin',
) as ApiScope[]
const invoke = (admin: PrivateUser, name: string, args: unknown) =>
  callMcpTool(name, args, { ...admin, membership_plan: null }, scopes, ADMIN_MCP_SERVER_CONFIG)

function expectError(result: Awaited<ReturnType<typeof invoke>>, status: number): void {
  expect(result.isError).toBe(true)
  const block = result.content[0]!
  expect(block.type).toBe('text')
  if (block.type !== 'text') throw new Error('Expected typed domain error')
  expect(JSON.parse(block.text)).toMatchObject({ error: { status, retryable: false } })
}

describe('registered account and integrity writes', () => {
  it('applies a report penalty to captured reporters and rejects repeated application', async () => {
    const admin = await createTestUser({ administrator: true })
    const author = await createTestUser()
    const reporter = await createTestUser()
    const id = await insertTestReportIntegrityFlag({
      reportedUserId: author.id,
      reporterUserIds: [reporter.id],
    })
    expect(
      (
        await invoke(admin, 'apply_integrity_penalty', {
          option: 'report_abuse',
          arguments: { id },
        })
      ).isError,
    ).not.toBe(true)
    expect(await readStaffActionTarget('report_flag', id)).toMatchObject({
      resolution: 'penalized',
      resolved_by_id: admin.id,
    })
    const penalties = await getTestReportAbusePenaltiesByUserId(reporter.id)
    expect(penalties).toEqual([
      expect.objectContaining({ source_flag_id: id, user_id: reporter.id, revoked_at: null }),
    ])
    expect(await readStaffActionTarget('report_penalty', penalties[0]!.id)).toMatchObject({
      created_by_id: admin.id,
    })
    const history = await readStaffActionHistory(admin.id)
    expect(history).toEqual([
      expect.objectContaining({ action_type: 'report_integrity_penalty_apply' }),
    ])
    expectError(
      await invoke(admin, 'apply_integrity_penalty', { option: 'report_abuse', arguments: { id } }),
      409,
    )
    expect(await getTestReportAbusePenaltiesByUserId(reporter.id)).toEqual(penalties)
    expect(await readStaffActionHistory(admin.id)).toEqual(history)
  })

  it('lifts a report penalty with history and rejects repeated lifts', async () => {
    const admin = await createTestUser({ administrator: true })
    const target = await createTestUser()
    const id = await insertTestReportAbusePenalty({ userId: target.id, createdById: admin.id })
    const option = 'report_abuse'
    expect(
      (await invoke(admin, 'lift_integrity_penalty', { option, arguments: { id } })).isError,
    ).not.toBe(true)
    const state = await readStaffActionTarget('report_penalty', id)
    expect(state).toMatchObject({ revoked_by_id: admin.id, revoked_at: expect.any(String) })
    const history = await readStaffActionHistory(admin.id)
    expect(history).toEqual([
      expect.objectContaining({ action_type: 'report_integrity_penalty_revoke' }),
    ])
    expectError(await invoke(admin, 'lift_integrity_penalty', { option, arguments: { id } }), 404)
    expect(await readStaffActionHistory(admin.id)).toEqual(history)
  })
})
