import * as enqueues from '@queues/notifications/enqueues'
import { describe, expect, it, vi } from 'vitest'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import {
  beginTransaction,
  removeTestCommunityMember,
  suspendTestUser,
  softDeleteUser,
  createTestUserDirect,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityVacation,
  setTestCommunityDigestVacationSuppression,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { runDigestBatchForUser } from '@voucha/test-helpers/community-activity-digest-fixtures'
import { listNotifications } from '@services/notifications/list'
import { markNotificationRead, deleteNotification } from '@services/notifications/mutations'
import { createApplication, insertApplication } from './create.mts'

async function privateCommunity(ownerId: string) {
  const community = await insertTestCommunity({ createdById: ownerId, visibility: 'private' })
  await insertTestCommunityMember({ communityId: community.id, userId: ownerId, role: 'owner' })
  return community
}

async function apply(communityId: string) {
  const applicant = await createTestUserDirect()
  return runWithCapturedQueries(() =>
    createApplication(applicant.id, WEB_PROVENANCE, communityId, {}),
  )
}

async function notices(userId: string) {
  return Object.values((await listNotifications(userId)).notifications).filter(
    n => n.kind === 'community_application_received',
  )
}

describe('community application notices', () => {
  it('notifies only reviewers in one batch and groups unread applications per reviewer and community', async () => {
    const owner = await createTestUserDirect()
    const community = await privateCommunity(owner.id)
    const communityId = community.id
    const first = await apply(communityId)
    expect(await notices(first.result.user_id)).toHaveLength(0)
    const moderator = await createTestUserDirect()
    const member = await createTestUserDirect()
    await insertTestCommunityMember({ communityId, userId: moderator.id, role: 'moderator' })
    await insertTestCommunityMember({ communityId, userId: member.id, role: 'member' })
    const second = await apply(communityId)
    expect(second.queries.length).toBeGreaterThan(0)
    expect(second.queries).toHaveLength(first.queries.length)
    expect(await notices(member.id)).toHaveLength(0)
    const page = await listNotifications(owner.id)
    expect(page.communities[communityId]?.name).toBe(community.name)
    expect(Object.values(page.notifications)).toEqual([
      expect.objectContaining({
        kind: 'community_application_received',
        event_key: null,
        read_at: null,
        target_entity: { __entity_type: 'community', id: communityId },
      }),
    ])
    const modRows = await notices(moderator.id)
    expect(modRows).toHaveLength(1)
    await markNotificationRead(owner.id, page.results[0]!.id)
    await deleteNotification(moderator.id, modRows[0]!.id)
    await apply(communityId)
    expect(await notices(owner.id)).toHaveLength(2)
    expect((await notices(moderator.id))[0]?.id).toBeDefined()
    await apply((await privateCommunity(owner.id)).id)
    expect((await notices(owner.id)).filter(n => !n.read_at)).toHaveLength(2)
  })

  it.each(['removed', 'suspended', 'deleted'])('skips a %s moderator', async state => {
    const owner = await createTestUserDirect()
    const { id: communityId } = await privateCommunity(owner.id)
    const { id: userId } = await createTestUserDirect()
    await insertTestCommunityMember({ communityId, userId, role: 'moderator' })
    if (state === 'removed') await removeTestCommunityMember(communityId, userId)
    if (state === 'suspended') await suspendTestUser(userId)
    if (state === 'deleted') await softDeleteUser(userId)
    await apply(communityId)
    expect(await notices(owner.id)).toHaveLength(1)
    expect(await notices(userId)).toEqual([])
  })

  it('queues only newly committed notices and tolerates a queue failure', async () => {
    const owner = await createTestUserDirect()
    const community = await privateCommunity(owner.id)
    let visibleAtEnqueue: string | undefined
    using push = vi
      .spyOn(enqueues, 'enqueueBulkDeliverNotificationPushIntents')
      .mockImplementationOnce(async () => {
        visibleAtEnqueue = (await notices(owner.id))[0]?.id
        throw new Error('queue unavailable')
      })
    await apply(community.id)
    await apply(community.id)
    const [notice] = await notices(owner.id)
    expect(visibleAtEnqueue).toBe(notice!.id)
    expect(push).toHaveBeenCalledExactlyOnceWith([{ userId: owner.id, notificationId: notice!.id }])
  })

  it('rolls back the notice with a caller-owned application', async () => {
    const owner = await createTestUserDirect()
    const community = await privateCommunity(owner.id)
    const applicant = await createTestUserDirect()
    using push = vi.spyOn(enqueues, 'enqueueBulkDeliverNotificationPushIntents')
    {
      await using query = await beginTransaction()
      const result = await insertApplication(query, applicant.id, WEB_PROVENANCE, community.id, {})
      expect(result.notifications).toHaveLength(1)
    }
    expect(push).not.toHaveBeenCalled()
    expect(await notices(owner.id)).toHaveLength(0)
  })

  it.each([true, false])(
    'uses vacation suppression %s for both notices and application-only digests',
    async suppress => {
      const owner = await createTestUserDirect()
      const community = await privateCommunity(owner.id)
      const moderator = await createTestUserDirect()
      const communityId = community.id
      await insertTestCommunityMember({ communityId, userId: moderator.id, role: 'moderator' })
      await setTestCommunityDigestVacationSuppression(communityId, moderator.id, suppress)
      const now = new Date()
      await insertTestCommunityVacation({
        communityId,
        userId: moderator.id,
        startsAt: new Date(now.getTime() - 10000).toISOString(),
        endsAt: null,
      })
      await apply(communityId)
      expect(await notices(moderator.id)).toHaveLength(suppress ? 0 : 1)
      await runDigestBatchForUser(
        moderator.id,
        {
          windowStart: new Date(now.getTime() + 60000),
          windowEnd: new Date(now.getTime() + 120000),
        },
        now,
      )
      const digests = Object.values((await listNotifications(moderator.id)).notifications).filter(
        n => n.kind === 'community_activity_digest',
      )
      const workload = { joins: 0, community_count: 1, moderation_workload: 1 }
      expect(digests.map(n => n.params)).toMatchObject(suppress ? [] : [workload])
    },
  )
})
