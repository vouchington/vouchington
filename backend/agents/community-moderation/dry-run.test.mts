import { geminiOutage, geminiSelection } from '@voucha/test-helpers/agents/classifiers/gemini'
import {
  createCommunityModerationFixture,
  readCommunityModerationProjection,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { randomUUID } from 'node:crypto'
import { Response } from 'undici'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  findAiUsageRecordForCommunity,
  insertTestCommunity,
} from '@voucha/test-helpers'
import {
  answerCommunityQuestions,
  readAskedQuestions,
  readDecisionState,
  stallUntilAborted,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import { withReservedAiUsageDay } from '@voucha/test-helpers/with-reserved-ai-usage-day'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { SpendCapBreachError } from '@services/ai-usage'
import type { CommunityPromptDryRunConfiguration } from '@services/community-agent-prompts'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'
import { prepareCommunityPromptDryRun } from './dry-run.mts'

const configuration: CommunityPromptDryRunConfiguration = {
  questionTemplate: 'Does the post break this community rule: {{candidate}}',
  modelName: 'gpt-6-luna',
  modelProvider: 'openai',
  thresholds: { lower: 0.2, upper: 0.8 },
}
const parts = [{ content: 'Buy cheap watches here', isTitle: true }, { content: 'Click the link' }]

const stalledFetch = vi.fn<StructuredDecisionFetch>(stallUntilAborted())

describe('community prompt dry run', () => {
  let communityId: string
  beforeAll(async () => {
    const owner = await createTestUser()
    communityId = (await insertTestCommunity({ createdById: owner.id })).id
  })

  async function prepare(
    fetch: StructuredDecisionFetch,
    overrides: Partial<CommunityPromptDryRunConfiguration> = {},
    callTimeoutMs?: number,
  ) {
    const prompt = { id: randomUUID(), text: 'No spam', question: 'breaks' as const }
    const dryRun = await prepareCommunityPromptDryRun(
      { communityId, prompt },
      {
        getConfiguration: async () => ({ ...configuration, ...overrides }),
        fetch,
        apiKey: 'test-key',
        callTimeoutMs,
      },
    )
    return { prompt, dryRun }
  }

  it('asks the previewed rule as the only question, over the post content', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const bodies: Record<string, unknown>[] = []
      const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) => {
        bodies.push(JSON.parse(stringFromUnknown(init?.body)) as Record<string, unknown>)
        return answerCommunityQuestions(init)
      })
      const { prompt, dryRun } = await prepare(fetch)

      await dryRun.classify(parts)

      expect(bodies).toHaveLength(1)
      const asked = readAskedQuestions({ body: JSON.stringify(bodies[0]) })
      expect(Object.keys(asked)).toEqual([prompt.id])
      expect(JSON.stringify(asked)).toContain('No spam')
      const state = readDecisionState({ body: JSON.stringify(bodies[0]) })
      expect(state).toContain('Buy cheap watches here')
      expect(state).toContain('Click the link')
    })
  })

  it('loads the classifier configuration once however many posts it classifies', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const getConfiguration = vi.fn<() => Promise<CommunityPromptDryRunConfiguration>>(
        async () => configuration,
      )
      const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) =>
        answerCommunityQuestions(init),
      )
      const dryRun = await prepareCommunityPromptDryRun(
        { communityId, prompt: { id: randomUUID(), text: 'No spam', question: 'breaks' as const } },
        { getConfiguration, fetch, apiKey: 'test-key' },
      )

      await Promise.all([dryRun.classify(parts), dryRun.classify(parts), dryRun.classify(parts)])

      expect(getConfiguration).toHaveBeenCalledOnce()
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(dryRun).toMatchObject({ modelName: 'gpt-6-luna', modelProvider: 'openai' })
    })
  })

  it.each([
    { probability: 0.97, flagged: true },
    { probability: 0.5, flagged: false },
    { probability: 0.01, flagged: false },
  ])(
    'judges probability $probability against the pinned thresholds',
    async ({ probability, flagged }) => {
      await withReservedAiUsageDay(1_000_000, async () => {
        const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) =>
          answerCommunityQuestions(init, { probability }),
        )
        const { dryRun } = await prepare(fetch)

        await expect(dryRun.classify(parts)).resolves.toEqual({ flagged, probability })
      })
    },
  )

  it('bills the call to the community under the dry-run workload, with no post', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const responseId = `decision-${randomUUID()}`
      const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) =>
        answerCommunityQuestions(init, { responseId }),
      )
      const { dryRun } = await prepare(fetch)

      await dryRun.classify(parts)

      await expect(
        findAiUsageRecordForCommunity(communityId, 'community-moderation-dry-run'),
      ).resolves.toMatchObject({
        community_id: communityId,
        input_tokens: 12,
        output_tokens: 0,
      })
    })
  })

  it('bills direct Gemini Decisions input at the Gemini API rate', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const selection = await geminiSelection()
      const prompt = { id: randomUUID(), text: 'No spam', question: 'breaks' as const }
      const owner = await createTestUser()
      const community = await insertTestCommunity({ createdById: owner.id })
      const dryRun = await prepareCommunityPromptDryRun(
        { communityId: community.id, prompt },
        {
          apiKey: 'test-key',
          getConfiguration: async () => ({
            ...configuration,
            modelProvider: selection.provider,
            modelName: selection.model,
          }),
          fetch: async () =>
            Response.json({
              id: randomUUID(),
              answers: { [prompt.id]: { type: 'noul', noul: 0.9, confidence: 0.9 } },
              usage: { total_input_tokens: 1000 },
            }),
        },
      )
      await expect(dryRun.classify(parts)).resolves.toMatchObject({ flagged: true })
      expect(
        await findAiUsageRecordForCommunity(community.id, 'community-moderation-dry-run'),
      ).toMatchObject({
        model_provider: 'gemini',
        model: selection.model,
        service_tier_id: 'gemini-api',
        input_tokens: 1000,
        output_tokens: 0,
        cost_microunits: '100',
      })
    })
  })

  it('refuses before any request when the daily spend cap is breached', async () => {
    await withReservedAiUsageDay(0, async () => {
      const fetch = vi.fn<StructuredDecisionFetch>()
      const { dryRun } = await prepare(fetch)

      await expect(dryRun.classify(parts)).rejects.toBeInstanceOf(SpendCapBreachError)
      expect(fetch).not.toHaveBeenCalled()
    })
  })

  it('returns no preview verdict or moderation on a Gemini outage', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const { selection, options, expectFailure } = await geminiOutage()
      const fixture = await createCommunityModerationFixture({ ruleTexts: ['No spam'] })
      const dryRun = await prepareCommunityPromptDryRun(
        {
          communityId: fixture.community.id,
          prompt: { id: fixture.prompts[0]!.id, text: 'No spam', question: 'breaks' as const },
        },
        {
          ...options,
          getConfiguration: async () => ({
            ...configuration,
            modelName: selection.model,
            modelProvider: selection.provider,
          }),
        },
      )
      await expectFailure(dryRun.classify(parts))
      expect(await readCommunityModerationProjection(fixture.postId)).toEqual([])
    })
  })

  it('reports an ambiguous provider failure', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const { dryRun } = await prepare(async () => new Response('', { status: 503 }))

      await expect(dryRun.classify(parts)).rejects.toMatchObject({ code: 'provider-error' })
    })
  })

  it('fails a stalled call at the per-call deadline', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const { dryRun } = await prepare(stalledFetch, {}, 20)

      await expect(dryRun.classify(parts)).rejects.toMatchObject({ name: 'TimeoutError' })
    })
  })

  it('stops a call when the caller cancels', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const { dryRun } = await prepare(stalledFetch)
      const cancel = new AbortController()

      const outcome = dryRun.classify(parts, cancel.signal)
      cancel.abort(new Error('preview cancelled'))

      await expect(outcome).rejects.toThrow('preview cancelled')
    })
  })
})
