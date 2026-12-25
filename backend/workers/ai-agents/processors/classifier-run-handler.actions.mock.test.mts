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
import { archiveCommunities } from '@services/communities/archive'
import { deleteCommunity } from '@services/communities/delete'
import { communityAgentPromptsConfig } from '@services/community-agent-prompts/config'
import { getActiveCommunityAgentPromptPage } from '@services/community-agent-prompts/get-active-prompts'
import { updateCommunityAgentPrompt } from '@services/community-agent-prompts/update'
import { escalateModerationQueueItem } from '@services/moderation-threads/escalate'
import {
  getCommunityPostReviewAutomodState,
  getCommunityPostReviewStatus,
} from '@voucha/test-helpers'
import { classifierRunJobFor } from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import {
  requestTestCommunityModerationRun,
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

const processRun = (run: Parameters<typeof toClassifierRunJobData>[1]) =>
  processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))

/** Answers the next call with `flagged`, after running `during` while the model is being asked. */
function answerNext(flagged: Set<string>, during?: () => Promise<unknown>) {
  provider.mockImplementationOnce(async (_url, init) => {
    await during?.()
    return answerCommunityQuestions(init, { flagged })
  })
}

const reviewOf = (fixture: CommunityModerationFixture) =>
  getCommunityPostReviewStatus(fixture.community.id, fixture.postId)

const undecided = { approved_at: null, unpublished_at: null }

/** Checks a waiting post whose first rule matches, with `during` run while the model is asked. */
async function checkWaitingPost(
  automodAction: 'approve' | 'unpublish',
  during: (fixture: CommunityModerationFixture) => Promise<unknown>,
) {
  const fixture = await createCommunityModerationFixture({ automodAction, waiting: true })
  const run = await reserveWaitingCommunityModerationRun(fixture)
  answerNext(new Set([fixture.prompts[0]!.id]), () => during(fixture))
  await processRun(run)
  return fixture
}

describe('changes made while a waiting post is being checked (real PG, mocked provider)', () => {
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

  it.each(['approve', 'unpublish'] as const)('does not %s an escalated post', async action => {
    const fixture = await checkWaitingPost(action, ({ creator, community, postId }) =>
      escalateModerationQueueItem(creator.id, { communityId: community.id, postId }),
    )

    expect(provider).toHaveBeenCalledOnce()
    await expect(reviewOf(fixture)).resolves.toMatchObject(undecided)
    await expect(getCommunityPostReviewAutomodState(fixture.postId)).resolves.toMatchObject({
      automod_action: null,
    })
  })

  it.each([
    [
      'archived',
      ({ community, creator }: CommunityModerationFixture) =>
        archiveCommunities([community.id], creator.id),
    ],
    [
      'deleted',
      ({ community, creator }: CommunityModerationFixture) =>
        deleteCommunity({ ...creator, roles: [...creator.roles, 'administrator'] }, community.id),
    ],
  ])('does not approve in a community %s meanwhile', async (_label, close) => {
    const fixture = await checkWaitingPost('approve', close)

    expect(provider).toHaveBeenCalledOnce()
    await expect(reviewOf(fixture)).resolves.toMatchObject(undecided)
  })

  it.each([
    ['reworded', 'unpublish', { prompt: 'No advertising of any kind' }],
    ['asked the other question', 'approve', { automod_action: 'unpublish' }],
  ] as const)(
    'asks again when a matched rule was %s while a later page was checked',
    async (_label, automodAction, change) => {
      await communityAgentPromptsConfig.waitForInitialization()
      onTestFinished(
        overrideDynamicConfigFieldsForTest(communityAgentPromptsConfig, {
          moderation_page_size: 1,
        }),
      )
      const fixture = await createCommunityModerationFixture({ automodAction, waiting: true })
      const [first] = (await getActiveCommunityAgentPromptPage(fixture.community.id, null, 1)).items
      const flagged = new Set([first!.id])
      answerNext(flagged)
      await processRun(await reserveWaitingCommunityModerationRun(fixture))
      // The first page's text was read and matched; its rule changes before the check finishes.
      answerNext(flagged, () => updateCommunityAgentPrompt(fixture.creator, first!, change))
      await processRun(await reserveWaitingCommunityModerationRun(fixture))
      await expect(reviewOf(fixture)).resolves.toMatchObject(undecided)

      await expect(requestTestCommunityModerationRun(fixture.postId, 'edit')).resolves.toBe(true)
      answerNext(flagged)
      await processRun(await reserveWaitingCommunityModerationRun(fixture))
      // The unchanged second page replays without another call.
      await expect(handler.reserve(fixture.subject)).resolves.toEqual({ kind: 'no-work' })

      await expect(reviewOf(fixture)).resolves.toMatchObject({ unpublished_at: expect.any(Date) })
      expect(provider).toHaveBeenCalledTimes(3)
    },
  )
})
