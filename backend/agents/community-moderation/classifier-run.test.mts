import { describe, expect, it } from 'vitest'
import { claimClassifierRun } from '@services/classifier-runs'
import { createCommunityModerationRunAdapter } from '@services/community-agent-prompts'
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
})
