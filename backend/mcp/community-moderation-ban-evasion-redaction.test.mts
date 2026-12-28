import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestSystemModerationReport,
  setTestBanEvasionFlag,
  softDeleteUser,
} from '@voucha/test-helpers'
import { createTestPlusMcpCaller } from '@voucha/test-helpers/mcp-plus-caller'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

const scopes = ['community-moderation:read'] as const

describe('community moderation MCP ban-evasion source redaction', () => {
  it('omits source_is_deleted for community moderators and keeps it for site staff', async () => {
    const communityMod = await createTestPlusMcpCaller({ administrator: false })
    const siteStaff = await createTestPlusMcpCaller({ administrator: true })
    const community = await insertTestCommunity({ createdById: communityMod.id })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: communityMod.id,
      role: 'owner',
    })
    const activeSource = await createTestUser()
    const deletedSource = await createTestUser()
    const suspectA = await createTestUser()
    const suspectB = await createTestUser()
    await insertTestCommunityMember({ communityId: community.id, userId: suspectA.id })
    await insertTestCommunityMember({ communityId: community.id, userId: suspectB.id })
    await setTestBanEvasionFlag({
      communityId: community.id,
      userId: suspectA.id,
      sourceUserId: activeSource.id,
      score: 0.9,
    })
    await setTestBanEvasionFlag({
      communityId: community.id,
      userId: suspectB.id,
      sourceUserId: deletedSource.id,
      score: 0.85,
    })
    const reportA = await insertTestSystemModerationReport(
      'user',
      suspectA.id,
      'Suspected ban evasion',
      undefined,
      community.id,
    )
    const reportB = await insertTestSystemModerationReport(
      'user',
      suspectB.id,
      'Suspected ban evasion',
      undefined,
      community.id,
    )
    await softDeleteUser(deletedSource.id)

    const args = optionArgs('list_pending_reports', { community: community.id })
    const modPage = await callStructuredMcpTool(
      communityMod,
      'read_community_moderation',
      args,
      scopes,
    )
    const modReports = modPage.reports as Array<Record<string, unknown>>
    for (const id of [reportA, reportB]) {
      const row = modReports.find(entry => entry.id === id)
      expect(row?.community_ban_evasion).toEqual({
        community_id: community.id,
        community_slug: community.slug,
      })
      expect(row?.community_ban_evasion).not.toHaveProperty('source_is_deleted')
    }

    const staffPage = await callStructuredMcpTool(
      siteStaff,
      'read_community_moderation',
      args,
      scopes,
    )
    const staffReports = staffPage.reports as Array<Record<string, unknown>>
    expect(staffReports.find(entry => entry.id === reportA)?.community_ban_evasion).toMatchObject({
      source_is_deleted: false,
    })
    expect(staffReports.find(entry => entry.id === reportB)?.community_ban_evasion).toMatchObject({
      source_is_deleted: true,
    })
  })
})
