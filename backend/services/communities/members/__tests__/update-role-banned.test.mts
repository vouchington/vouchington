import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import type { CommunityMemberRole } from '@services/communities/types'
import { describe, expect, it } from 'vitest'
import { getCommunityMember } from '../get.mts'
import { updateMemberRole } from '../update-role.mts'

async function createBannedMember(
  role: CommunityMemberRole,
  ban: { liftedAt?: Date; expiresAt?: Date } = {},
) {
  const [owner, target] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const pair = { communityId: community.id, userId: target.id }
  await insertTestCommunityMember({ ...pair, role })
  await insertTestCommunityBan({ ...pair, bannedById: owner.id, ...ban })
  const readRole = async () =>
    (await getCommunityMember(community.id, target.id, { readOnly: false }))?.role
  return { owner, target, community, readRole }
}

describe('updateMemberRole with an active ban', () => {
  it.each([
    ['member', 'moderator'],
    ['member', 'owner'],
    ['moderator', 'owner'],
  ] as const)('refuses to promote a banned %s to %s', async (from, to) => {
    const { owner, target, community, readRole } = await createBannedMember(from)

    await expect(updateMemberRole(owner.id, community, target.id, to)).rejects.toMatchObject({
      status: 422,
      message: "Lift this user's ban before promoting them",
    })
    expect(await readRole()).toBe(from)
  })

  it('still demotes a banned moderator', async () => {
    const { owner, target, community, readRole } = await createBannedMember('moderator')

    await updateMemberRole(owner.id, community, target.id, 'member')

    expect(await readRole()).toBe('member')
  })

  it.each([
    ['lifted', { liftedAt: new Date() }],
    ['expired', { expiresAt: new Date(Date.now() - 60_000) }],
  ])('promotes a member whose ban is %s', async (_, ended) => {
    const { owner, target, community, readRole } = await createBannedMember('member', ended)

    await updateMemberRole(owner.id, community, target.id, 'moderator')

    expect(await readRole()).toBe('moderator')
  })
})
