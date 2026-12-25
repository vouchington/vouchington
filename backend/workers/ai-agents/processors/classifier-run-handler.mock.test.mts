import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import { approvePublication } from '@services/communities/publications/moderate'
import {
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
  getTestPostReviewVersion,
  insertTestCommunityBan,
  insertTestCommunityRestriction,
  insertTestUrlDirect,
  suspendTestUser,
} from '@voucha/test-helpers'
import { reserveClassifierRun } from '@services/classifier-runs'
import { createCommunityModerationRunAdapter } from '@services/community-agent-prompts'
import { classifierRunJobFor } from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  reviseCommunityModerationFixturePost,
  setTestCommunityAutomodAction,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import {
  requestTestCommunityModerationRun,
  setTestCommunityPostReviewPlatformOverride,
  reserveWaitingCommunityModerationRun,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-waiting'
import { readTestCommunityPostReviewHistory } from '@voucha/test-helpers/entities/community-automod-effects'
import { setTestPostUrlId } from '@voucha/test-helpers/entities/link-posts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { toClassifierRunJobData } from './classifier-run-handler.mts'
import { processClassifierRun } from './process-classifier-run.mts'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

const provider = vi.mocked(fetchStructuredDecisionProvider)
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

async function runPending(fixture: CommunityModerationFixture, flagged: Set<string>) {
  const pending = await reserveClassifierRun(createCommunityModerationRunAdapter(), fixture.subject)
  if (pending.kind !== 'reserved') return
  provider.mockImplementation(async (_url, init) => answerCommunityQuestions(init, { flagged }))
  await processRun(pending.run)
}

const approvalsBy = async (fixture: CommunityModerationFixture) =>
  (await readTestCommunityPostReviewHistory(fixture.postId)).filter(row => row.action === 'approve')

describe('what never lets automod decide a waiting post (real PG, mocked provider)', () => {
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
      () =>
        rejectTestCommunityPost(fixture.creator, fixture.community.id, fixture.postId, 'Off topic'),
      ids,
    )

    await processRun(run)

    expect(await stateOf(fixture)).toMatchObject({ review: { approved_at: null } })
    expect(await approvalsBy(fixture)).toEqual([])
  })

  it.each(['before', 'during'] as const)(
    'never removes a post a moderator approved %s the check',
    async when => {
      const { fixture, ids } = await waitingFixture('unpublish')
      await expect(requestTestCommunityModerationRun(fixture.postId)).resolves.toBe(true)
      const reviewVersion = await getTestPostReviewVersion(fixture.postId)
      const approve = () =>
        approvePublication(fixture.creator, fixture.community.id, fixture.postId, {
          reviewVersion,
        })
      if (when === 'before') await approve()
      else answerAfter(approve, ids)

      // Everything still pending runs to completion, as the sweep would run it.
      await runPending(fixture, ids)
      await runPending(fixture, ids)

      expect((await stateOf(fixture)).review).toMatchObject({
        approved_at: expect.any(Date),
        unpublished_at: null,
      })
    },
  )
})
