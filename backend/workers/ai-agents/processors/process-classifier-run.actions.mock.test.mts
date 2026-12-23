import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import { createCommunityPostReview } from '@services/communities/publications/add'
import { approvePublication } from '@services/communities/publications/moderate'
import { requestCommunityModerationRunForPost } from '@services/communities/publications/moderation-run'
import {
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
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
import { countTestWithdrawalModeratorActions } from '@voucha/test-helpers/entities/community-automod-effects'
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
    vi.stubEnv('OPENAI_API_KEY', 'test-provider-key')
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

  const approve = ({ creator, community, postId }: CommunityModerationFixture) =>
    approvePublication(creator, community.id, postId)

  async function classify({ subject }: Pick<CommunityModerationFixture, 'subject'>) {
    const reserved = await handler.reserve(subject)
    if (reserved.kind !== 'reserved') throw new Error('approved content was not reserved')
    await processRun(reserved.run)
  }

  it('keeps a post a moderator approved published, until an edit is held', async () => {
    const fixture = await waitingFixture('hold')

    await approve(fixture)
    await classify(fixture)

    expect(provider).toHaveBeenCalledOnce()
    expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
    expect((await getCommunityPostReviewAutomodState(fixture.postId))?.automod_action).toBeNull()
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(0)

    await reviseCommunityModerationFixturePost(fixture, 'Edited after the moderator approved it.')
    await expect(requestCommunityModerationRunForPost(fixture.postId)).resolves.toBe(true)
    await classify(fixture)

    expect(await statusOf(fixture)).toMatchObject({ approved_at: null })
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(1)
  })

  it('keeps an edit a moderator approved after a hold published', async () => {
    const fixture = await createCommunityModerationFixture({ automodAction: 'hold' })
    flagAll(fixture)
    await processRun(await reserveCommunityModerationFixtureRun(fixture))
    await reviseCommunityModerationFixturePost(fixture, 'Edited while waiting for approval.')

    await approve(fixture)
    await classify(fixture)

    expect(provider).toHaveBeenCalledTimes(2)
    expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
    expect(await countTestWithdrawalModeratorActions(fixture.postId, 'hold')).toBe(1)
  })

  it('still removes a post a moderator approved', async () => {
    const fixture = await waitingFixture('unpublish')

    await approve(fixture)
    await classify(fixture)

    expect(await statusOf(fixture)).toMatchObject({ unpublished_at: expect.any(Date) })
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
    await createCommunityPostReview(fixture.creator.id, postId, fixture.community.id)
    flagAll(fixture)

    await classify(added)

    expect(await statusOf(added)).toMatchObject({ approved_at: null })
    expect(await countTestWithdrawalModeratorActions(postId, 'hold')).toBe(1)
  })

  it.each([
    ['approved once', ['B'], 'hold'],
    ['held and approved twice', ['B', 'C', 'D'], 'hold'],
    ['approved once and the rule now removes', ['B'], 'unpublish'],
  ] as const)(
    'applies the stored verdict when an edit returns to held text: %s',
    async (_, edits, finalAction) => {
      const fixture = await createCommunityModerationFixture({ automodAction: 'hold' })
      flagAll(fixture)
      await processRun(await reserveCommunityModerationFixtureRun(fixture))
      const original = 'A post under the community rules.'

      for (const text of edits) {
        await reviseCommunityModerationFixturePost(fixture, `Edit ${text}`)
        if (text === 'C') {
          await requestCommunityModerationRunForPost(fixture.postId)
          await classify(fixture)
        } else {
          await approve(fixture)
          await classify(fixture)
        }
      }
      expect(await statusOf(fixture)).toMatchObject({ approved_at: expect.any(Date) })
      const paidCalls = provider.mock.calls.length
      await setTestCommunityAutomodAction(fixture.community.id, finalAction)

      await reviseCommunityModerationFixturePost(fixture, original)
      await expect(requestCommunityModerationRunForPost(fixture.postId)).resolves.toBe(true)
      await expect(requestCommunityModerationRunForPost(fixture.postId)).resolves.toBe(true)
      await expect(handler.reserve(fixture.subject)).resolves.toEqual({ kind: 'no-work' })

      const applied = {
        hold: { approved_at: null },
        unpublish: { unpublished_at: expect.any(Date) },
      }
      expect(await statusOf(fixture)).toMatchObject(applied[finalAction])
      await expect(requestCommunityModerationRunForPost(fixture.postId)).resolves.toBe(false)
      expect(provider).toHaveBeenCalledTimes(paidCalls)
    },
  )
})
