import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { interceptPostgresTransactionQueriesForTest } from '@voucha/test-helpers/injected-transaction-queries'
import { findMostRecentCaseForEntity } from '@services/moderation-cases'
import { getCommunityMember } from '../../members/get.mts'
import { updateMemberRole } from '../../members/update-role.mts'
import { initiateOwnershipTransfer } from '../../ownership-transfer.mts'
import { banUserFromCommunity } from '../create.mts'
import { getActiveCommunityBan } from '../get.mts'

// Nobody here has a membership to kick, so the two bans can only meet on their moderation cases.
async function banFixture() {
  const [owner, target] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  return { owner, target, community }
}

describe('banUserFromCommunity races', () => {
  it.for([
    ['case insert', 'INSERT INTO moderation_cases ('],
    ['ban insert', '/* banUserFromCommunity:insert */'],
  ] as const)(
    'commits when an unrelated ban commits before its %s',
    async ([, pausedStatement], { onTestFinished }) => {
      const [first, second] = await Promise.all([banFixture(), banFixture()])
      let interleaved = false
      onTestFinished(
        interceptPostgresTransactionQueriesForTest(
          (statement, values) =>
            !interleaved && statement.includes(pausedStatement) && values.includes(first.target.id),
          async () => {
            interleaved = true
            await banUserFromCommunity(second.owner, second.community.id, second.target.id)
          },
        ),
      )

      const ban = await banUserFromCommunity(first.owner, first.community.id, first.target.id)

      expect(interleaved).toBe(true)
      const moderationCase = await findMostRecentCaseForEntity({
        entityType: 'user',
        entityId: first.target.id,
      })
      expect(moderationCase).toMatchObject({ id: ban.case_id, resolved_by_id: first.owner.id })
      expect(moderationCase?.resolved_at).not.toBeNull()
    },
  )

  it.for(['promotion', 'ownership transfer'] as const)(
    'commits nothing when a %s lands before the kick',
    async (change, { onTestFinished }) => {
      const { owner, target, community } = await banFixture()
      const role = change === 'promotion' ? 'member' : 'moderator'
      await insertTestCommunityMember({ communityId: community.id, userId: target.id, role })
      const restore = interceptPostgresTransactionQueriesForTest(
        (statement, values) =>
          statement.includes('/* banUserFromCommunity:kick */') && values.includes(owner.id),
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
