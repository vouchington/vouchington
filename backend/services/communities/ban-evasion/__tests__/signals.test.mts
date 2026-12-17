import { randomUUID } from 'node:crypto'
import { startHistory } from '../history-page.mts'
import { embeddingThresholdsConfig } from '@services/embeddings/thresholds'
import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  createRandomString,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityBan,
  insertTestPost,
  addDummyEmbeddingToPost,
  makeNearbyEmbedding,
  setTestPostContentSha,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '@services/communities/types'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { scanBanPostHistory } from '../history.mts'
import { communitiesWorkConfig } from '../../work-limits.mts'

// A normalized sine-wave unit vector in 1536 dimensions
const rawV = Array.from({ length: 1536 }, (_, i) => Math.sin(i * 0.1) * 0.5)
const rawMag = Math.sqrt(rawV.reduce((acc, x) => acc + x * x, 0))
const unitVector = rawV.map(x => x / rawMag)

describe('ban history embedding signal', () => {
  let owner: PrivateUser
  let community: Community

  beforeAll(async () => {
    owner = await createTestUser()
    community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  })

  it('restarts for stale qualifying embeddings or hashes only', async ({ onTestFinished }) => {
    await embeddingThresholdsConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(embeddingThresholdsConfig, {
        ban_evasion_similarity: 0.8,
      }),
    )
    const scope = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    // The ban and posts referenced by the saved cursor no longer exist.
    const pair = {
      banId: randomUUID(),
      sourceUserId: randomUUID(),
      sourcePostId: randomUUID(),
      candidatePostId: randomUUID(),
    }
    const resume = (score: number, hash = false) =>
      scanBanPostHistory(scope.id, owner.id, undefined, {
        ...startHistory(new Date()),
        hasCandidate: true,
        best: { ...pair, score },
        hashMatch: hash ? pair : undefined,
      })
    await expect(resume(0.79)).resolves.toEqual({
      hasCandidate: true,
      embedding: { matched: false, score: 0 },
      contentHash: { matched: false, score: 0 },
    })
    await expect(resume(0.8)).resolves.toEqual({
      continuation: expect.objectContaining({
        asOf: expect.any(String),
        afterBanId: expect.any(String),
      }),
    })
    await expect(resume(0.79, true)).resolves.toHaveProperty('continuation')
  })

  it('returns matched=false when candidate has no posts with embeddings', async () => {
    const bannedUser = await createTestUser()
    const member = await createTestUser()

    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: bannedUser.id }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id }),
    ])
    await insertTestCommunityBan({
      communityId: community.id,
      userId: bannedUser.id,
      bannedById: owner.id,
    })

    await expect(scanBanPostHistory(community.id, member.id)).resolves.toMatchObject({
      embedding: { matched: false, score: 0 },
    })
  })

  it('matches more banned posts at lower similarity', async ({ onTestFinished }) => {
    await embeddingThresholdsConfig.waitForInitialization()
    const banned = await createTestUser()
    const member = await createTestUser()
    const scope = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    const seed = async (createdById: string, embedding: number[]) => {
      await insertTestCommunityMember({ communityId: scope.id, userId: createdById })
      const id = await insertTestPost({
        createdById,
        communityId: scope.id,
        title: 'History',
        slug: `history-${createRandomString(12)}`,
        markdown: 'History post',
        postType: 'article',
      })
      await addDummyEmbeddingToPost(id, { embedding })
      return id
    }
    await seed(banned.id, unitVector)
    const candidate = await seed(member.id, makeNearbyEmbedding(unitVector, 0.5))
    await insertTestCommunityBan({ communityId: scope.id, userId: banned.id, bannedById: owner.id })
    const scan = () => scanBanPostHistory(scope.id, member.id, candidate)
    await expect(scan()).resolves.toMatchObject({ embedding: { matched: false } })
    onTestFinished(
      overrideDynamicConfigFieldsForTest(embeddingThresholdsConfig, {
        ban_evasion_similarity: 0.8,
      }),
    )
    await expect(scan()).resolves.toMatchObject({
      embedding: { matched: true, sourceUserId: banned.id },
    })
  })

  it('retains a match from a post older than the ban window across history runs', async () => {
    const bannedUser = await createTestUser()
    const member = await createTestUser()
    const random = createRandomString(8)

    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: bannedUser.id }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id }),
    ])

    const [bannedPostId, memberPostId] = await Promise.all([
      insertTestPost({
        title: `Banned embedding post ${random}`,
        slug: `banned-embed-${random}`,
        markdown: 'Embedded banned content',
        createdAt: new Date(Date.now() - 120 * 24 * 60 * 60 * 1000),
        createdById: bannedUser.id,
        communityId: community.id,
        postType: 'article',
      }),
      insertTestPost({
        title: `Member embedding post ${random}`,
        slug: `member-embed-${random}`,
        markdown: 'Embedded member content',
        createdById: member.id,
        communityId: community.id,
        postType: 'article',
      }),
    ])

    // Give each post a nearby vector so cosine similarity stays high
    await Promise.all([
      addDummyEmbeddingToPost(bannedPostId, { embedding: makeNearbyEmbedding(unitVector, 0.01) }),
      addDummyEmbeddingToPost(memberPostId, { embedding: makeNearbyEmbedding(unitVector, 0.01) }),
    ])

    await insertTestCommunityBan({
      communityId: community.id,
      userId: bannedUser.id,
      bannedById: owner.id,
    })

    const restore = overrideDynamicConfigFieldsForTest(communitiesWorkConfig, {
      ban_embedding_history_row_budget: 9,
    })
    try {
      let result = await scanBanPostHistory(community.id, member.id, memberPostId)
      expect(result).toHaveProperty('continuation')
      let sawBestBeforeCompletion = false
      for (let page = 0; page < 16 && 'continuation' in result; page++) {
        sawBestBeforeCompletion ||= result.continuation.best?.sourceUserId === bannedUser.id
        result = await scanBanPostHistory(
          community.id,
          member.id,
          memberPostId,
          result.continuation,
        )
      }
      expect(sawBestBeforeCompletion).toBe(true)
      expect(result).toHaveProperty('embedding')
      if ('continuation' in result) throw new Error('Expected history scan to finish')
      expect(result.embedding).toMatchObject({ matched: true, sourceUserId: bannedUser.id })
      expect(result.embedding.score).toBeGreaterThanOrEqual(0.95)
    } finally {
      restore()
    }
  })
})

describe('ban history content hash signal', () => {
  it('only compares the triggering candidate post when its id is provided', async () => {
    const owner = await createTestUser()
    const bannedUser = await createTestUser()
    const candidate = await createTestUser()
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId: community.id, userId: bannedUser.id }),
      insertTestCommunityMember({ communityId: community.id, userId: candidate.id }),
    ])
    const suffix = createRandomString(8)
    const [bannedPostId, matchingCandidatePostId, triggeringPostId] = await Promise.all([
      insertTestPost({
        title: `Scoped banned post ${suffix}`,
        slug: `scoped-banned-${suffix}`,
        markdown: 'Matching content',
        createdById: bannedUser.id,
        communityId: community.id,
        postType: 'article',
      }),
      insertTestPost({
        title: `Scoped old candidate post ${suffix}`,
        slug: `scoped-old-candidate-${suffix}`,
        markdown: 'Matching content',
        createdById: candidate.id,
        communityId: community.id,
        postType: 'article',
      }),
      insertTestPost({
        title: `Scoped triggering post ${suffix}`,
        slug: `scoped-trigger-${suffix}`,
        markdown: 'Different content',
        createdById: candidate.id,
        communityId: community.id,
        postType: 'article',
      }),
    ])
    await Promise.all([
      setTestPostContentSha([bannedPostId, matchingCandidatePostId], Buffer.from('d'.repeat(32))),
      setTestPostContentSha([triggeringPostId], Buffer.from('e'.repeat(32))),
      insertTestCommunityBan({
        communityId: community.id,
        userId: bannedUser.id,
        bannedById: owner.id,
      }),
    ])

    await expect(
      scanBanPostHistory(community.id, candidate.id, triggeringPostId),
    ).resolves.toMatchObject({
      contentHash: { matched: false, score: 0 },
    })
    await expect(
      scanBanPostHistory(community.id, candidate.id, matchingCandidatePostId),
    ).resolves.toMatchObject({
      contentHash: { matched: true, score: 1, sourceUserId: bannedUser.id },
    })
  })
})
