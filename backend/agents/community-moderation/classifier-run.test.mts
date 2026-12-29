import { describe, expect, it, vi } from 'vitest'
import { claimClassifierRun } from '@services/classifier-runs'
import { createCommunityModerationRunAdapter } from '@services/community-agent-prompts'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import {
  insertTestImage,
  insertTestPostImage,
  setPostLLMModerationContentSha256,
} from '@voucha/test-helpers'
import { geminiOutage } from '@voucha/test-helpers/agents/classifiers/gemini'
import {
  createCommunityModerationFixture,
  reserveCommunityModerationFixtureRun,
  readCommunityModerationProjection,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { withReservedAiUsageDay } from '@voucha/test-helpers/with-reserved-ai-usage-day'
import { createCommunityModerationClient } from './classifier-run-client.mts'
import { executeCommunityModerationRun } from './classifier-run.mts'

describe('community moderation classifier', () => {
  it('leaves community moderation untouched on a Gemini outage', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const { selection, options, expectFailure } = await geminiOutage()
      const fixture = await createCommunityModerationFixture({ ruleTexts: ['No spam'] })
      const run = await reserveCommunityModerationFixtureRun(fixture)
      const adapter = createCommunityModerationRunAdapter()
      const claim = await claimClassifierRun(adapter, { ...run, leaseSeconds: 60 })
      if (claim.kind !== 'claimed') throw new Error(claim.kind)
      await expectFailure(
        executeCommunityModerationRun(
          { adapter, lease: claim.lease, maxAttempts: 3, signal: AbortSignal.timeout(30000) },
          {
            createClient: hooks =>
              createCommunityModerationClient(
                { ...hooks, selection, postId: fixture.postId, communityId: fixture.community.id },
                options,
              ),
          },
        ),
      )
      expect(await readCommunityModerationProjection(fixture.postId)).toEqual([])
    })
  })

  it('does not treat a post with an unpublished image as stale', async () => {
    const fixture = await createCommunityModerationFixture({ ruleTexts: ['No spam'] })
    const imageId = await insertTestImage(fixture.author.id)
    await insertTestPostImage({ postId: fixture.postId, imageId, caption: 'Receipt screenshot' })
    const post = await getPostModerationInput(fixture.postId, { readOnly: false })
    if (!post) throw new Error('missing community moderation unpublished-image fixture')
    const inputSha256 = createPostModerationContent(post).content_sha256
    await setPostLLMModerationContentSha256(fixture.postId, inputSha256)
    const run = await reserveCommunityModerationFixtureRun({ ...fixture, inputSha256 })
    const adapter = createCommunityModerationRunAdapter()
    const claim = await claimClassifierRun(adapter, { ...run, leaseSeconds: 60 })
    if (claim.kind !== 'claimed') throw new Error(claim.kind)

    const createClient = vi.fn<Parameters<typeof executeCommunityModerationRun>[1]['createClient']>(
      hooks => ({
        decide: vi.fn<ReturnType<typeof createCommunityModerationClient>['decide']>(async input => {
          await hooks.beforeAttempt()
          return {
            answers: input.questions.map(question => ({
              id: question.id,
              type: 'noul' as const,
              probability: 0.05,
              raw: { noul: 0.05 },
            })),
            model: 'test-model',
            provider: 'test-provider',
            raw: {},
            usage: null,
          }
        }),
      }),
    )

    const outcome = await executeCommunityModerationRun(
      { adapter, lease: claim.lease, maxAttempts: 3, signal: AbortSignal.timeout(30_000) },
      { createClient },
    )

    expect(outcome).not.toBe('stale')
    expect(createClient).toHaveBeenCalledTimes(1)
  })
})
