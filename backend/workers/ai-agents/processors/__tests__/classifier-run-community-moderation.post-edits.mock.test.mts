import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as moderation from '@modules/openai-utils/moderate'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import { approvePublication } from '@services/communities/publications/moderate'
import {
  recordAutomodActionFeedback,
  searchRecentAutomodActions,
} from '../../../../services/moderation-training/index.mts'
import { ensureCurrentPostModerationVersion, updateClearanceStatus } from '@services/post-clearance'
import { createPostModerationContent } from '@services/posts/content'
import {
  createOpenAIModerationResponse,
  createSystemUser,
  createTestAgent,
  createTestUser,
  getCommunityPostReviewStatus,
  getPostContentSha256Hex,
  getTestPostReviewVersion,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  setPostSpamDetectionResults,
} from '@voucha/test-helpers'
import { classifierRunJobFor } from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  reserveCommunityModerationFixtureRun,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  acceptPostRemovalAppeal,
  createClearanceEditHelpers,
  openPostRemovalAppeal,
  readTestAutomodFlaggedAt,
  type ClearanceEditAuthor,
} from '@voucha/test-helpers/post-clearance-edits'
import { processPostUpdated } from '../../../entity-listeners/processors/posts.mts'
import { processSpamDetection } from '../../../moderation-signals/processors.mts'
import { handleOpenAIModerationOmniSingleJob } from '../../../openai-moderation/processors/openai-moderation-omni-single.mts'
import { toClassifierRunJobData } from '../classifier-run-handler.mts'
import { processClassifierRun } from '../process-classifier-run.mts'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

const provider = vi.mocked(fetchStructuredDecisionProvider)
const requestOpenAIModeration = vi.spyOn(moderation, 'requestOpenAIModeration')

const { editPost, readPost } = createClearanceEditHelpers({
  runListener: processPostUpdated,
  runChecks,
})

async function runChecks(postId: string) {
  const version = await ensureCurrentPostModerationVersion(postId)
  await handleOpenAIModerationOmniSingleJob({
    name: 'openai-moderation.post',
    data: { versionId: version.id },
  } as Job)
  await processSpamDetection(version.id)
}

/** The community's first rule matches the post's current text. */
async function runCommunityRules(fixture: CommunityModerationFixture) {
  const flagged = new Set([fixture.prompts[0]!.id])
  provider.mockImplementation(async (_url, init) => answerCommunityQuestions(init, { flagged }))
  const content = createPostModerationContent(await readPost(fixture.postId))
  const inputSha256 = content.content_sha256
  const run = await reserveCommunityModerationFixtureRun({ ...fixture, inputSha256 })
  await processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))
}

describe('community decisions on an edited post (real PG, mocked providers)', () => {
  let staff: ClearanceEditAuthor
  let restoreSpendCap: (() => void) | undefined

  beforeAll(async () => {
    await spendCapConfig.waitForInitialization()
    restoreSpendCap = overrideDynamicConfigFieldsForTest(spendCapConfig, { enabled: false })
    staff = await createTestUser({ extraRoles: ['moderator'] })
    await createSystemUser('automod')
  })
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
    requestOpenAIModeration.mockReset()
    requestOpenAIModeration.mockImplementation(async () => createOpenAIModerationResponse())
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    provider.mockReset()
  })
  afterAll(() => {
    restoreSpendCap?.()
    requestOpenAIModeration.mockRestore()
  })

  /** Staff reject the post, then its author edits the text. */
  async function staffHeldAfterEdit(options: { waiting?: boolean; flagged?: boolean } = {}) {
    const fixture = await createCommunityModerationFixture({
      automodAction: 'unpublish',
      waiting: options.waiting,
    })
    await updateClearanceStatus(fixture.postId, 'rejected', staff.id, 'staff_or_user', {
      reasonCode: 'staff_rejected',
      platformOverride: true,
    })
    if (options.flagged)
      requestOpenAIModeration.mockImplementation(async () =>
        createOpenAIModerationResponse(true, { harassment: true }),
      )
    await editPost(fixture.author, await readPost(fixture.postId), {
      markdown: `Edited ${randomUUID()}`,
    })
    await expectStaffHold(fixture.postId)
    return fixture
  }

  async function expectStaffHold(postId: string) {
    expect(await readPost(postId)).toMatchObject({ clearance_status: 'in_review' })
  }

  const flags = {
    openai_omni: async () => {},
    spam_detection: async ({ postId }: CommunityModerationFixture) => {
      await setPostSpamDetectionResults(postId, [{ signal: 'spam', score: 0.9, flagged: true }])
    },
    agent_moderation: async ({ postId }: CommunityModerationFixture) => {
      const agent = await createTestAgent({ slug: `edit-${randomUUID()}`, activated: true })
      await insertTestAgentModeration({
        postId,
        agentId: agent.id,
        promptId: await insertTestAgentPrompt({ agentId: agent.id }),
        flagged: true,
      })
    },
    community_prompt: runCommunityRules,
  }

  const reinstate = (fixture: CommunityModerationFixture, sourceKey: string) =>
    recordAutomodActionFeedback({
      communityId: fixture.community.id,
      sourceKey,
      actorUserId: fixture.creator.id,
      outcome: 'false_positive',
      action: 'reinstate',
    })

  // Platform classifier flags are offered only on a rejected post, which the edited post is not.
  it.each(['openai_omni', 'spam_detection'] as const)(
    'offers no community reinstate of a %s flag and keeps the staff hold',
    async source => {
      const fixture = await staffHeldAfterEdit({ flagged: source === 'openai_omni' })
      await flags[source](fixture)
      const sourceKey = `${source}:${fixture.postId}:${await getPostContentSha256Hex(fixture.postId)}`

      const { actions } = await searchRecentAutomodActions(fixture.community.id)
      expect(actions.filter(row => row.source_key.startsWith(`${source}:`))).toEqual([])
      await expect(reinstate(fixture, sourceKey)).rejects.toMatchObject({ status: 404 })

      await expectStaffHold(fixture.postId)
    },
  )

  it.each(['agent_moderation', 'community_prompt'] as const)(
    'keeps the staff hold through a community reinstate of a %s flag',
    async source => {
      const fixture = await staffHeldAfterEdit()
      await flags[source](fixture)
      const { actions } = await searchRecentAutomodActions(fixture.community.id)
      const sourceKey = actions.find(row => row.source_key.startsWith(`${source}:`))?.source_key
      expect(sourceKey).toBeDefined()

      await reinstate(fixture, sourceKey!)

      await expectStaffHold(fixture.postId)
    },
  )

  it('keeps the staff hold when a community moderator approves the edited post', async () => {
    const fixture = await staffHeldAfterEdit({ waiting: true })

    await approvePublication(fixture.creator, fixture.community.id, fixture.postId, {
      reviewVersion: await getTestPostReviewVersion(fixture.postId),
    })

    expect(await readPost(fixture.postId)).toMatchObject({ clearance_status: 'in_review' })
  })

  it.each([
    ['hold', { approved_at: null }],
    ['unpublish', { unpublished_at: expect.any(Date) }],
  ] as const)(
    'applies the community %s of an earlier text before the replay approves it',
    async (action, withdrawn) => {
      const fixture = await createCommunityModerationFixture({ automodAction: action })
      const { community, creator, author, postId } = fixture
      await runChecks(postId)
      await runCommunityRules(fixture)
      const withdrawnAt = await readTestAutomodFlaggedAt(postId)
      expect(withdrawnAt).not.toBeNull()
      const { markdown } = await readPost(postId)

      await editPost(author, await readPost(postId), { markdown: `Other ${randomUUID()}` })
      // A person publishes the other text in the community.
      if (action === 'hold') {
        await approvePublication(creator, community.id, postId, {
          reviewVersion: await getTestPostReviewVersion(postId),
        })
      } else {
        await acceptPostRemovalAppeal(staff, await openPostRemovalAppeal(author, postId))
      }
      expect(await getCommunityPostReviewStatus(community.id, postId)).toMatchObject({
        unpublished_at: null,
        approved_at: expect.any(Date),
      })

      const restored = await editPost(
        author,
        await readPost(postId),
        { markdown },
        { checks: false },
      )

      expect(restored.clearance_status).toBe('approved')
      expect(await getCommunityPostReviewStatus(community.id, postId)).toMatchObject(withdrawn)
      const appliedAt = (await readTestAutomodFlaggedAt(postId))!
      expect(appliedAt.getTime()).toBeGreaterThan(withdrawnAt!.getTime())
      expect(appliedAt.getTime()).toBeLessThanOrEqual(new Date(restored.approved_at!).getTime())
    },
  )
})
