import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  createTestMembership,
  getTestPrivateUserById,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import {
  expireTestCommunityRestrictionWhileFenceHeld,
  withHeldCommunityUpdateForTest,
  withCommunityRestrictionApplicationClockForTest,
} from '@voucha/test-helpers/community-restriction-writer-race'
import { callRejectedMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import { countTestPostsCreatedBy } from '@voucha/test-helpers/entities/posts-deletion'
import {
  countTestCommunityRestrictions,
  getTestCommunityRestriction,
} from '@voucha/test-helpers/entities/community-restrictions'
import {
  withConcurrentActorDeletionForTest,
  withConcurrentCommunityArchiveForTest,
  withConcurrentCommunityMembershipRemovalForTest,
} from '@voucha/test-helpers/post-delegated-write-race'
import { softDeleteUser } from '@voucha/test-helpers/entities/users-lifecycle'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { readStaffActionHistory } from '@voucha/test-helpers/staff-action-history'
import { withAbortedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-aborted-transaction'
import { lockCommunityRestrictionWrites } from './lock.mts'
import { activateCommunityRestrictions } from './activate.mts'
import { liftCommunityRestriction } from './lift.mts'
import { getActiveCommunityRestrictions } from './get.mts'
import { loadCommunityWithViewer } from '../load-with-viewer.mts'

async function fixture() {
  const user = await createTestUser()
  const community = await insertTestCommunity({ createdById: user.id })
  await insertTestCommunityMember({ communityId: community.id, userId: user.id, role: 'owner' })
  return {
    currentUser: (await getTestPrivateUserById(user.id))!,
    community,
    loaded: await loadCommunityWithViewer(community.id, user.id),
  }
}

describe('community restriction writers after committed settings writes', () => {
  it('uses database expiry time when the application clock trails PostgreSQL', async () => {
    const { currentUser, loaded, community } = await fixture()
    const expiresAt = new Date(Date.now() - 1000)
    await withCommunityRestrictionApplicationClockForTest(
      new Date(expiresAt.getTime() - 1000),
      async () => {
        await expect(
          withHeldCommunityUpdateForTest(community.id, () =>
            activateCommunityRestrictions(currentUser, loaded, {
              restrictionTypes: ['no_links'],
              expiresAt,
            }),
          ),
        ).rejects.toMatchObject({ status: 422, message: 'expires_at must be in the future' })
        expect(await countTestCommunityRestrictions(community.id)).toBe(0)
        expect(await readStaffActionHistory(currentUser.id)).toEqual([])
      },
    )
  })
  it('refuses a stored administrator whose session does not carry the role', async () => {
    const [{ community }, admin] = await Promise.all([
      fixture(),
      createTestUser({ administrator: true }),
    ])
    await using query = await beginTransaction()
    await expect(
      lockCommunityRestrictionWrites(query, community.id, { ...admin, roles: [] }),
    ).rejects.toMatchObject({ status: 403 })
  })
  it('propagates actual transaction faults without misclassifying the moderator', async () => {
    const { currentUser, community } = await fixture()
    await expect(
      withAbortedPostgresTransactionForTest(({ query }) =>
        lockCommunityRestrictionWrites(query, community.id, currentUser),
      ),
    ).rejects.toMatchObject({ code: '25P02' })
  })
  it('does not manually lift a restriction after its expiry commits', async () => {
    const { currentUser, loaded, community } = await fixture()
    const [restriction] = await activateCommunityRestrictions(currentUser, loaded, {
      restrictionTypes: ['no_links'],
      expiresAt: null,
    })
    const history = await readStaffActionHistory(currentUser.id)
    await expect(
      withHeldCommunityUpdateForTest(
        community.id,
        () => liftCommunityRestriction(currentUser, loaded, restriction!.id),
        {
          beforeRelease: query =>
            expireTestCommunityRestrictionWhileFenceHeld(query, community.id, restriction!.id),
        },
      ),
    ).rejects.toMatchObject({ status: 404, message: 'No active restriction found' })
    expect((await getTestCommunityRestriction(restriction!.id)).lifted_at).toBeNull()
    expect(await readStaffActionHistory(currentUser.id)).toEqual(history)
  })
  it('refuses activation after community archiving commits', async () => {
    const { currentUser, loaded, community } = await fixture()
    await expect(
      withConcurrentCommunityArchiveForTest(
        community.id,
        () =>
          activateCommunityRestrictions(currentUser, loaded, {
            restrictionTypes: ['no_links'],
            expiresAt: null,
          }),
        'lockCommunityRestrictionWrites',
      ),
    ).rejects.toMatchObject({ status: 403, message: 'Community is archived' })
    expect(await countTestCommunityRestrictions(community.id)).toBe(0)
    expect(await readStaffActionHistory(currentUser.id)).toEqual([])
  })
  it('refuses activation after moderator deletion commits', async () => {
    const { currentUser, loaded, community } = await fixture()
    await expect(
      withConcurrentActorDeletionForTest(currentUser.id, () =>
        activateCommunityRestrictions(currentUser, loaded, {
          restrictionTypes: ['no_links'],
          expiresAt: null,
        }),
      ),
    ).rejects.toMatchObject({ status: 401, message: 'User not found' })
    expect(await countTestCommunityRestrictions(community.id)).toBe(0)
    expect(await readStaffActionHistory(currentUser.id)).toEqual([])
  })
  it('refuses activation when the moderator is deleted after authorization', async () => {
    const { currentUser, loaded, community } = await fixture()
    const restore = runBeforePostgresStatementForTest('activateCommunityRestrictions:insert', () =>
      softDeleteUser(currentUser.id),
    )
    try {
      await expect(
        activateCommunityRestrictions(currentUser, loaded, {
          restrictionTypes: ['no_links'],
          expiresAt: null,
        }),
      ).rejects.toMatchObject({ status: 401 })
      expect(await countTestCommunityRestrictions(community.id)).toBe(0)
      expect(await readStaffActionHistory(currentUser.id)).toEqual([])
    } finally {
      restore()
    }
  })
  it('activates restrictions after a community settings write commits', async () => {
    const { currentUser, loaded, community } = await fixture()
    const restrictions = await withHeldCommunityUpdateForTest(community.id, () =>
      activateCommunityRestrictions(currentUser, loaded, {
        restrictionTypes: ['require_post_approval'],
        expiresAt: null,
      }),
    )
    expect(restrictions).toHaveLength(1)
    expect(await getActiveCommunityRestrictions(community.id, { readOnly: false })).toMatchObject([
      { id: restrictions[0]!.id, restriction_type: 'require_post_approval' },
    ])
  })
  it('refuses activation after moderator membership removal commits', async () => {
    const { currentUser, loaded, community } = await fixture()
    await expect(
      withConcurrentCommunityMembershipRemovalForTest(
        community.id,
        currentUser.id,
        () =>
          activateCommunityRestrictions(currentUser, loaded, {
            restrictionTypes: ['no_links'],
            expiresAt: null,
          }),
        'lockCommunityRestrictionWrites.membership',
      ),
    ).rejects.toMatchObject({ status: 403, message: 'Forbidden' })
    expect(await countTestCommunityRestrictions(community.id)).toBe(0)
    expect(await readStaffActionHistory(currentUser.id)).toEqual([])
  })
  it('lifts restrictions after a community settings write commits', async () => {
    const { currentUser, loaded, community } = await fixture()
    const [restriction] = await activateCommunityRestrictions(currentUser, loaded, {
      restrictionTypes: ['no_links'],
      expiresAt: null,
    })
    await withHeldCommunityUpdateForTest(community.id, () =>
      liftCommunityRestriction(currentUser, loaded, restriction!.id),
    )
    expect(await getActiveCommunityRestrictions(community.id, { readOnly: false })).toEqual([])
  })
  it('a committed no-links activation governs the next delegated contribution', async () => {
    const { currentUser, loaded, community } = await fixture()
    const member = await createTestUser()
    await createTestMembership({ user_id: member.id, plan: 'plus' })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: member.id,
      role: 'member',
    })
    await activateCommunityRestrictions(currentUser, loaded, {
      restrictionTypes: ['no_links'],
      expiresAt: null,
    })
    const result = await callRejectedMcpTool(
      { ...member, membership_plan: 'plus' },
      'create_post',
      {
        idempotency_key: crypto.randomUUID(),
        community_id: community.id,
        title: 'Linked discussion',
        markdown: '[Source](https://example.test/source)',
      },
      ['posts:read', 'posts:write'],
    )
    expect(result).toContain('Links are temporarily blocked')
    expect(await countTestPostsCreatedBy(member.id)).toBe(0)
  })
})
