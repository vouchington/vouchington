import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import {
  interceptPostgresTransactionQueriesForTest,
  runBeforeNextPostgresCommitForTest,
} from '@voucha/test-helpers/injected-transaction-queries'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import {
  readOwnPredicateLockedTables,
  readOwnWrittenTables,
} from '@voucha/test-helpers/data-stores/psql/own-predicate-locks'
import {
  findMostRecentCaseForEntity,
  findOpenCaseForEntity,
  maybeResolveCase,
  openOrGetOpenCase,
} from '@services/moderation-cases'
import { createModerationReport } from '@services/moderation-reports/create'
import { getCommunityMember } from '../../members/get.mts'
import { updateMemberRole } from '../../members/update-role.mts'
import { initiateOwnershipTransfer } from '../../ownership-transfer.mts'
import { banUserFromCommunity } from '../create.mts'
import { getActiveCommunityBan } from '../get.mts'

// The target starts with no membership to kick; only the role-change cases below add one.
async function banFixture() {
  const [owner, target] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  return { owner, target, community }
}

describe('banUserFromCommunity races', () => {
  // Unrelated bans conflict if either one reads moderation cases before writing its own rows.
  it.for(['no open case', 'an open case'] as const)(
    'holds no predicate lock on moderation cases at the ban insert with %s',
    async (state, { onTestFinished }) => {
      const { owner, target, community } = await banFixture()
      if (state === 'an open case') {
        await openOrGetOpenCase({ entityType: 'user', entityId: target.id })
      }
      let lockedTables: string[] | undefined
      // Ending the ban here keeps an unrelated ban from failing it later in the transaction.
      const stopAtPause = new Error('stop the ban at the pause')
      const restore = runBeforePostgresStatementForTest(
        '/* banUserFromCommunity:insert */',
        async transaction => {
          restore()
          lockedTables = await readOwnPredicateLockedTables(transaction)
          throw stopAtPause
        },
      )
      onTestFinished(restore)

      await expect(banUserFromCommunity(owner, community.id, target.id)).rejects.toBe(stopAtPause)

      // The membership reads must show up, or an empty result would prove nothing.
      expect(lockedTables).toContain('community_members')
      expect(lockedTables).not.toContain('moderation_cases')
    },
  )

  // A case row written here lands on an index page that the ban's own foreign key check reads, so
  // an unrelated ban committing in between failed this one with 40001.
  it('writes no moderation case in its transaction when it joins an open case', async ({
    onTestFinished,
  }) => {
    const { owner, target, community } = await banFixture()
    await openOrGetOpenCase({ entityType: 'user', entityId: target.id })
    let writtenTables: string[] | undefined
    const stopAtCommit = new Error('stop the ban at the commit')
    const restore = runBeforeNextPostgresCommitForTest(async transaction => {
      writtenTables = await readOwnWrittenTables(transaction)
      throw stopAtCommit
    })
    onTestFinished(restore)

    await expect(banUserFromCommunity(owner, community.id, target.id)).rejects.toBe(stopAtCommit)

    expect(writtenTables).toContain('community_bans')
    expect(writtenTables).not.toContain('moderation_cases')
  })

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
    // The ban's snapshot is already taken here, and the case is not yet resolved.
    const restore = runBeforePostgresStatementForTest(
      '/* banUserFromCommunity:insert */',
      async () => {
        restore()
        const { report } = await createModerationReport(reporter.id, WEB_PROVENANCE, {
          ...entity,
          reason: 'spam',
          note: null,
        })
        reportCaseId = report.case_id
      },
    )
    onTestFinished(restore)

    const ban = await banUserFromCommunity(owner, community.id, target.id)

    expect(reportCaseId).toBe(caseId)
    expect(ban.case_id).toBe(caseId)
    expect(await findOpenCaseForEntity(entity)).toMatchObject({ id: caseId })
  })

  it.for([
    ['before the transaction starts', '/* preferTupleSerializableLocks */'],
    ['while the transaction runs', '/* banUserFromCommunity:insert */'],
  ] as const)(
    'joins a case that someone else resolves %s',
    async ([, marker], { onTestFinished }) => {
      const [{ owner, target, community }, resolver] = await Promise.all([
        banFixture(),
        createTestUser(),
      ])
      const entity = { entityType: 'user', entityId: target.id } as const
      const caseId = await openOrGetOpenCase(entity)
      const restore = runBeforePostgresStatementForTest(marker, async () => {
        restore()
        await maybeResolveCase(caseId, resolver.id)
      })
      onTestFinished(restore)

      const ban = await banUserFromCommunity(owner, community.id, target.id)

      expect(ban.case_id).toBe(caseId)
      expect(await findMostRecentCaseForEntity(entity)).toMatchObject({
        id: caseId,
        resolved_by_id: resolver.id,
      })
    },
  )

  it.for(['promotion', 'ownership transfer'] as const)(
    'commits nothing when a %s lands before the kick',
    async (change, { onTestFinished }) => {
      const { owner, target, community } = await banFixture()
      const role = change === 'promotion' ? 'member' : 'moderator'
      await insertTestCommunityMember({ communityId: community.id, userId: target.id, role })
      // The ban has read the memberships but not yet locked any moderation case, so an unrelated
      // ban cannot end it before the change lands.
      const restore = interceptPostgresTransactionQueriesForTest(
        (statement, values) =>
          statement.includes('/* banUserFromCommunity:insert */') && values.includes(owner.id),
        async () => {
          // The change registers post-commit actions on its own transaction handle.
          restore()
          if (change === 'promotion') {
            await updateMemberRole(owner.id, community, target.id, 'moderator')
          } else {
            await initiateOwnershipTransfer(owner.id, community, target.id)
          }
        },
      )
      onTestFinished(restore)

      await expect(banUserFromCommunity(owner, community.id, target.id)).rejects.toMatchObject({
        status: 409,
        cause: { code: '40001' },
      })

      expect(await getCommunityMember(community.id, target.id)).toMatchObject({
        role: change === 'promotion' ? 'moderator' : 'owner',
      })
      expect(await getActiveCommunityBan(community.id, target.id)).toBeNull()
      expect(
        await findMostRecentCaseForEntity({ entityType: 'user', entityId: target.id }),
      ).toBeNull()
    },
  )
})
