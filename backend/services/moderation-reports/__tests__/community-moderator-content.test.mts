import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
import { claimModerationQueueItem } from '../../moderation-claims/index.mts'
import { listCommunityPendingModerationReports } from '../../moderation-claims/community-pending-reports.mts'
import { listClusteredModerationReports } from '../clustered.mts'
import { resolveModerationReport } from '../resolve.mts'
import {
  deEscalateModerationQueueItem,
  escalateModerationQueueItem,
  openModInternalThread,
} from '../../moderation-threads/index.mts'

async function setup() {
  const [owner, moderator, member, reporter] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'moderator',
  })
  const post = async (authorId: string) =>
    insertTestPost({
      createdById: authorId,
      slug: `moderator-content-${crypto.randomUUID().slice(0, 8)}`,
      title: 'Owner content routing',
      markdown: 'Body',
      communityId: community.id,
    })
  const [ownerPostId, memberPostId, moderatorPostId] = await Promise.all([
    post(owner.id),
    post(member.id),
    post(moderator.id),
  ])
  const [ownerReportId, memberReportId, moderatorReportId] = await Promise.all([
    insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: ownerPostId,
    }),
    insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: memberPostId,
    }),
    insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: moderatorPostId,
    }),
  ])
  return {
    owner,
    moderator,
    community,
    ownerPostId,
    ownerReportId,
    memberPostId,
    memberReportId,
    moderatorPostId,
    moderatorReportId,
  }
}

describe('reports about a community moderator own content', () => {
  it('hides them from the author moderator queue and keeps them for other moderators', async () => {
    const { owner, moderator, community, ownerReportId, memberReportId, moderatorReportId } =
      await setup()

    const ownerView = await listCommunityPendingModerationReports({
      communityId: community.id,
      excludeAuthorUserId: owner.id,
    })
    const moderatorView = await listCommunityPendingModerationReports({
      communityId: community.id,
    })

    const moderatorAuthorView = await listCommunityPendingModerationReports({
      communityId: community.id,
      excludeAuthorUserId: moderator.id,
    })

    expect(ownerView.reports.map(report => report.id).toSorted()).toEqual(
      [memberReportId, moderatorReportId].toSorted(),
    )
    expect(moderatorAuthorView.reports.map(report => report.id).toSorted()).toEqual(
      [ownerReportId, memberReportId].toSorted(),
    )
    expect(moderatorView.reports.map(report => report.id).toSorted()).toEqual(
      [ownerReportId, memberReportId, moderatorReportId].toSorted(),
    )
  })

  it('rejects the author moderator resolving or claiming them but not another moderator', async () => {
    const { owner, moderator, community, ownerReportId, memberReportId, moderatorReportId } =
      await setup()

    await expect(
      resolveModerationReport(ownerReportId, {
        trainingEvidence: 'staff_or_user',
        communityId: community.id,
        restrictedActorId: owner.id,
        resolvedById: owner.id,
        status: 'dismissed',
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      claimModerationQueueItem(owner.id, {
        communityId: community.id,
        reportId: ownerReportId,
        restrictedActorId: owner.id,
      }),
    ).rejects.toMatchObject({ status: 403 })

    await expect(
      resolveModerationReport(moderatorReportId, {
        trainingEvidence: 'staff_or_user',
        communityId: community.id,
        restrictedActorId: moderator.id,
        resolvedById: moderator.id,
        status: 'dismissed',
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      resolveModerationReport(memberReportId, {
        trainingEvidence: 'staff_or_user',
        communityId: community.id,
        restrictedActorId: owner.id,
        resolvedById: owner.id,
        status: 'dismissed',
      }),
    ).resolves.toMatchObject({ id: memberReportId, status: 'dismissed' })
    await expect(
      resolveModerationReport(ownerReportId, {
        trainingEvidence: 'staff_or_user',
        communityId: community.id,
        restrictedActorId: null,
        resolvedById: moderator.id,
        status: 'dismissed',
      }),
    ).resolves.toMatchObject({ id: ownerReportId, status: 'dismissed' })
  })

  it('rejects the author moderator opening the thread, escalating or de-escalating them', async () => {
    const { owner, moderator, community, ownerReportId, memberReportId, moderatorReportId } =
      await setup()
    const forbidden = { status: 403 }

    for (const [actor, reportId] of [
      [owner, ownerReportId],
      [moderator, moderatorReportId],
    ] as const) {
      const options = { communityId: community.id, reportId, restrictedActorId: actor.id }
      await expect(openModInternalThread(actor.id, options)).rejects.toMatchObject(forbidden)
      await expect(
        openModInternalThread(actor.id, { ...options, reportScopeVerified: true }),
      ).rejects.toMatchObject(forbidden)
      await expect(escalateModerationQueueItem(actor.id, options)).rejects.toMatchObject(forbidden)
      await expect(deEscalateModerationQueueItem(actor.id, options)).rejects.toMatchObject(
        forbidden,
      )
    }

    await expect(
      openModInternalThread(owner.id, {
        communityId: community.id,
        reportId: memberReportId,
        restrictedActorId: owner.id,
      }),
    ).resolves.toMatchObject({ moderation_report_id: memberReportId })
    await expect(
      openModInternalThread(moderator.id, {
        communityId: community.id,
        reportId: ownerReportId,
        restrictedActorId: null,
      }),
    ).resolves.toMatchObject({ moderation_report_id: ownerReportId })
  })

  it('flags them in the staff queue and filters to them', async () => {
    const { ownerPostId, memberPostId, moderatorPostId } = await setup()
    const options = { limit: 100, cursorScope: 'test', sort: 'created_at_desc' as const }

    const flagged = await listClusteredModerationReports({
      ...options,
      aboutCommunityModerator: true,
    })

    expect(flagged.results.length).toBeGreaterThan(0)
    expect(flagged.results.every(row => row.about_community_moderator)).toBe(true)
    expect(
      flagged.results.find(row => row.entity_id === ownerPostId)?.about_community_moderator,
    ).toBe(true)
    expect(flagged.results.some(row => row.entity_id === moderatorPostId)).toBe(true)
    expect(flagged.results.some(row => row.entity_id === memberPostId)).toBe(false)
  })
})
