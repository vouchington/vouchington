import crypto from 'node:crypto'
import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPost,
  insertTestSystemModerationReport,
  setTestBanEvasionFlag,
  softDeleteUser,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { listModerationReports } from '../get.mts'
import { listClusteredModerationReports } from '../clustered.mts'
import { resolveModerationReport } from '../resolve.mts'

describe('moderation report actor deletion status', () => {
  let author: PrivateUser
  let moderator: PrivateUser

  beforeAll(async () => {
    author = await createTestUser()
    moderator = await createTestUser({ extraRoles: ['moderator'] })
  })

  async function createPostWithReport(reporterId: string) {
    const postId = await insertTestPost({
      createdById: author.id,
      slug: `actor-status-${crypto.randomUUID().slice(0, 8)}`,
      title: `Actor Status ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'Body',
    })
    const reportId = await insertTestModerationReport({
      reporterUserId: reporterId,
      entityType: 'post',
      entityId: postId,
      reason: 'spam',
    })
    return { postId, reportId }
  }

  it('reports false for named active reporter and null for unresolved resolver', async () => {
    const reporter = await createTestUser()
    const { reportId } = await createPostWithReport(reporter.id)

    const flat = await listModerationReports({ limit: 50, reporterUserId: reporter.id })
    const row = flat.reports.find(r => r.id === reportId)
    expect(row).toMatchObject({
      reporter_user_id: reporter.id,
      reporter_username: reporter.username,
      reporter_is_deleted: false,
      resolved_by_id: null,
      resolver_is_deleted: null,
    })

    const clustered = await listClusteredModerationReports({
      limit: 50,
      status: 'pending',
      sort: 'created_at_desc',
      cursorScope: 'test:actor-status:pending',
    })
    const clusterRow = clustered.results
      .flatMap(cluster => cluster.reports)
      .find(r => r.id === reportId)
    expect(clusterRow).toMatchObject({
      reporter_user_id: reporter.id,
      reporter_is_deleted: false,
      resolved_by_id: null,
      resolver_is_deleted: null,
    })
  })

  it('reports false for unnamed active reporter and resolver', async () => {
    const reporter = await createTestUser({ noUsername: true })
    const resolver = await createTestUser({ noUsername: true, extraRoles: ['moderator'] })
    const { reportId } = await createPostWithReport(reporter.id)

    const resolved = await resolveModerationReport(reportId, {
      status: 'reviewed',
      resolvedById: resolver.id,
      trainingEvidence: 'staff_or_user',
    })
    expect(resolved).toMatchObject({
      reporter_user_id: reporter.id,
      reporter_username: null,
      reporter_is_deleted: false,
      resolved_by_id: resolver.id,
      resolver_username: null,
      resolver_is_deleted: false,
    })

    const flat = await listModerationReports({
      limit: 50,
      status: 'reviewed',
      reporterUserId: reporter.id,
    })
    expect(flat.reports.find(r => r.id === reportId)).toMatchObject({
      reporter_username: null,
      reporter_is_deleted: false,
      resolver_username: null,
      resolver_is_deleted: false,
    })
  })

  it('reports true for soft-deleted reporter and resolver', async () => {
    const reporter = await createTestUser()
    const resolver = await createTestUser({ extraRoles: ['moderator'] })
    const { reportId } = await createPostWithReport(reporter.id)

    await resolveModerationReport(reportId, {
      status: 'dismissed',
      resolvedById: resolver.id,
      trainingEvidence: 'staff_or_user',
    })
    await softDeleteUser(reporter.id)
    await softDeleteUser(resolver.id)

    const flat = await listModerationReports({
      limit: 50,
      status: 'dismissed',
      reporterUserId: reporter.id,
    })
    expect(flat.reports.find(r => r.id === reportId)).toMatchObject({
      reporter_user_id: reporter.id,
      reporter_username: null,
      reporter_is_deleted: true,
      resolved_by_id: resolver.id,
      resolver_username: null,
      resolver_is_deleted: true,
    })

    const clustered = await listClusteredModerationReports({
      limit: 50,
      status: 'dismissed',
      sort: 'created_at_desc',
      cursorScope: 'test:actor-status:dismissed',
    })
    expect(
      clustered.results.flatMap(cluster => cluster.reports).find(r => r.id === reportId),
    ).toMatchObject({
      reporter_is_deleted: true,
      resolver_is_deleted: true,
    })
  })

  it('sets source_is_deleted for named, unnamed active, and soft-deleted ban-evasion sources', async () => {
    const community = await insertTestCommunity({ createdById: moderator.id })
    const namedSource = await createTestUser()
    const unnamedSource = await createTestUser({ noUsername: true })
    const deletedSource = await createTestUser()

    const cases = [
      { source: namedSource, expected: false, username: namedSource.username },
      { source: unnamedSource, expected: false, username: null },
      { source: deletedSource, expected: true, username: null },
    ]
    const reportBySource = new Map<string, string>()
    for (const item of cases) {
      const suspect = await createTestUser()
      await insertTestCommunityMember({ communityId: community.id, userId: suspect.id })
      await setTestBanEvasionFlag({
        communityId: community.id,
        userId: suspect.id,
        sourceUserId: item.source.id,
        score: 0.9,
      })
      const reportId = await insertTestSystemModerationReport(
        'user',
        suspect.id,
        'Suspected ban evasion',
        undefined,
        community.id,
      )
      reportBySource.set(item.source.id, reportId)
    }
    await softDeleteUser(deletedSource.id)

    const { reports } = await listModerationReports({
      limit: 50,
      status: 'pending',
      sort: 'created_at_desc',
    })
    for (const item of cases) {
      const report = reports.find(r => r.id === reportBySource.get(item.source.id))
      expect(report?.community_ban_evasion).toMatchObject({
        source_user_id: item.source.id,
        source_username: item.username,
        source_is_deleted: item.expected,
      })
    }
  })
})
