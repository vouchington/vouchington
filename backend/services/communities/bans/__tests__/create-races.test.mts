import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  getModeratorActionRowsForTest,
  insertTestCommunity,
  insertTestCommunityMember,
  listTestCommunityBanReconciliationIds,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { isSerializationFailure } from '@modules/utils/serialization-conflict'
import {
  findMostRecentCaseForEntity,
  findOpenCaseForEntity,
  maybeResolveCase,
  openOrGetOpenCase,
} from '@services/moderation-cases'
import { createModerationReport } from '@services/moderation-reports/create'
import { loadCommunityWithViewer } from '../../load-with-viewer.mts'
import { getCommunityMember } from '../../members/get.mts'
import { joinCommunity } from '../../members/join.mts'
import { leaveCommunity } from '../../members/leave.mts'
import { removeMember } from '../../members/remove.mts'
import { updateMemberRole } from '../../members/update-role.mts'
import { initiateOwnershipTransfer } from '../../ownership-transfer.mts'
import { banUserFromCommunity } from '../create.mts'
import { getActiveCommunityBan } from '../get.mts'
import { processCommunityBanReconciliation } from '../reconcile-membership.mts'
import { searchCommunityBans } from '../search.mts'

// The target starts with no membership; cases that need one add it.
async function banFixture() {
  const [owner, target] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  return { owner, target, community }
}

const BAN_STATEMENTS = {
  insert: '/* banUserFromCommunity:insert */',
  kick: '/* banUserFromCommunity:kick */',
  moderatorAction: '/* recordModeratorAction',
}

/** Runs `change` once, on another connection, just before the ban sends the named statement. */
function beforeBanStatement(
  statement: keyof typeof BAN_STATEMENTS,
  change: () => Promise<unknown>,
  onTestFinished: (restore: () => void) => void,
) {
  const restore = runBeforePostgresStatementForTest(BAN_STATEMENTS[statement], async () => {
    restore()
    await change()
  })
  onTestFinished(restore)
}

describe('banUserFromCommunity races', () => {
  it('leaves the case open for a report filed while the ban is in progress', async ({
    onTestFinished,
  }) => {
    const [{ owner, target, community }, reporter] = await Promise.all([
      banFixture(),
      createTestUser(),
    ])
    const entity = { entityType: 'user', entityId: target.id } as const
    const caseId = await openOrGetOpenCase(entity)
    let reportCaseId: string | undefined
    beforeBanStatement(
      'insert',
      async () => {
        const { report } = await createModerationReport(reporter, WEB_PROVENANCE, {
          ...entity,
          reason: 'spam',
          note: null,
        })
        reportCaseId = report.case_id
      },
      onTestFinished,
    )

    const ban = await banUserFromCommunity(owner, community.id, target.id)

    expect(reportCaseId).toBe(caseId)
    expect(ban.case_id).toBe(caseId)
    expect(await findOpenCaseForEntity(entity)).toMatchObject({ id: caseId })
  })

  it('joins a case that someone else resolves during the ban', async ({ onTestFinished }) => {
    const [{ owner, target, community }, resolver] = await Promise.all([
      banFixture(),
      createTestUser(),
    ])
    const entity = { entityType: 'user', entityId: target.id } as const
    const caseId = await openOrGetOpenCase(entity)
    beforeBanStatement('insert', () => maybeResolveCase(caseId, resolver.id), onTestFinished)

    const ban = await banUserFromCommunity(owner, community.id, target.id)

    expect(ban.case_id).toBe(caseId)
    expect(await findMostRecentCaseForEntity(entity)).toMatchObject({
      id: caseId,
      resolved_by_id: resolver.id,
    })
  })

  it.for([
    {
      change: 'promotion',
      actor: 'moderator',
      targetRole: 'member',
      roleAfter: 'moderator',
      message: 'Moderators can only ban regular members',
    },
    {
      change: 'ownership transfer',
      actor: 'owner',
      targetRole: 'moderator',
      roleAfter: 'owner',
      message: 'Community owners cannot be banned',
    },
  ] as const)(
    'commits nothing when a $change lands between the insert and the kick',
    async ({ change, actor, targetRole, roleAfter, message }, { onTestFinished }) => {
      const [{ owner, target, community }, moderator] = await Promise.all([
        banFixture(),
        createTestUser(),
      ])
      await Promise.all([
        insertTestCommunityMember({
          communityId: community.id,
          userId: moderator.id,
          role: 'moderator',
        }),
        insertTestCommunityMember({
          communityId: community.id,
          userId: target.id,
          role: targetRole,
        }),
      ])
      const banner = actor === 'owner' ? owner : moderator
      beforeBanStatement(
        'kick',
        () =>
          change === 'promotion'
            ? updateMemberRole(owner.id, community, target.id, 'moderator')
            : initiateOwnershipTransfer(owner.id, community, target.id),
        onTestFinished,
      )

      await expect(banUserFromCommunity(banner, community.id, target.id)).rejects.toMatchObject({
        status: 403,
        message,
      })

      expect(await getCommunityMember(community.id, target.id)).toMatchObject({ role: roleAfter })
      expect(await getActiveCommunityBan(community.id, target.id)).toBeNull()
      expect(await listTestCommunityBanReconciliationIds(community.id, target.id)).toEqual([])
      expect(
        await findMostRecentCaseForEntity({ entityType: 'user', entityId: target.id }),
      ).toBeNull()
      const actions = await getModeratorActionRowsForTest({
        actorId: banner.id,
        communityId: community.id,
      })
      expect(actions.filter(action => action.action_type === 'ban')).toEqual([])
    },
  )

  it.for(['leaves', 'leaves and rejoins'] as const)(
    'keeps the ban when the target %s between the insert and the kick',
    async (movement, { onTestFinished }) => {
      const { owner, target, community } = await banFixture()
      await insertTestCommunityMember({
        communityId: community.id,
        userId: target.id,
      })
      const loaded = await loadCommunityWithViewer(community.id, target.id)
      beforeBanStatement(
        'kick',
        async () => {
          await leaveCommunity(target.id, loaded)
          if (movement === 'leaves and rejoins') await joinCommunity(target.id, community)
        },
        onTestFinished,
      )

      const ban = await banUserFromCommunity(owner, community.id, target.id)

      expect(await getActiveCommunityBan(community.id, target.id)).toMatchObject({ id: ban.id })
      // A rejoin could not see the uncommitted ban. Reconciliation removes that membership.
      for (const id of await listTestCommunityBanReconciliationIds(community.id, target.id))
        await processCommunityBanReconciliation(id)
      expect(await getCommunityMember(community.id, target.id, { readOnly: false })).toBeNull()
    },
  )

  it('records both of two concurrent bans of one member', async ({ onTestFinished }) => {
    const { owner, target, community } = await banFixture()
    await insertTestCommunityMember({ communityId: community.id, userId: target.id })
    let secondId: string | undefined
    // The second ban runs in full after the first has inserted its row and before it kicks.
    beforeBanStatement(
      'kick',
      async () => {
        secondId = (await banUserFromCommunity(owner, community.id, target.id)).id
      },
      onTestFinished,
    )

    const first = await banUserFromCommunity(owner, community.id, target.id)

    const { results } = await searchCommunityBans(community.id)
    expect(results.map(ban => ban.id)).toHaveLength(2)
    expect(results.map(ban => ban.id)).toEqual(expect.arrayContaining([first.id, secondId]))
    expect(await getCommunityMember(community.id, target.id)).toBeNull()
  })

  // Under SERIALIZABLE the two memberships shared index pages, and this removal, landing after the
  // kick, failed the ban with 40001.
  it('commits while an unrelated member of the community is removed', async ({
    onTestFinished,
  }) => {
    const [{ owner, target, community }, bystander] = await Promise.all([
      banFixture(),
      createTestUser(),
    ])
    await Promise.all(
      [target, bystander].map(user =>
        insertTestCommunityMember({ communityId: community.id, userId: user.id }),
      ),
    )
    // removeMember is itself SERIALIZABLE, so another test's writes can abort it. The ban must
    // commit either way.
    let removed = false
    beforeBanStatement(
      'moderatorAction',
      async () => {
        try {
          await removeMember(owner.id, community, bystander.id)
          removed = true
        } catch (err) {
          if (!isSerializationFailure((err as Error).cause)) throw err
        }
      },
      onTestFinished,
    )

    const ban = await banUserFromCommunity(owner, community.id, target.id)

    expect(await getActiveCommunityBan(community.id, target.id)).toMatchObject({ id: ban.id })
    expect(await getCommunityMember(community.id, target.id)).toBeNull()
    expect((await getCommunityMember(community.id, bystander.id)) === null).toBe(removed)
  })
})
