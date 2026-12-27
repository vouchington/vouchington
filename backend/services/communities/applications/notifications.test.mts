import { describe, expect, it } from 'vitest'
import { beginTransaction } from '@data-stores/psql'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import {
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
import { createApplication } from './create.mts'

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

  it('rolls back the notice with a caller-owned application', async () => {
    const owner = await createTestUserDirect()
    const community = await privateCommunity(owner.id)
    const applicant = await createTestUserDirect()
    {
      await using query = await beginTransaction()
      await createApplication(applicant.id, WEB_PROVENANCE, community.id, {}, undefined, { query })
    }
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
