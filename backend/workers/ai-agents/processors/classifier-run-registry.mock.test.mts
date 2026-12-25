import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import { communityAgentPromptsConfig } from '@services/community-agent-prompts/config'
import { getActiveCommunityAgentPromptPage } from '@services/community-agent-prompts/get-active-prompts'
import { updateCommunityAgentPrompt } from '@services/community-agent-prompts/update'
import type { CommunityAutomodAction } from '@voucha/types'
import {
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
} from '@voucha/test-helpers'
import { classifierRunJobFor } from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  readCommunityModerationProjection,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import {
  answerCommunityQuestions,
  readAskedQuestions,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import {
  requestTestCommunityModerationRun,
  readReplacedCommunityModerationQuestions,
  reserveWaitingCommunityModerationRun,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-waiting'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { toClassifierRunJobData } from './classifier-run-handler.mts'
import { getClassifierRunHandler } from './classifier-run-registry.mts'
import { processClassifierRun } from './process-classifier-run.mts'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

const provider = vi.mocked(fetchStructuredDecisionProvider)
const handler = getClassifierRunHandler(SLUG)
type ProviderInit = Parameters<typeof fetchStructuredDecisionProvider>[1]

const processRun = (run: Parameters<typeof toClassifierRunJobData>[1]) =>
  processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))

/** Answers every rule "yes" and keeps the question each call asked about each rule. */
function answerYes(asked: Record<string, string>[], beforeAnswer?: () => Promise<unknown>) {
  provider.mockImplementationOnce(async (_url, init: ProviderInit) => {
    asked.push(
      Object.fromEntries(
        Object.entries(readAskedQuestions(init)).map(([id, { question }]) => [
          id,
          question.includes('clearly fit') ? 'fits' : 'breaks',
        ]),
      ),
    )
    await beforeAnswer?.()
    return answerCommunityQuestions(init, { probability: 0.97 })
  })
}

async function waitingFixture(action: CommunityAutomodAction, ruleTexts = ['Gardening posts']) {
  return createCommunityModerationFixture({ waiting: true, automodAction: action, ruleTexts })
}

const changeAction = (
  fixture: CommunityModerationFixture,
  automod_action: CommunityAutomodAction,
  index = 0,
) => updateCommunityAgentPrompt(fixture.creator, fixture.prompts[index]!, { automod_action })

async function expectStillWaiting(fixture: CommunityModerationFixture) {
  expect(await getCommunityPostReviewStatus(fixture.community.id, fixture.postId)).toMatchObject({
    approved_at: null,
    unpublished_at: null,
  })
  expect(await getCommunityPostReviewAutomodState(fixture.postId)).toMatchObject({
    automod_action: null,
  })
}

describe('C8 community moderation: the question follows the rule action (real PG, mocked provider)', () => {
  let restoreSpendCap: (() => void) | undefined
  beforeAll(async () => {
    await spendCapConfig.waitForInitialization()
    restoreSpendCap = overrideDynamicConfigFieldsForTest(spendCapConfig, { enabled: false })
  })
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    provider.mockReset()
  })
  afterAll(() => restoreSpendCap?.())

  it.each([
    ['approve', 'unpublish', 'fits', 'breaks'],
    ['approve', 'hold', 'fits', 'breaks'],
    ['unpublish', 'approve', 'breaks', 'fits'],
    ['hold', 'approve', 'breaks', 'fits'],
  ] as const)(
    'drops a %s answer when the rule changes to %s during the provider call',
    async (before, after, firstQuestion, secondQuestion) => {
      const fixture = await waitingFixture(before)
      const ruleId = fixture.prompts[0]!.id
      const asked: Record<string, string>[] = []
      const run = await reserveWaitingCommunityModerationRun(fixture)
      answerYes(asked, () => changeAction(fixture, after))

      await expect(processRun(run)).resolves.not.toEqual({ kind: 'completed' })
      await expectStillWaiting(fixture)

      const next = await handler.reserve(fixture.subject)
      if (next.kind !== 'reserved') throw new Error('the new question was not reserved')
      answerYes(asked)
      await processRun(next.run)
      expect(asked).toEqual([{ [ruleId]: firstQuestion }, { [ruleId]: secondQuestion }])
    },
  )

  it.each([
    ['approve', 'unpublish'],
    ['approve', 'hold'],
    ['hold', 'approve'],
    ['unpublish', 'approve'],
  ] as const)(
    'never acts on a %s match from an earlier page once the rule changes to %s',
    async (before, after) => {
      await communityAgentPromptsConfig.waitForInitialization()
      onTestFinished(
        overrideDynamicConfigFieldsForTest(communityAgentPromptsConfig, {
          moderation_page_size: 1,
        }),
      )
      const fixture = await waitingFixture('record_only', ['Gardening posts', 'Other posts'])
      const { items } = await getActiveCommunityAgentPromptPage(fixture.community.id, null, 1)
      const first = fixture.prompts.findIndex(rule => rule.id === items[0]!.id)
      await changeAction(fixture, before, first)
      const asked: Record<string, string>[] = []
      const run = await reserveWaitingCommunityModerationRun(fixture)
      answerYes(asked)
      await processRun(run)

      await changeAction(fixture, after, first)
      const second = await handler.reserve(fixture.subject)
      if (second.kind !== 'reserved') throw new Error('the final page was not reserved')
      answerYes(asked)
      await expect(processRun(second.run)).resolves.toEqual({ kind: 'completed' })

      await expectStillWaiting(fixture)
    },
  )

  it('asks again, and replaces the stored answer, when an edit returns after the question changed', async () => {
    const fixture = await waitingFixture('hold')
    const ruleId = fixture.prompts[0]!.id
    const asked: Record<string, string>[] = []
    answerYes(asked)
    await processRun(await reserveWaitingCommunityModerationRun(fixture))

    await changeAction(fixture, 'approve')
    await expect(requestTestCommunityModerationRun(fixture.postId, 'edit')).resolves.toBe(true)
    const next = await handler.reserve(fixture.subject)
    if (next.kind !== 'reserved') throw new Error('the new question was not reserved')
    provider.mockImplementationOnce(async (_url, init: ProviderInit) =>
      answerCommunityQuestions(init, { probability: 0.01 }),
    )
    await processRun(next.run)

    expect(await readCommunityModerationProjection(fixture.postId)).toMatchObject([
      { prompt_id: ruleId, is_flagged: false },
    ])
    await expect(readReplacedCommunityModerationQuestions(fixture.postId)).resolves.toEqual([
      { rule_question: 'breaks', is_flagged: true },
    ])
    await expectStillWaiting(fixture)
  })
})
