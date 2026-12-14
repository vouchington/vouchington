import { randomBytes } from 'node:crypto'
import { describe, it, expect, onTestFinished } from 'vitest'
import {
  addDummyEmbeddingToPost,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
  insertTestPost,
  getTestBanEvasionFlagState,
  readEnqueuedJob,
  setTestBanEvasionFlag,
  setTestPostContentSha,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { dismissBanEvasionFlag } from '@services/communities/ban-evasion/dismiss'
import {
  communitiesWorkConfig,
  MIN_BAN_EMBEDDING_HISTORY_ROW_BUDGET,
} from '@services/communities/work-limits'
import { MODERATION_SIGNALS_BAN_EVASION_JOB } from '@queues/background/enqueues/moderation-signals-jobs'
import type { BackgroundHandler } from '@queues/background/types'
import { moderationSignalsHandlers } from '../workers.mts'

describe('ban history worker continuation', () => {
  async function startBanHistory() {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(communitiesWorkConfig, {
        ban_embedding_history_row_budget: MIN_BAN_EMBEDDING_HISTORY_ROW_BUDGET,
      }),
    )
    const [owner, member, bannedUser] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await Promise.all([
      insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId: community.id, userId: member.id }),
      insertTestCommunityMember({ communityId: community.id, userId: bannedUser.id }),
    ])
    const createMatchingPost = (userId: string) =>
      insertTestPost({
        title: 'Ban signal match',
        slug: `ban-history-${userId}`,
        createdById: userId,
        communityId: community.id,
        markdown: 'Matching post content',
      })
    const [candidatePostId, sourcePostId] = await Promise.all([
      createMatchingPost(member.id),
      createMatchingPost(bannedUser.id),
    ])
    const embedding = Array.from({ length: 1536 }, (_, index) => (index === 0 ? 1 : 0))
    await Promise.all([
      addDummyEmbeddingToPost(sourcePostId, { embedding }),
      addDummyEmbeddingToPost(candidatePostId, { embedding }),
      setTestPostContentSha([sourcePostId, candidatePostId], randomBytes(32)),
      insertTestCommunityBan({
        communityId: community.id,
        userId: bannedUser.id,
        bannedById: owner.id,
      }),
    ])

    const definition = MODERATION_SIGNALS_BAN_EVASION_JOB
    const handlers: readonly BackgroundHandler[] = moderationSignalsHandlers
    const handler = handlers.find(candidate => candidate.job.name === definition.name)
    if (!handler) throw new Error('Expected the registered ban evasion handler')

    const rootJobId = `${member.id}__ban_history_test`
    const jobId = (page: number) => `ban_evasion_history__${rootJobId}__${page}`
    const data = { communityId: community.id, userId: member.id, postId: candidatePostId }
    const pages = [1, 2, 3, 4]
    onTestFinished(async () => {
      await Promise.all(
        [rootJobId, ...pages.map(jobId), jobId(5)].map(async id =>
          (await backgroundQueue.getJob(id))?.remove(),
        ),
      )
    })

    const root = await readEnqueuedJob(
      backgroundQueue,
      await backgroundQueue.add(definition.name, data, { ...definition.options, jobId: rootJobId }),
    )
    await handler.handle(root)
    const readPage = (page: number) => readEnqueuedJob(backgroundQueue, { id: jobId(page) })
    return {
      owner,
      member,
      bannedUser,
      community,
      candidatePostId,
      sourcePostId,
      data,
      rootJobId,
      handler,
      readPage,
      jobId,
    }
  }

  it('carries the winning post pair through the queued continuation before flagging', async () => {
    const {
      member,
      bannedUser,
      community,
      candidatePostId,
      sourcePostId,
      data,
      rootJobId,
      handler,
      readPage,
      jobId,
    } = await startBanHistory()
    await handler.handle(await readPage(1))
    const winningPage = await readPage(2)
    expect(winningPage.data).toMatchObject({
      ...data,
      history: {
        rootJobId,
        page: 2,
        cursor: { best: { sourcePostId, candidatePostId, sourceUserId: bannedUser.id } },
      },
    })
    await expect(getTestBanEvasionFlagState(community.id, member.id)).resolves.toMatchObject({
      suspected_ban_evader_at: null,
    })
    await handler.handle(winningPage)
    await handler.handle(await readPage(3))
    await handler.handle(await readPage(4))
    await expect(getTestBanEvasionFlagState(community.id, member.id)).resolves.toMatchObject({
      suspected_ban_evader_at: expect.any(Date),
    })
    expect(await backgroundQueue.getJob(jobId(5))).toBeNull()
  })

  it('keeps a moderator dismissal made between continuation pages', async () => {
    const { owner, member, bannedUser, community, handler, readPage, jobId } =
      await startBanHistory()
    await handler.handle(await readPage(1))
    const pendingPage = await readPage(2)
    await setTestBanEvasionFlag({
      communityId: community.id,
      userId: member.id,
      sourceUserId: bannedUser.id,
    })
    await dismissBanEvasionFlag(owner, community.id, member.id)
    const dismissed = await getTestBanEvasionFlagState(community.id, member.id)
    expect(dismissed).toMatchObject({
      suspected_ban_evader_dismissed_at: expect.any(Date),
      suspected_ban_evader_dismissed_by_id: owner.id,
    })

    await handler.handle(pendingPage)

    expect(await getTestBanEvasionFlagState(community.id, member.id)).toEqual(dismissed)
    expect(await backgroundQueue.getJob(jobId(3))).toBeNull()
  })
})
