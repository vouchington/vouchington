import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { write } from '@data-stores/psql'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { spendCapConfig } from '@services/ai-usage'
import type { CommunityAutomodAction } from '@voucha/types'
import {
  createSystemUser,
  createTestUser,
  getCommunityPostReviewStatus,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import { classifierRunJobFor } from '@voucha/test-helpers/classifier-run-worker'
import {
  COMMUNITY_MODERATION_CLASSIFIER_SLUG as SLUG,
  createCommunityModerationFixture,
  editTestCommunityRule,
  setTestCommunityAutomodAction,
  type CommunityModerationFixture,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { answerCommunityQuestions } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-provider'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { readTestModerationTrainingFeedbacks } from '@voucha/test-helpers/entities/moderation-training-feedbacks'
import {
  requestClassifierRuns,
  reserveClassifierRun,
} from '../../../services/classifier-runs/index.mts'
import { createCommunityModerationRunAdapter } from '../../../services/community-agent-prompts/index.mts'
import { searchCommunityAgentModerations } from '../../../services/community-agent-prompts/moderations.mts'
import { upsertAgentModerationVotesWithTrainingEvidence } from '../../../services/elections-votes/agent-moderation/votes-with-training.mts'
import { getAgentModerationElectionVote } from '../../../services/elections-votes/agent-moderation/votes-get.mts'
import {
  recordAutomodActionFeedback,
  searchRecentAutomodActions,
} from '../../../services/moderation-training/index.mts'
import { toClassifierRunJobData } from './classifier-run-handler.mts'
import { processClassifierRun } from './process-classifier-run.mts'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

const provider = vi.mocked(fetchStructuredDecisionProvider)

/** Classifies the post's unchanged text under the rule's current action; the rule matches it. */
async function classifyMatch(fixture: CommunityModerationFixture) {
  const flagged = new Set([fixture.prompts[0]!.id])
  provider.mockImplementation(async (_url, init) => answerCommunityQuestions(init, { flagged }))
  // Re-arms the request for the same text, armed with the review version an Approve rule needs.
  await requestClassifierRuns(write, {
    subject: fixture.subject,
    inputSha256: fixture.inputSha256,
    classifierSlugs: [SLUG],
    inputReviewVersion: await getTestPostReviewVersion(fixture.postId),
  })
  const reserved = await reserveClassifierRun(
    createCommunityModerationRunAdapter(),
    fixture.subject,
  )
  if (reserved.kind !== 'reserved') throw new Error(`Expected a reservation, got ${reserved.kind}`)
  const { run } = reserved
  await processClassifierRun(classifierRunJobFor(toClassifierRunJobData(SLUG, run)))
}

async function onlyAction(fixture: CommunityModerationFixture) {
  const { actions } = await searchRecentAutomodActions(fixture.community.id, {
    sourceType: 'community_prompt',
    limit: 5,
  })
  expect(actions).toHaveLength(1)
  return actions[0]!
}

const vote = (userId: string, moderationId: string, score: 1 | -1) =>
  upsertAgentModerationVotesWithTrainingEvidence(
    userId,
    [{ entityId: moderationId, score }],
    { ipAddress: null, deviceId: null, sessionId: null, userAgent: null },
    'staff_or_user',
  )

async function labelsFor(moderationId: string, postId: string) {
  const rows = await readTestModerationTrainingFeedbacks(postId)
  return rows
    .filter(row => row.agent_moderation_id === moderationId)
    .map(row => `${row.event_type}:${row.label}`)
    .toSorted()
}

describe('a rule moved to another question and asked about the same text', () => {
  let restoreSpendCap: (() => void) | undefined

  beforeAll(async () => {
    await spendCapConfig.waitForInitialization()
    restoreSpendCap = overrideDynamicConfigFieldsForTest(spendCapConfig, { enabled: false })
    await createSystemUser('automod')
  })
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    provider.mockReset()
  })
  afterAll(() => {
    restoreSpendCap?.()
  })

  it('records a new answer that takes its own label and vote, keeping the earlier ones', async () => {
    const fixture = await createCommunityModerationFixture({
      automodAction: 'approve',
      ruleTexts: ['Posts about the community'],
      waiting: true,
    })
    const { community, creator, postId } = fixture
    const voter = await createTestUser()

    await classifyMatch(fixture)
    const approval = await onlyAction(fixture)
    expect(approval).toMatchObject({ current_state: 'approved', feedback_label: null })
    const approvalFeedback = {
      communityId: community.id,
      sourceKey: approval.source_key,
      actorUserId: creator.id,
      outcome: 'true_positive',
      action: 'label_only',
    } as const
    await recordAutomodActionFeedback(approvalFeedback)
    await expect(recordAutomodActionFeedback(approvalFeedback)).rejects.toMatchObject({
      status: 409,
    })
    await vote(voter.id, approval.agent_moderation_id!, 1)
    const approvalLabels = await labelsFor(approval.agent_moderation_id!, postId)

    await setTestCommunityAutomodAction(community.id, 'unpublish')
    await classifyMatch(fixture)

    expect(await getCommunityPostReviewStatus(community.id, postId)).toMatchObject({
      unpublished_at: expect.any(Date),
    })
    const removal = await onlyAction(fixture)
    expect(removal).toMatchObject({ current_state: 'unpublished', feedback_label: null })
    expect(removal.agent_moderation_id).not.toBe(approval.agent_moderation_id)
    expect(await getAgentModerationElectionVote(voter.id, removal.agent_moderation_id!)).toBeNull()
    const { results } = await searchCommunityAgentModerations(postId, community.id, { limit: 5 })
    expect(results.map(row => row.id)).toEqual([removal.agent_moderation_id])

    await vote(voter.id, removal.agent_moderation_id!, -1)
    const reinstatement = {
      communityId: community.id,
      sourceKey: removal.source_key,
      actorUserId: creator.id,
      outcome: 'false_positive',
      action: 'reinstate',
    } as const
    await expect(recordAutomodActionFeedback(reinstatement)).resolves.toMatchObject({
      applied_action: true,
    })
    await expect(recordAutomodActionFeedback(reinstatement)).rejects.toThrow()

    expect(await labelsFor(approval.agent_moderation_id!, postId)).toEqual(approvalLabels)
    expect(await labelsFor(removal.agent_moderation_id!, postId)).toEqual([
      'agent_accuracy_voted:false_positive',
      'automod_reviewed:false_positive',
    ])
    await expect(
      getAgentModerationElectionVote(voter.id, approval.agent_moderation_id!),
    ).resolves.toMatchObject({ entity_id: approval.agent_moderation_id })
  })

  it.each([
    ['hold', 'approve'],
    ['approve', 'hold'],
  ] as const satisfies ReadonlyArray<readonly [CommunityAutomodAction, CommunityAutomodAction]>)(
    'takes one vote on each answer as %s becomes %s and back again',
    async (first, second) => {
      const fixture = await createCommunityModerationFixture({
        automodAction: first,
        ruleTexts: ['Posts about the community'],
      })
      const { community, prompts, postId } = fixture
      const voter = await createTestUser()
      const answer = async (action: CommunityAutomodAction) => {
        await setTestCommunityAutomodAction(community.id, action)
        await classifyMatch(fixture)
        const { results } = await searchCommunityAgentModerations(postId, community.id, {
          limit: 5,
        })
        expect(results).toHaveLength(1)
        return results[0]!.id
      }

      const ids: string[] = []
      for (const [index, action] of [first, second, first].entries()) {
        // An unchanged configuration replays its stored run, so moving back asks again only here.
        if (index === 2) await editTestCommunityRule(prompts[0]!.id, 'Posts about this community')
        const id = await answer(action)
        expect(await getAgentModerationElectionVote(voter.id, id)).toBeNull()
        await expect(vote(voter.id, id, 1)).resolves.toHaveLength(1)
        await expect(vote(voter.id, id, 1)).resolves.toHaveLength(0)
        ids.push(id)
      }

      expect(new Set(ids).size).toBe(3)
      for (const id of ids) expect(await labelsFor(id, postId)).toHaveLength(1)
    },
  )
})
