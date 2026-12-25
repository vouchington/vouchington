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
import { approvePublication } from '@services/communities/publications/moderate'
import { requestCommunityModerationRunForPost } from '@services/communities/publications/moderation-run'
import { unpublishPost } from '@services/communities/publications/unpublish'
import { searchCommunityModerationQueue } from '@services/communities/publications/moderation-queue'
import { searchPendingPosts } from '@services/communities/publications/get'
import { communityAgentPromptsConfig } from '@services/community-agent-prompts/config'
import { getActiveCommunityAgentPromptPage } from '@services/community-agent-prompts/get-active-prompts'
import { updateCommunityAgentPrompt } from '@services/community-agent-prompts/update'
import {
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import {
  classifierRunDispatcherJobFor,
  classifierRunJobFor,
} from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  requestCommunityModerationFixtureRun,
  reserveCommunityModerationFixtureRun,
  reviseCommunityModerationFixturePost,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { setTestCommunityPostReviewPlatformOverride } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-waiting'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import {
  countTestWithdrawalModeratorActions,
  readTestCommunityPostReviewHistory,
} from '@voucha/test-helpers/entities/community-automod-effects'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { toClassifierRunJobData } from './classifier-run-handler.mts'
import { getClassifierRunHandler } from './classifier-run-registry.mts'
import { processClassifierRun, processClassifierRunDispatcher } from './process-classifier-run.mts'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

const provider = vi.mocked(fetchStructuredDecisionProvider)
const handler = getClassifierRunHandler(SLUG)

const processRun = (run: Parameters<typeof toClassifierRunJobData>[1]) =>
  processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))

function flagAll(fixture: CommunityModerationFixture, during?: () => Promise<unknown>) {
  provider.mockImplementation(async (_url, init) => {
    await during?.()
    return answerCommunityQuestions(init, {
      flagged: new Set(fixture.prompts.map(prompt => prompt.id)),
    })
  })
}

const statusOf = ({ community, postId }: CommunityModerationFixture) =>
  getCommunityPostReviewStatus(community.id, postId)

/** A post the classifier has just held, with the run that held it. */
async function heldFixture() {
  const fixture = await createCommunityModerationFixture({ automodAction: 'hold' })
  flagAll(fixture)
  const run = await reserveCommunityModerationFixtureRun(fixture)
  await processRun(run)
  return { fixture, run }
}

describe('processClassifierRun holding a community post (real PG, mocked provider)', () => {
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

  it('shows the held post in both approval queues with its rule', async () => {
    const { fixture } = await heldFixture()
    const state = await getCommunityPostReviewAutomodState(fixture.postId)
    const rule = fixture.prompts.find(
      prompt => prompt.id === state?.automod_community_agent_prompt_id,
    )!
    const hold = { rule_id: rule.id, rule_text: rule.prompt }

    const pending = await searchPendingPosts(fixture.community.id)
    expect(pending.results).toMatchObject([{ id: fixture.postId, automod_hold: hold }])
    const queue = await searchCommunityModerationQueue(fixture.community.id, {
      source: 'community_review',
    })
    expect(queue.entries).toMatchObject([{ entity_id: fixture.postId, automod_hold: hold }])
  })

  it('publishes on approval without a second classification, rearm or hold', async () => {
    const { fixture, run } = await heldFixture()

    await approvePublication(fixture.creator, fixture.community.id, fixture.postId, {
      reviewVersion: await getTestPostReviewVersion(fixture.postId),
    })

    await expect(processRun(run)).resolves.toEqual({ kind: 'replay' })
    await expect(requestCommunityModerationRunForPost(fixture.postId)).resolves.toBe(false)
    await requestCommunityModerationFixtureRun(fixture)
    await expect(handler.reserve(fixture.subject)).resolves.toEqual({ kind: 'stale' })
    await processClassifierRunDispatcher(classifierRunDispatcherJobFor(fixture.postId, SLUG))
    expect(provider).toHaveBeenCalledOnce()
    expect(await statusOf(fixture)).toMatchObject({
      approved_at: expect.any(Date),
      unpublished_at: null,
    })
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(1)
  })

  it('classifies and can hold again once an approved post is edited', async () => {
    const { fixture } = await heldFixture()
    await approvePublication(fixture.creator, fixture.community.id, fixture.postId, {
      reviewVersion: await getTestPostReviewVersion(fixture.postId),
    })
    await reviseCommunityModerationFixturePost(fixture, 'Different text under the same rules.')

    await expect(requestCommunityModerationRunForPost(fixture.postId)).resolves.toBe(true)
    const next = await handler.reserve(fixture.subject)
    if (next.kind !== 'reserved') throw new Error('edited content was not reserved')
    await processRun(next.run)

    expect(provider).toHaveBeenCalledTimes(2)
    expect(await statusOf(fixture)).toMatchObject({ approved_at: null })
  })

  it('stays removed when a moderator rejects the held post', async () => {
    const { fixture, run } = await heldFixture()

    await rejectTestCommunityPost(fixture.creator, fixture.community.id, fixture.postId)
    await expect(processRun(run)).resolves.toEqual({ kind: 'replay' })

    expect(await statusOf(fixture)).toMatchObject({ unpublished_by_id: fixture.creator.id })
    expect((await searchPendingPosts(fixture.community.id)).results).toEqual([])
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(1)
  })

  it('records one hold when the same result is replayed', async () => {
    const { fixture, run } = await heldFixture()

    await expect(processRun(run)).resolves.toEqual({ kind: 'replay' })

    expect(await readTestCommunityPostReviewHistory(fixture.postId)).toHaveLength(1)
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(1)
    expect(provider).toHaveBeenCalledOnce()
  })

  it.each([
    [
      'edited',
      (fixture: CommunityModerationFixture) =>
        reviseCommunityModerationFixturePost(fixture, 'Edited while the provider was answering.'),
    ],
    [
      'removed by a moderator',
      (fixture: CommunityModerationFixture) =>
        unpublishPost(fixture.creator, fixture.community.id, fixture.postId),
    ],
    [
      'put under platform override',
      (fixture: CommunityModerationFixture) =>
        setTestCommunityPostReviewPlatformOverride(fixture.postId, fixture.creator.id),
    ],
  ])('does not hold a post %s during the run', async (_label, during) => {
    const fixture = await createCommunityModerationFixture({ automodAction: 'hold' })
    flagAll(fixture, () => during(fixture))

    await processRun(await reserveCommunityModerationFixtureRun(fixture))

    expect((await getCommunityPostReviewAutomodState(fixture.postId))?.automod_action).toBeNull()
    expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(0)
  })

  it.each([
    ['hold', 'unpublish'],
    ['unpublish', 'hold'],
  ] as const)(
    'removes over holding when the first page says %s and the last says %s',
    async (first, last) => {
      await communityAgentPromptsConfig.waitForInitialization()
      onTestFinished(
        overrideDynamicConfigFieldsForTest(communityAgentPromptsConfig, {
          moderation_page_size: 1,
        }),
      )
      const fixture = await createCommunityModerationFixture()
      const [page] = (await getActiveCommunityAgentPromptPage(fixture.community.id, null, 1)).items
      const other = fixture.prompts.find(prompt => prompt.id !== page!.id)!
      await updateCommunityAgentPrompt(fixture.creator, page!, { automod_action: first })
      await updateCommunityAgentPrompt(fixture.creator, other, { automod_action: last })
      flagAll(fixture)

      await processRun(await reserveCommunityModerationFixtureRun(fixture))
      const second = await handler.reserve(fixture.subject)
      if (second.kind !== 'reserved') throw new Error('final moderation page was not reserved')
      await processRun(second.run)

      expect(await statusOf(fixture)).toMatchObject({ unpublished_at: expect.any(Date) })
      expect((await getCommunityPostReviewAutomodState(fixture.postId))?.automod_action).toBe(
        'unpublish',
      )
    },
  )
})
