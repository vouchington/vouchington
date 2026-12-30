import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  createSystemUser,
  createRandomString,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityBan,
  insertTestPost,
  setTestBanEvasionFlag,
  setTestPostContentSha,
  createReferralProgramFixture,
  createTestUrlWithHostname,
  insertTestUserReferralProgramLink,
  getTestBanEvasionFlagState,
  getTestModerationReportTransparencyCommunityId,
  listTestPendingUserReportCommunityIds,
  readTestReportProvenanceForUser,
} from '@voucha/test-helpers'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { findOpenCaseForEntity } from '@services/moderation-cases'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '@services/communities/types'
import { BAN_EVASION_SYSTEM_USERNAME } from '@services/users/constants'
import { loadCommunityWithViewer } from '../../load-with-viewer.mts'
import { leaveCommunity } from '../../members/leave.mts'
import { detectBanEvasionForMember } from '../detect.mts'

describe('detectBanEvasionForMember', () => {
  let owner: PrivateUser
  let community: Community

  beforeAll(async () => {
    owner = await createTestUser()
    community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      createSystemUser(BAN_EVASION_SYSTEM_USERNAME),
    ])
  })

  it('returns flagged=false when user has no posts in community', async () => {
    const member = await createTestUser()
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })

    const result = await detectBanEvasionForMember(community.id, member.id)
    if ('continuation' in result) throw new Error('Expected the fixture to finish in one run')

    expect(result.flagged).toBe(false)
    expect(result.combinedScore).toBe(0)
    expect(result.sourceUserId).toBeNull()
  })

  it('scopes post existence checks to the triggering post', async () => {
    const member = await createTestUser()
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })
    const suffix = createRandomString(8)
    const postId = await insertTestPost({
      title: `Triggering post ${suffix}`,
      slug: `triggering-post-${suffix}`,
      markdown: 'No matching ban-evasion signals',
      createdById: member.id,
      communityId: community.id,
      postType: 'article',
    })

    await expect(detectBanEvasionForMember(community.id, member.id, postId)).resolves.toEqual({
      flagged: false,
      combinedScore: 0,
      sourceUserId: null,
    })
  })

  it('is idempotent: returns early when already flagged', async () => {
    const member = await createTestUser()
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })

    await setTestBanEvasionFlag({
      communityId: community.id,
      userId: member.id,
      sourceUserId: owner.id,
      score: 0.9,
    })

    const result = await detectBanEvasionForMember(community.id, member.id)
    if ('continuation' in result) throw new Error('Expected the fixture to finish in one run')
    expect(result.flagged).toBe(true)
    expect(result.combinedScore).toBe(0)
  })

  it('flags member when combined score reaches threshold via referral + content hash', async () => {
    const bannedUser = await createTestUser()
    const member = await createTestUser()
    const random = createRandomString(8)

    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: bannedUser.id }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id }),
    ])

    const { referralProgramId } = await createReferralProgramFixture({ createdById: owner.id })

    // Both users share the same referral URL — this is the scenario the signal detects
    const sharedUrlId = await createTestUrlWithHostname()

    await Promise.all([
      insertTestUserReferralProgramLink({
        userId: bannedUser.id,
        referralProgramId,
        urlId: sharedUrlId,
      }),
      insertTestUserReferralProgramLink({
        userId: member.id,
        referralProgramId,
        urlId: sharedUrlId,
      }),
    ])

    const [bannedPostId, memberPostId] = await Promise.all([
      insertTestPost({
        title: `Banned user flagging post ${random}`,
        slug: `banned-flag-post-${random}`,
        markdown: 'Flagged content',
        createdById: bannedUser.id,
        communityId: community.id,
        postType: 'article',
      }),
      insertTestPost({
        title: `Member flagging post ${random}`,
        slug: `member-flag-post-${random}`,
        markdown: 'Flagged content copy',
        createdById: member.id,
        communityId: community.id,
        postType: 'article',
      }),
    ])

    const sharedSha = Buffer.from('f'.repeat(32))
    await setTestPostContentSha([bannedPostId, memberPostId], sharedSha)

    await insertTestCommunityBan({
      communityId: community.id,
      userId: bannedUser.id,
      bannedById: owner.id,
    })

    const result = await detectBanEvasionForMember(community.id, member.id)
    if ('continuation' in result) throw new Error('Expected the fixture to finish in one run')

    expect(result.flagged).toBe(true)
    expect(result.combinedScore).toBeGreaterThanOrEqual(0.6)
    expect(result.sourceUserId).toBe(bannedUser.id)

    const flagState = await getTestBanEvasionFlagState(community.id, member.id)
    expect(flagState?.suspected_ban_evader_at).not.toBeNull()
    await expect(getTestModerationReportTransparencyCommunityId(member.id)).resolves.toBe(
      community.id,
    )
    await expect(readTestReportProvenanceForUser(member.id)).resolves.toEqual({
      createdVia: 'system',
      oauthClientId: null,
    })
  })

  it('returns flagged=false when posts exist but no hash or referral match', async () => {
    const bannedUser = await createTestUser()
    const member = await createTestUser()
    const random = createRandomString(8)

    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: bannedUser.id }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id }),
    ])

    const [bannedPostId, memberPostId] = await Promise.all([
      insertTestPost({
        title: `Banned no-match post ${random}`,
        slug: `banned-no-match-${random}`,
        markdown: 'Unique banned content',
        createdById: bannedUser.id,
        communityId: community.id,
        postType: 'article',
      }),
      insertTestPost({
        title: `Member no-match post ${random}`,
        slug: `member-no-match-${random}`,
        markdown: 'Unique member content',
        createdById: member.id,
        communityId: community.id,
        postType: 'article',
      }),
    ])

    const bannedSha = Buffer.from('a'.repeat(32))
    const memberSha = Buffer.from(`${'b'.repeat(31)}c`)
    await Promise.all([
      setTestPostContentSha([bannedPostId], bannedSha),
      setTestPostContentSha([memberPostId], memberSha),
    ])

    await insertTestCommunityBan({
      communityId: community.id,
      userId: bannedUser.id,
      bannedById: owner.id,
    })

    const result = await detectBanEvasionForMember(community.id, member.id)
    if ('continuation' in result) throw new Error('Expected the fixture to finish in one run')

    expect(result.flagged).toBe(false)
  })

  it('does not open a moderation case or report flagged=true when the member leaves before flagging', async ({
    onTestFinished,
  }) => {
    const bannedUser = await createTestUser()
    const member = await createTestUser()
    const random = createRandomString(8)

    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: bannedUser.id }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id }),
    ])

    const { referralProgramId } = await createReferralProgramFixture({ createdById: owner.id })
    const sharedUrlId = await createTestUrlWithHostname()

    await Promise.all([
      insertTestUserReferralProgramLink({
        userId: bannedUser.id,
        referralProgramId,
        urlId: sharedUrlId,
      }),
      insertTestUserReferralProgramLink({
        userId: member.id,
        referralProgramId,
        urlId: sharedUrlId,
      }),
    ])

    const [bannedPostId, memberPostId] = await Promise.all([
      insertTestPost({
        title: `Banned user race post ${random}`,
        slug: `banned-race-post-${random}`,
        markdown: 'Flagged content',
        createdById: bannedUser.id,
        communityId: community.id,
        postType: 'article',
      }),
      insertTestPost({
        title: `Member race post ${random}`,
        slug: `member-race-post-${random}`,
        markdown: 'Flagged content copy',
        createdById: member.id,
        communityId: community.id,
        postType: 'article',
      }),
    ])

    const sharedSha = Buffer.from('e'.repeat(32))
    await setTestPostContentSha([bannedPostId, memberPostId], sharedSha)

    await insertTestCommunityBan({
      communityId: community.id,
      userId: bannedUser.id,
      bannedById: owner.id,
    })

    const loaded = await loadCommunityWithViewer(community.id, member.id)
    const restore = runBeforePostgresStatementForTest(
      '/* detectBanEvasionForMember:flag-member */',
      async () => {
        restore()
        await leaveCommunity(member.id, loaded)
      },
    )
    onTestFinished(restore)

    const result = await detectBanEvasionForMember(community.id, member.id)
    if ('continuation' in result) throw new Error('Expected the fixture to finish in one run')

    expect(result).toEqual({
      flagged: false,
      combinedScore: 0,
      sourceUserId: null,
    })
    await expect(
      findOpenCaseForEntity({ entityType: 'user', entityId: member.id }),
    ).resolves.toBeNull()
    await expect(listTestPendingUserReportCommunityIds(member.id)).resolves.toEqual([])
    expect(await getTestBanEvasionFlagState(community.id, member.id)).toMatchObject({
      suspected_ban_evader_at: null,
    })
  })
})
