import {
  COMMUNITY_MEMBER_COLUMNS,
  LOADED_COMMUNITY_MEMBER_COLUMNS,
  communityMemberColumnNames,
} from '@services/entity-cache/community-member-columns'
import { listUserMemberCommunities } from '@services/communities/members/member-communities'
import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  setTestBanEvasionFlag,
  setTestCommunityDigestVacationSuppression,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { beforeAll, describe, expect, it } from 'vitest'

const EXPECTED_MEMBER_KEYS = [
  'approved_by_id',
  'community_id',
  'created_at',
  'id',
  'removed_at',
  'removed_by_id',
  'role',
  'updated_at',
  'user_id',
]

describe('community member response columns', () => {
  let owner: Awaited<ReturnType<typeof createTestUser>>
  let member: Awaited<ReturnType<typeof createTestUser>>
  let staff: Awaited<ReturnType<typeof createTestUser>>
  let community: Awaited<ReturnType<typeof insertTestCommunity>>
  let memberRowId: string

  beforeAll(async () => {
    const [ownerUser, memberUser, staffUser, sourceUser] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    owner = ownerUser
    member = memberUser
    staff = staffUser
    community = await insertTestCommunity({
      createdById: owner.id,
      slug: `member-columns-${createRandomString(8)}`,
      visibility: 'public',
      member_roster_visibility: 'public',
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const inserted = await insertTestCommunityMember({
      communityId: community.id,
      userId: member.id,
      role: 'member',
    })
    memberRowId = inserted.id

    await Promise.all([
      setTestCommunityDigestVacationSuppression(community.id, member.id, true),
      setTestBanEvasionFlag({
        communityId: community.id,
        userId: member.id,
        sourceUserId: sourceUser.id,
        score: 0.85,
        dismissedById: owner.id,
      }),
    ])
  })

  it.each([
    ['signed-out visitor', () => null],
    ['member', () => member],
    ['community owner', () => owner],
    ['site staff', () => staff],
  ] as const)(
    'returns only declared CommunityMember keys in the member list for a %s',
    async (_label, getViewer) => {
      const request = createRequest()
      const viewer = getViewer()
      if (viewer) await request.authenticateAs(viewer)

      const response = await request
        .get(`/api/v1/communities/${community.slug}/members`)
        .expect(200)

      const row = response.body.community_members[memberRowId] as Record<string, unknown>
      expect(row).toBeDefined()
      expect(Object.keys(row).toSorted()).toEqual(EXPECTED_MEMBER_KEYS)
    },
  )

  it('returns only declared CommunityMember keys in community_memberships on the community list', async () => {
    const request = createRequest()
    await request.authenticateAs(member)

    const response = await request.get('/api/v1/communities?member_id=me').expect(200)

    const row = response.body.community_memberships[community.id] as Record<string, unknown>
    expect(row).toBeDefined()
    expect(Object.keys(row).toSorted()).toEqual(EXPECTED_MEMBER_KEYS)
  })

  it('returns only declared CommunityMember keys in my memberships', async () => {
    const request = createRequest()
    await request.authenticateAs(member)

    const response = await request.get('/api/v1/my/communities').expect(200)

    const row = (response.body.results as Array<Record<string, unknown>>).find(
      item => item.community_id === community.id,
    )
    expect(row).toBeDefined()
    expect(Object.keys(row!).toSorted()).toEqual(EXPECTED_MEMBER_KEYS)
  })

  it('returns only declared CommunityMember keys from listUserMemberCommunities', async () => {
    const page = await listUserMemberCommunities(member.id, member)
    const row = page.results.find(item => item.community_id === community.id)
    expect(row).toBeDefined()
    expect(Object.keys(row!).toSorted()).toEqual(EXPECTED_MEMBER_KEYS)
  })

  it('keeps static column lists aligned with CommunityMember keys', () => {
    expect(COMMUNITY_MEMBER_COLUMNS).toBe(communityMemberColumnNames.join(', '))
    expect(LOADED_COMMUNITY_MEMBER_COLUMNS).toBe(
      communityMemberColumnNames.map(column => `loaded.${column}`).join(', '),
    )
  })
})
