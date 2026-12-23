import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestModerationReport,
  insertTestUserWarning,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import type { PrivateUser } from '@services/users/types'
import { callMcpTool } from './call-tool.mts'
import { ADMIN_MCP_SERVER_CONFIG } from './config.mts'

describe('registered read_moderation_appeal over a warning from a report', () => {
  it('names the appellant to an administrator and refuses a platform moderator', async () => {
    const [admin, moderator, reporter, appellant] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
      createTestUser(),
    ])
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'user',
      entityId: appellant.id,
    })
    const warning = await insertTestUserWarning({
      userId: appellant.id,
      issuedById: moderator.id,
      reason: 'Fixture warning',
      reportId,
    })
    const input = parseCreateModerationAppealInput({
      target_type: 'warning',
      target_id: warning.id,
      appeal_reason: 'Please review',
    })
    const { appeal } = await createModerationAppeal(appellant, WEB_PROVENANCE, input)
    const call = (user: PrivateUser, option: string, args: Record<string, unknown>) =>
      callMcpTool(
        'read_moderation_appeal',
        { option, arguments: args },
        { ...user, membership_plan: null },
        ['moderation:read'],
        ADMIN_MCP_SERVER_CONFIG,
      )

    await expect(call(moderator, 'get', { id: appeal.id })).rejects.toThrow('Tool not allowed')
    for (const [option, args] of [
      ['get', { id: appeal.id }],
      ['list', { limit: 100 }],
    ] as const) {
      const result = await call(admin, option, args)
      expect(result.isError).not.toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain(appellant.id)
    }
  })
})
