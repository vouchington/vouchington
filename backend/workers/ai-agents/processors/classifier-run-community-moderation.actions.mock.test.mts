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
import { sponsorCommunityModerationFixture } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-sponsorship'
import { spendCapConfig } from '@services/ai-usage'
import { communityAgentPromptsConfig } from '@services/community-agent-prompts/config'
import { updateCommunityAgentPrompt } from '@services/community-agent-prompts/update'
import { getActiveCommunityAgentPromptPage } from '@services/community-agent-prompts/get-active-prompts'
import { getModerationSystemUserId } from '@services/users/system-users'
import {
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
  insertTestAgentModeration,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import {
  classifierRunDispatcherJobFor,
  classifierRunJobFor,
} from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  editTestCommunityRule,
  readCommunityModerationProjection,
  requestCommunityModerationFixtureRun,
  reserveCommunityModerationFixtureRun,
  setTestCommunityAutomodAction,
  setTestCommunityPostReviewPlatformOverride,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import {
  getClassifierRunFacts,
  getClassifierRunRequestFacts,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { toClassifierRunJobData } from './classifier-run-handler.mts'
import { getClassifierRunHandler } from './classifier-run-registry.mts'
import { processClassifierRun, processClassifierRunDispatcher } from './process-classifier-run.mts'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

const provider = vi.mocked(fetchStructuredDecisionProvider)
const handler = getClassifierRunHandler(SLUG)
type AnswerOptions = NonNullable<Parameters<typeof answerCommunityQuestions>[1]>

const processRun = (run: Parameters<typeof toClassifierRunJobData>[1]) =>
  processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))

/** A published post and the first rule to flag. */
async function flaggedFixture(action: 'record_only' | 'review_queue' | 'unpublish') {
  const fixture = await createCommunityModerationFixture({ automodAction: action })
  const flaggedId = fixture.prompts[0]!.id
  return { fixture, flaggedId }
}

function answerWith(options: AnswerOptions) {
  provider.mockImplementation(async (_url, init) => answerCommunityQuestions(init, options))
}

const restorePost = ({ community, postId }: Parameters<typeof stateOf>[0]) =>
  updateTestCommunityPostReviewState({
    communityId: community.id,
    postId,
    approvedAt: new Date(),
    unpublishedAt: null,
  })

const stateOf = async (fixture: { postId: string; community: { id: string } }) => ({
  review: await getCommunityPostReviewStatus(fixture.community.id, fixture.postId),
  flag: await getCommunityPostReviewAutomodState(fixture.postId),
})

describe('C8 community actions applied in the completion transaction (real PG, mocked provider)', () => {
  let restoreSpendCap: (() => void) | undefined
  beforeAll(async () => {
    await spendCapConfig.waitForInitialization()
    restoreSpendCap = overrideDynamicConfigFieldsForTest(spendCapConfig, { enabled: false })
  })
  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'test-provider-key')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    provider.mockReset()
  })
  afterAll(() => restoreSpendCap?.())

  it('records the flag and does nothing else under record_only', async () => {
    const { fixture, flaggedId } = await flaggedFixture('record_only')
    answerWith({ flagged: new Set([flaggedId]) })

    await processRun(await reserveCommunityModerationFixtureRun(fixture))

    const projection = await readCommunityModerationProjection(fixture.postId)
    expect(projection.filter(row => row.is_flagged).map(row => row.prompt_id)).toEqual([flaggedId])
    const { review, flag } = await stateOf(fixture)
    expect(review).toMatchObject({ unpublished_at: null })
    expect(flag).toMatchObject({ automod_action: null })
  })

  it('flags the review for the run digest under review_queue and keeps the post published', async () => {
    const { fixture, flaggedId } = await flaggedFixture('review_queue')
    answerWith({ flagged: new Set([flaggedId]) })

    await processRun(await reserveCommunityModerationFixtureRun(fixture))

    const { review, flag } = await stateOf(fixture)
    expect(review).toMatchObject({ approved_at: expect.any(Date), unpublished_at: null })
    expect(flag?.automod_action).toBe('review_queue')
    expect(flag?.automod_flagged_content_sha256?.equals(fixture.inputSha256)).toBe(true)
  })

  it('keeps a paid verdict when the slot is released and dispatch repeats during the call', async () => {
    const { fixture, flaggedId } = await flaggedFixture('review_queue')
    const release = await sponsorCommunityModerationFixture(fixture)
    const run = await reserveCommunityModerationFixtureRun(fixture)
    provider.mockImplementationOnce(async (_url, init) => {
      expect(await release()).toBe('ok')
      expect(await handler.reserve(fixture.subject)).toEqual({ kind: 'no-work' })
      return answerCommunityQuestions(init, { flagged: new Set([flaggedId]) })
    })

    expect(await processRun(run)).toEqual({ kind: 'completed' })
    expect((await stateOf(fixture)).flag?.automod_action).toBe('review_queue')
    expect(provider).toHaveBeenCalledOnce()
  })

  it.each(['review_queue', 'unpublish'] as const)(
    'applies the winning rule against %s even with a soft-deleted moderation',
    async action => {
      const { fixture } = await flaggedFixture(action)
      const { creator, prompts, postId, inputSha256 } = fixture
      const rule = prompts[1]!
      await insertTestAgentModeration({
        postId,
        promptId: rule.id,
        agentId: rule.agent_id,
        inputSha256,
        flagged: true,
        deletedAt: new Date(),
      })
      await updateCommunityAgentPrompt(creator, rule, { automod_action: 'unpublish' })
      const ids = prompts.map(prompt => prompt.id)
      answerWith({ flagged: new Set(ids) })
      await processRun(await reserveCommunityModerationFixtureRun(fixture))

      const { review, flag } = await stateOf(fixture)
      expect(review?.unpublished_at).toEqual(expect.any(Date))
      expect(review?.unpublished_by_id).toBe(await getModerationSystemUserId())
      const winner = action === 'unpublish' ? ids.toSorted()[0] : rule.id
      expect(flag).toMatchObject({
        automod_action: 'unpublish',
        automod_community_agent_prompt_id: winner,
      })
    },
  )

  it.each(['review_queue', 'unpublish'] as const)(
    'takes no %s action when no prompt flags the post',
    async action => {
      const fixture = await createCommunityModerationFixture({ automodAction: action })
      answerWith({})

      await processRun(await reserveCommunityModerationFixtureRun(fixture))

      const { review, flag } = await stateOf(fixture)
      expect(review).toMatchObject({ unpublished_at: null })
      expect(flag).toMatchObject({ automod_action: null })
      expect(await readCommunityModerationProjection(fixture.postId)).toHaveLength(2)
    },
  )

  it.each([
    ['partial', (_flaggedId: string, others: string[]) => ({ omit: new Set(others) })],
    ['mismatched', (flaggedId: string) => ({ extraIds: [`${flaggedId.slice(0, -1)}0`] })],
  ])('takes no action and projects nothing on a %s decision', async (_label, options) => {
    const { fixture, flaggedId } = await flaggedFixture('unpublish')
    const others = fixture.prompts.slice(1).map(prompt => prompt.id)
    answerWith({ flagged: new Set([flaggedId]), ...options(flaggedId, others) })

    const outcome = await processRun(await reserveCommunityModerationFixtureRun(fixture))
      .then(result => result.kind)
      .catch(() => 'threw')

    expect(outcome).not.toBe('completed')
    expect((await getClassifierRunFacts(fixture.postId))[0]?.completed_at).toBeNull()
    expect(await readCommunityModerationProjection(fixture.postId)).toEqual([])
    const { review, flag } = await stateOf(fixture)
    expect(review).toMatchObject({ unpublished_at: null })
    expect(flag).toMatchObject({ automod_action: null })
  })

  it('leaves a post under platform override published while still recording the projection', async () => {
    const { fixture, flaggedId } = await flaggedFixture('unpublish')
    await setTestCommunityPostReviewPlatformOverride(fixture.postId, fixture.creator.id)
    answerWith({ flagged: new Set([flaggedId]) })

    await processRun(await reserveCommunityModerationFixtureRun(fixture))

    const { review, flag } = await stateOf(fixture)
    expect(review).toMatchObject({ unpublished_at: null })
    expect(flag).toMatchObject({ automod_action: null })
    expect(
      (await readCommunityModerationProjection(fixture.postId)).filter(row => row.is_flagged),
    ).toHaveLength(1)
  })

  it('resolves the earlier match at completion even when its action changes between pages', async () => {
    await communityAgentPromptsConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(communityAgentPromptsConfig, { moderation_page_size: 1 }),
    )
    const { fixture } = await flaggedFixture('review_queue')
    const firstPage = await getActiveCommunityAgentPromptPage(fixture.community.id, null, 1)
    answerWith({ flagged: new Set(fixture.prompts.map(rule => rule.id)) })
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    expect((await stateOf(fixture)).review).toMatchObject({ unpublished_at: null })

    await updateCommunityAgentPrompt(fixture.creator, firstPage.items[0]!, {
      automod_action: 'unpublish',
    })
    const second = await handler.reserve(fixture.subject)
    if (second.kind !== 'reserved') throw new Error('final moderation page was not reserved')
    await processRun(second.run)
    expect(provider).toHaveBeenCalledTimes(2)
    expect((await stateOf(fixture)).review).toMatchObject({
      unpublished_at: expect.any(Date),
    })
  })

  it('does not bill again or act when the community action changes after the run completed', async () => {
    const { fixture, flaggedId } = await flaggedFixture('record_only')
    answerWith({ flagged: new Set([flaggedId]) })
    const run = await reserveCommunityModerationFixtureRun(fixture)
    await processRun(run)

    await setTestCommunityAutomodAction(fixture.community.id, 'unpublish')
    await requestCommunityModerationFixtureRun(fixture)
    await expect(handler.reserve(fixture.subject)).resolves.toEqual({ kind: 'no-work' })

    expect(provider).toHaveBeenCalledOnce()
    expect((await stateOf(fixture)).review).toMatchObject({ unpublished_at: null })
  })

  it('never re-applies a completed run to a post a moderator restored', async () => {
    const { fixture, flaggedId } = await flaggedFixture('unpublish')
    answerWith({ flagged: new Set([flaggedId]) })
    const run = await reserveCommunityModerationFixtureRun(fixture)
    await processRun(run)
    await restorePost(fixture)

    await expect(processRun(run)).resolves.toEqual({ kind: 'replay' })
    await requestCommunityModerationFixtureRun(fixture)
    await expect(handler.reserve(fixture.subject)).resolves.toEqual({ kind: 'no-work' })

    expect(provider).toHaveBeenCalledOnce()
    expect((await stateOf(fixture)).review).toMatchObject({ unpublished_at: null })
  })

  it('ignores a stale dispatcher after a completed traversal until an explicit request rearms it', async () => {
    const { fixture, flaggedId } = await flaggedFixture('unpublish')
    answerWith({ flagged: new Set([flaggedId]) })
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    await restorePost(fixture)
    await editTestCommunityRule(flaggedId, 'Changed rule after completion')

    const dispatch = () =>
      processClassifierRunDispatcher(classifierRunDispatcherJobFor(fixture.postId, SLUG))
    await expect(dispatch()).resolves.toEqual({ kind: 'not-ready' })
    expect(await getClassifierRunFacts(fixture.postId, SLUG)).toHaveLength(1)
    expect(provider).toHaveBeenCalledOnce()
    expect((await stateOf(fixture)).review).toMatchObject({ unpublished_at: null })
    const [settled] = await getClassifierRunRequestFacts(fixture.postId, SLUG)
    expect(settled?.run_settled_at).not.toBeNull()

    await requestCommunityModerationFixtureRun(fixture)
    const next = await handler.reserve(fixture.subject)
    expect(next.kind).toBe('reserved')
    if (next.kind !== 'reserved') throw new Error('rearmed request did not reserve its new page')
    answerWith({ flagged: new Set() })
    await processRun(next.run)
    expect(provider).toHaveBeenCalledTimes(2)
    expect((await stateOf(fixture)).review).toMatchObject({ unpublished_at: null })
  })
})
