import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import { approvePublication, rejectPublication } from '@services/communities/publications/moderate'
import { updateCommunityAgentPrompt } from '@services/community-agent-prompts/update'
import { getModerationSystemUserId } from '@services/users/system-users'
import {
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
  getTestPostReviewVersion,
  insertTestCommunityBan,
  insertTestCommunityRestriction,
  insertTestUrlDirect,
  suspendTestUser,
} from '@voucha/test-helpers'
import {
  classifierRunDispatcherJobFor,
  classifierRunJobFor,
} from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  requestTestCommunityModerationRun,
  reserveWaitingCommunityModerationRun,
  reviseCommunityModerationFixturePost,
  setTestCommunityAutomodAction,
  setTestCommunityPostReviewPlatformOverride,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import {
  readTestCommunityPostReviewHistory,
  readTestRecentAutomodActions,
  submitTestAutomodReinstate,
} from '@voucha/test-helpers/entities/community-automod-effects'
import { setTestPostUrlId } from '@voucha/test-helpers/entities/link-posts'
import { getModeratorActionRowsForTest } from '@voucha/test-helpers/sql-moderation'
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
type Action = 'record_only' | 'approve' | 'hold' | 'unpublish'

const processRun = (run: Parameters<typeof toClassifierRunJobData>[1]) =>
  processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))

function answerWith(options: AnswerOptions) {
  provider.mockImplementation(async (_url, init) => answerCommunityQuestions(init, options))
}

/** Runs `during` while the model is being asked, then flags `flagged`. */
function answerAfter(during: () => Promise<unknown>, flagged: Set<string>) {
  provider.mockImplementationOnce(async (_url, init) => {
    await during()
    return answerCommunityQuestions(init, { flagged })
  })
}

async function waitingFixture(
  action: Action,
  options: { clearanceStatus?: 'pending' | 'rejected'; linkUrlId?: string } = {},
) {
  const fixture = await createCommunityModerationFixture({
    automodAction: action,
    waiting: true,
    ...options,
  })
  return { fixture, ids: new Set([fixture.prompts[0]!.id]) }
}

const stateOf = async (fixture: CommunityModerationFixture) => ({
  review: await getCommunityPostReviewStatus(fixture.community.id, fixture.postId),
  flag: await getCommunityPostReviewAutomodState(fixture.postId),
})

const untouched = { review: { approved_at: null, unpublished_at: null } }

async function classify(fixture: CommunityModerationFixture, flagged: Set<string>) {
  answerWith({ flagged })
  await processRun(await reserveWaitingCommunityModerationRun(fixture))
}

const approvalsBy = async (fixture: CommunityModerationFixture) =>
  (await readTestCommunityPostReviewHistory(fixture.postId)).filter(row => row.action === 'approve')

describe('classifying a post that waits for approval (real PG, mocked provider)', () => {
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

  it('approves under an approve rule, as automod, with one paid call', async () => {
    const { fixture, ids } = await waitingFixture('approve')

    await classify(fixture, ids)

    const system = await getModerationSystemUserId()
    const { review, flag } = await stateOf(fixture)
    expect(review?.approved_at).toEqual(expect.any(Date))
    expect(flag).toMatchObject({
      automod_action: 'approve',
      automod_community_agent_prompt_id: [...ids][0],
    })
    expect(await approvalsBy(fixture)).toEqual([
      { action: 'approve', actor_user_id: system, is_platform_override: false },
    ])
    expect(
      (await getModeratorActionRowsForTest({ postId: fixture.postId })).map(row => row.action_type),
    ).toEqual(['approve'])
    await processClassifierRunDispatcher(classifierRunDispatcherJobFor(fixture.postId, SLUG))
    expect((await handler.reserve(fixture.subject)).kind).not.toBe('reserved')
    expect(provider).toHaveBeenCalledOnce()
    const actions = await readTestRecentAutomodActions(fixture.community.id)
    expect(actions).toMatchObject([
      { automod_action: 'approve', current_state: 'approved', rule_text: 'No spam' },
    ])
    await expect(
      submitTestAutomodReinstate(fixture.community.id, fixture.creator.id, actions[0]!.source_key),
    ).rejects.toMatchObject({ status: 422 })
  })

  it.each(['record_only', 'hold'] as const)(
    'leaves a post waiting when its %s rule matches',
    async action => {
      const { fixture, ids } = await waitingFixture(action)

      await classify(fixture, ids)

      expect(await stateOf(fixture)).toMatchObject({
        ...untouched,
        flag: { automod_action: null },
      })
    },
  )

  it('leaves an unmatched post waiting', async () => {
    const { fixture } = await waitingFixture('approve')

    await classify(fixture, new Set())

    expect(await stateOf(fixture)).toMatchObject(untouched)
  })

  it('removes under a remove rule, over an approve rule that also matches', async () => {
    const { fixture } = await waitingFixture('approve')
    const [first, second] = fixture.prompts
    await updateCommunityAgentPrompt(fixture.creator, second!, { automod_action: 'unpublish' })

    await classify(fixture, new Set([first!.id, second!.id]))

    const { review, flag } = await stateOf(fixture)
    expect(review).toMatchObject({ approved_at: null, unpublished_at: expect.any(Date) })
    expect(flag).toMatchObject({
      automod_action: 'unpublish',
      automod_community_agent_prompt_id: second!.id,
    })
    expect(await approvalsBy(fixture)).toEqual([])
    // Removed, it is no longer waiting: a moderator cannot reject it out of history.
    await expect(
      rejectPublication(fixture.creator, fixture.community.id, fixture.postId, 'Off topic'),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('does not approve when a hold rule also matches', async () => {
    const { fixture } = await waitingFixture('approve')
    const [first, second] = fixture.prompts
    await updateCommunityAgentPrompt(fixture.creator, second!, { automod_action: 'hold' })

    await classify(fixture, new Set([first!.id, second!.id]))

    expect(await stateOf(fixture)).toMatchObject({ ...untouched, flag: { automod_action: null } })
  })

  it.each(['approve', 'unpublish'] as const)(
    'does not %s text edited while it was being checked',
    async action => {
      const { fixture, ids } = await waitingFixture(action)
      const run = await reserveWaitingCommunityModerationRun(fixture)
      answerAfter(() => reviseCommunityModerationFixturePost(fixture, 'Unchecked text'), ids)

      await processRun(run)

      expect(await stateOf(fixture)).toMatchObject(untouched)
    },
  )

  it.each(['approve', 'unpublish'] as const)(
    'does not %s a link changed while the post was being checked',
    async action => {
      const [checked, swapped] = await Promise.all(
        ['checked', 'swapped'].map(path =>
          insertTestUrlDirect(null, `https://${crypto.randomUUID()}.example.com/${path}`),
        ),
      )
      const { fixture, ids } = await waitingFixture(action, { linkUrlId: checked!.id })
      const run = await reserveWaitingCommunityModerationRun(fixture)
      answerAfter(() => setTestPostUrlId(fixture.postId, swapped!.id), ids)

      await processRun(run)

      expect(await stateOf(fixture)).toMatchObject(untouched)
    },
  )

  it.each([
    ['partial', (others: string[]) => ({ omit: new Set(others) })],
    ['mismatched', () => ({ extraIds: [crypto.randomUUID()] })],
  ])('does not approve on a %s decision', async (_label, options) => {
    const { fixture, ids } = await waitingFixture('approve')
    const others = fixture.prompts.slice(1).map(prompt => prompt.id)
    answerWith({ flagged: ids, ...options(others) })

    await processRun(await reserveWaitingCommunityModerationRun(fixture)).catch(() => null)

    expect(await stateOf(fixture)).toMatchObject(untouched)
  })

  it('does not approve when the provider call fails', async () => {
    const { fixture } = await waitingFixture('approve')
    provider.mockRejectedValue(new Error('provider unavailable'))

    await processRun(await reserveWaitingCommunityModerationRun(fixture)).catch(() => null)

    expect(await stateOf(fixture)).toMatchObject(untouched)
  })

  it.each(['record_only', 'hold'] as const)(
    'does not approve once the rule is changed to %s during the check',
    async changed => {
      const { fixture, ids } = await waitingFixture('approve')
      const run = await reserveWaitingCommunityModerationRun(fixture)
      answerAfter(() => setTestCommunityAutomodAction(fixture.community.id, changed), ids)

      await processRun(run)

      expect(await stateOf(fixture)).toMatchObject(untouched)
    },
  )

  it.each([
    [
      'a ban',
      (fixture: CommunityModerationFixture) =>
        insertTestCommunityBan({
          communityId: fixture.community.id,
          userId: fixture.author.id,
          bannedById: fixture.creator.id,
        }),
    ],
    ['a suspension', (fixture: CommunityModerationFixture) => suspendTestUser(fixture.author.id)],
    [
      'a community restriction',
      (fixture: CommunityModerationFixture) =>
        insertTestCommunityRestriction({
          communityId: fixture.community.id,
          restrictionType: 'require_post_approval',
          activatedById: fixture.creator.id,
        }),
    ],
    [
      'a platform override',
      (fixture: CommunityModerationFixture) =>
        setTestCommunityPostReviewPlatformOverride(fixture.postId, fixture.creator.id),
    ],
  ])('does not approve against %s', async (_label, block) => {
    const { fixture, ids } = await waitingFixture('approve')
    const run = await reserveWaitingCommunityModerationRun(fixture)
    answerAfter(() => block(fixture), ids)

    await processRun(run)

    expect(await stateOf(fixture)).toMatchObject({ review: { approved_at: null } })
    expect(await approvalsBy(fixture)).toEqual([])
  })

  it('requests nothing once platform clearance rejected the post', async () => {
    const { fixture } = await waitingFixture('approve', { clearanceStatus: 'rejected' })

    await expect(requestTestCommunityModerationRun(fixture.postId)).resolves.toBe(false)
  })

  it('records an approval while clearance is pending, which publishes nothing by itself', async () => {
    const { fixture, ids } = await waitingFixture('approve', { clearanceStatus: 'pending' })

    await classify(fixture, ids)

    expect((await stateOf(fixture)).review?.approved_at).toEqual(expect.any(Date))
  })

  it('never undoes a moderator rejection made during the check', async () => {
    const { fixture, ids } = await waitingFixture('approve')
    const run = await reserveWaitingCommunityModerationRun(fixture)
    answerAfter(
      () => rejectPublication(fixture.creator, fixture.community.id, fixture.postId, 'Off topic'),
      ids,
    )

    await processRun(run)

    expect(await stateOf(fixture)).toMatchObject({ review: { approved_at: null } })
    expect(await approvalsBy(fixture)).toEqual([])
  })

  it('never removes a post a moderator approved during the check', async () => {
    const { fixture, ids } = await waitingFixture('unpublish')
    const run = await reserveWaitingCommunityModerationRun(fixture)
    const reviewVersion = await getTestPostReviewVersion(fixture.postId)
    answerAfter(
      () =>
        approvePublication(fixture.creator, fixture.community.id, fixture.postId, {
          reviewVersion,
        }),
      ids,
    )

    await processRun(run)

    expect((await stateOf(fixture)).review).toMatchObject({
      approved_at: expect.any(Date),
      unpublished_at: null,
    })
  })

  it('does not pay again when a moderator approves a checked post', async () => {
    const { fixture, ids } = await waitingFixture('record_only')
    await classify(fixture, ids)

    await approvePublication(fixture.creator, fixture.community.id, fixture.postId, {
      reviewVersion: await getTestPostReviewVersion(fixture.postId),
    })
    await processClassifierRunDispatcher(classifierRunDispatcherJobFor(fixture.postId, SLUG))
    const again = await handler.reserve(fixture.subject)
    if (again.kind === 'reserved') await processRun(again.run)

    expect(provider).toHaveBeenCalledOnce()
  })

  it('never approves from a stored match when an edit returns to checked text', async () => {
    const { fixture, ids } = await waitingFixture('record_only')
    await classify(fixture, ids)
    await setTestCommunityAutomodAction(fixture.community.id, 'approve')

    await requestTestCommunityModerationRun(fixture.postId, 'edit')

    expect(await stateOf(fixture)).toMatchObject(untouched)
  })

  it('asks again, instead of acting, when a matched rule was reworded', async () => {
    const { fixture, ids } = await waitingFixture('record_only')
    await classify(fixture, ids)
    const rule = fixture.prompts[0]!
    await updateCommunityAgentPrompt(fixture.creator, rule, {
      automod_action: 'unpublish',
      prompt: 'No advertising of any kind',
    })

    await expect(requestTestCommunityModerationRun(fixture.postId, 'edit')).resolves.toBe(true)

    expect(await stateOf(fixture)).toMatchObject(untouched)
    const next = await handler.reserve(fixture.subject)
    if (next.kind !== 'reserved') throw new Error('the reworded rule was not asked again')
    answerWith({ flagged: new Set() })
    await processRun(next.run)
    expect(await stateOf(fixture)).toMatchObject(untouched)
    expect(provider).toHaveBeenCalledTimes(2)
  })

  it('lists a removal by an edited rule in Recent actions under that rule', async () => {
    const { fixture, ids } = await waitingFixture('unpublish')
    await classify(fixture, new Set())
    await updateCommunityAgentPrompt(fixture.creator, fixture.prompts[0]!, {
      prompt: 'No posts under community rules',
    })

    await requestTestCommunityModerationRun(fixture.postId, 'edit')
    const next = await handler.reserve(fixture.subject)
    if (next.kind !== 'reserved') throw new Error('the reworded rule was not asked again')
    answerWith({ flagged: ids })
    await processRun(next.run)

    const actions = await readTestRecentAutomodActions(fixture.community.id)
    expect(actions).toMatchObject([
      {
        automod_action: 'unpublish',
        current_state: 'unpublished',
        rule_text: 'No posts under community rules',
      },
    ])
  })
})
