import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import { createCommunityPostReview } from '@services/communities/publications/add'
import { approvePublication } from '@services/communities/publications/moderate'
import { requestCommunityModerationRunForPost } from '@services/communities/publications/moderation-run'
import { unpublishPost } from '@services/communities/publications/unpublish'
import {
  getCommunityPostReviewAutomodState,
  createTestUser,
  getCommunityPostReviewStatus,
  getPostContentSha256Hex,
  getTestPostReviewVersion,
  getPostReviewedContentSha256Hex,
  insertTestPost,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import { classifierRunJobFor } from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  reserveCommunityModerationFixtureRun,
  reviseCommunityModerationFixturePost,
  setTestCommunityAutomodAction,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import {
  countTestWithdrawalModeratorActions,
  readTestAutomodReinstate,
  readTestCommunityPostReviewHistory,
  reinstateTestRemovedPost,
  retireTestPostClassifierRuns,
  turnOffTestCommunityClassifiers,
} from '@voucha/test-helpers/entities/community-automod-effects'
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

const processRun = (run: Parameters<typeof toClassifierRunJobData>[1]) =>
  processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))

function flagAll(fixture: CommunityModerationFixture) {
  provider.mockImplementation(async (_url, init) =>
    answerCommunityQuestions(init, {
      flagged: new Set(fixture.prompts.map(prompt => prompt.id)),
    }),
  )
}

const statusOf = ({ community, postId }: CommunityModerationFixture) =>
  getCommunityPostReviewStatus(community.id, postId)

describe('community automod after a moderator approval (real PG, mocked provider)', () => {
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

  async function waitingFixture(automodAction: 'hold' | 'unpublish') {
    const fixture = await createCommunityModerationFixture({ automodAction })
    await updateTestCommunityPostReviewState({
      communityId: fixture.community.id,
      postId: fixture.postId,
      approvedAt: null,
    })
    flagAll(fixture)
    return fixture
  }

  const approve = async ({ creator, community, postId }: CommunityModerationFixture) =>
    approvePublication(creator, community.id, postId, {
      reviewVersion: await getTestPostReviewVersion(postId),
    })

  async function classify({ subject }: Pick<CommunityModerationFixture, 'subject'>) {
    const reserved = await handler.reserve(subject)
    if (reserved.kind !== 'reserved') throw new Error('approved content was not reserved')
    await processRun(reserved.run)
  }

  /** No run is left to reserve: a person's decision on the content needs no classification. */
  const expectNothingToClassify = async ({ subject }: CommunityModerationFixture) =>
    expect((await handler.reserve(subject)).kind).not.toBe('reserved')

  it.each(['hold', 'unpublish'] as const)(
    'asks nothing about text a moderator approved, and applies %s to the next edit',
    async action => {
      const fixture = await waitingFixture(action)

      await approve(fixture)
      await expectNothingToClassify(fixture)
      await expect(requestCommunityModerationRunForPost(fixture.postId)).resolves.toBe(false)

      expect(provider).not.toHaveBeenCalled()
      expect(await statusOf(fixture)).toMatchObject({
        approved_at: expect.any(Date),
        unpublished_at: null,
      })

      await reviseCommunityModerationFixturePost(fixture, 'Edited after the moderator approved it.')
      await expect(requestCommunityModerationRunForPost(fixture.postId, 'edit')).resolves.toBe(true)
      await classify(fixture)

      expect(await statusOf(fixture)).toMatchObject(
        action === 'hold' ? { approved_at: null } : { unpublished_at: expect.any(Date) },
      )
      expect(
        await countTestWithdrawalModeratorActions(
          fixture.postId,
          action === 'hold' ? 'hold' : 'remove',
        ),
      ).toBe(1)
    },
  )

  it('keeps an edit a moderator approved after a hold published', async () => {
    const fixture = await createCommunityModerationFixture({ automodAction: 'hold' })
    flagAll(fixture)
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    await reviseCommunityModerationFixturePost(fixture, 'Edited while waiting for approval.')

    await approve(fixture)
    await expectNothingToClassify(fixture)

    expect(provider).toHaveBeenCalledOnce()
    expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(1)
  })

  it('holds a post that was approved automatically', async () => {
    const fixture = await createCommunityModerationFixture({ automodAction: 'hold' })
    const postId = await insertTestPost({
      title: `Automatically approved ${randomUUID()}`,
      slug: `auto-approved-${randomUUID()}`,
      createdById: fixture.creator.id,
      markdown: 'Published without a moderator.',
      communityId: fixture.community.id,
      clearanceStatus: 'approved',
    })
    const added = { ...fixture, postId, subject: { postId, rssFeedItemId: null } }
    await reviseCommunityModerationFixturePost(added, 'Published without a moderator decision.')
    await createCommunityPostReview(fixture.creator, postId, fixture.community.id)
    flagAll(fixture)

    await classify(added)

    expect(await statusOf(added)).toMatchObject({ approved_at: null })
    expect(await countTestWithdrawalModeratorActions(postId, 'hold')).toBe(1)
  })

  it('keeps a post reinstated from automod feedback published on the same text', async () => {
    const fixture = await createCommunityModerationFixture({ automodAction: 'unpublish' })
    // Feedback reinstates only when no other rule's flag is still active, so one rule matches.
    provider.mockImplementation(async (_url, init) =>
      answerCommunityQuestions(init, { flagged: new Set([fixture.prompts[0]!.id]) }),
    )
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    await reinstateTestRemovedPost(fixture.community.id, fixture.creator.id)

    await requestCommunityModerationRunForPost(fixture.postId, 'edit')

    expect(await statusOf(fixture)).toMatchObject({ unpublished_at: null })
  })

  it('records the text platform staff approved, and asks nothing about it', async () => {
    const fixture = await waitingFixture('hold')
    const staff = await createTestUser({ extraRoles: ['moderator'] })

    await approve({ ...fixture, creator: staff })
    await expectNothingToClassify(fixture)

    expect(await getPostReviewedContentSha256Hex(fixture.postId)).toBe(
      await getPostContentSha256Hex(fixture.postId),
    )
    expect(provider).not.toHaveBeenCalled()
    expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
  })

  it('does not let automod feedback reverse a removal a person made', async () => {
    const fixture = await createCommunityModerationFixture({ automodAction: 'unpublish' })
    provider.mockImplementation(async (_url, init) =>
      answerCommunityQuestions(init, { flagged: new Set([fixture.prompts[0]!.id]) }),
    )
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    const { community, creator, postId } = fixture
    const reinstate = await readTestAutomodReinstate(community.id, creator.id)
    await expect(reinstate.submit()).resolves.toMatchObject({ applied_action: true })

    await unpublishPost(creator, community.id, postId)

    await expect(reinstate.applyAsRead()).resolves.toBe(false)
    await expect(reinstate.submit()).rejects.toMatchObject({ status: 404 })
    expect(await statusOf(fixture)).toMatchObject({
      unpublished_at: expect.any(Date),
      unpublished_by_id: creator.id,
    })
  })

  /** A is held, then each later edit is approved by a moderator, or held in the case of C. */
  async function heldThenEdited(edits: readonly string[]) {
    const fixture = await createCommunityModerationFixture({ automodAction: 'hold' })
    flagAll(fixture)
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    for (const text of edits) {
      await reviseCommunityModerationFixturePost(fixture, `Edit ${text}`)
      if (text === 'C') await requestCommunityModerationRunForPost(fixture.postId)
      else await approve(fixture)
      if (text === 'C') await classify(fixture)
    }
    expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
    return fixture
  }

  it.each([
    ['approved once', ['B'], 'hold', null],
    ['held and approved twice', ['B', 'C', 'D'], 'hold', null],
    ['and the rule now removes', ['B'], 'unpublish', null],
    ['and the run is past retention', ['B'], 'hold', retireTestPostClassifierRuns],
    ['and the classifier is off', ['B'], 'hold', turnOffTestCommunityClassifiers],
  ] as const)(
    'applies the stored verdict at once when an edit returns to held text: %s',
    async (_, edits, finalAction, before) => {
      const fixture = await heldThenEdited(edits)
      const paidCalls = provider.mock.calls.length
      await setTestCommunityAutomodAction(fixture.community.id, finalAction)
      await before?.(fixture.postId)

      await reviseCommunityModerationFixturePost(fixture, 'A post under the community rules.')
      await requestCommunityModerationRunForPost(fixture.postId, 'edit')

      const applied = {
        hold: { approved_at: null },
        unpublish: { unpublished_at: expect.any(Date) },
      }
      expect(await statusOf(fixture)).toMatchObject(applied[finalAction])
      const history = await readTestCommunityPostReviewHistory(fixture.postId)
      await requestCommunityModerationRunForPost(fixture.postId, 'edit')
      expect(await readTestCommunityPostReviewHistory(fixture.postId)).toEqual(history)
      expect(provider).toHaveBeenCalledTimes(paidCalls)
    },
  )

  it('leaves unchanged text alone when a rule starts holding, until an edit', async () => {
    const fixture = await createCommunityModerationFixture({ automodAction: 'record_only' })
    flagAll(fixture)
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    await setTestCommunityAutomodAction(fixture.community.id, 'hold')

    await requestCommunityModerationRunForPost(fixture.postId)

    expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
  })
})
