import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { addEvalCase, createEvalSet, listEvalRuns, loadRunThresholdChart } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { createTestMembership } from '@voucha/test-helpers'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers/entities/communities'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runEvalDecision } from './decisions.mts'
import { applyClassifierEvalThreshold, processEvalJob } from './index.mts'

describe('shared global and per-community classifier evals', () => {
  it('shares one code path while isolating scope and permissions', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        admin_enabled: true,
        moderator_enabled: true,
      }),
    )
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))

    const admin = await createTestUser({ administrator: true })
    const moderator = await createTestUser()
    const outsider = await createTestUser()
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()

    await insertTestCommunityMember({
      communityId: fixture.communityId,
      userId: moderator.id,
      role: 'moderator',
    })
    await createTestMembership({ user_id: moderator.id })
    expect(await claimCommunityClassifierSlot(moderator.id, fixture.communityId)).toBe('ok')

    const otherCommunity = await insertTestCommunity({
      createdById: outsider.id,
      visibility: 'private',
    })
    const foreignPostId = await insertTestPost({
      createdById: outsider.id,
      communityId: otherCommunity.id,
      slug: `foreign-${randomUUID()}`,
      title: 'Private other',
      markdown: 'Private body',
    })

    const globalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const communitySetId = await createEvalSet(moderator.id, {
      classifierId: fixture.classifierId,
      communityId: fixture.communityId,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(globalSetId)
      await removeEvalSet(communitySetId)
    })

    await expect(
      addEvalCase(moderator.id, {
        evalSetId: communitySetId,
        source: { kind: 'post', id: foreignPostId },
        priority: 'medium',
        required: false,
        expectedLabels: [fixture.communityCandidateId],
        candidates: [
          {
            key: fixture.communityCandidateId,
            candidateId: fixture.communityCandidateId,
            title: 'Community topic',
            body: 'Community topic?',
          },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 })

    const ownPostId = await insertTestPost({
      createdById: moderator.id,
      communityId: fixture.communityId,
      slug: `own-${randomUUID()}`,
      title: 'Community post',
      markdown: 'Community content.',
    })
    const caseId = await addEvalCase(
      moderator.id,
      {
        evalSetId: communitySetId,
        source: { kind: 'post', id: ownPostId },
        priority: 'medium',
        required: false,
        expectedLabels: [fixture.communityCandidateId],
        candidates: [
          {
            key: fixture.communityCandidateId,
            candidateId: fixture.communityCandidateId,
            title: 'Community topic',
            body: 'Community topic?',
          },
        ],
      },
      async () => undefined,
    )

    const fetch = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          answers: [{ name: fixture.communityCandidateId, type: 'predicate', probability: 0.91 }],
        }),
      ),
    )
    const {
      rows: [pilotRow],
    } = await write<{ id: string }>(
      `/* findCommunityPilotJob */ SELECT id FROM eval_jobs WHERE eval_set_id = $1 LIMIT 1`,
      [communitySetId],
    )
    await processEvalJob(pilotRow!.id, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    const communityRun = (await listEvalRuns(moderator.id, communitySetId)).results[0]!

    const chart = await loadRunThresholdChart(moderator.id, {
      evalSetId: communitySetId,
      runId: communityRun.id,
      promptVersionId: fixture.promptVersionId,
      candidateKey: fixture.communityCandidateId,
    })
    expect(chart.effectiveBounds?.candidates[fixture.communityCandidateId]).toMatchObject({
      lower: 0.3,
      upper: 0.75,
      candidate_id: fixture.communityCandidateId,
    })

    // Moderator can apply an override to their own community candidate, never to the global candidate.
    expect(
      await applyClassifierEvalThreshold(moderator.id, {
        evalSetId: communitySetId,
        runId: communityRun.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: fixture.topicCandidateId,
        override: { lower: 0.35, upper: 0.85 },
      }),
    ).toMatchObject({ outcome: 'not_found' })

    expect(
      await applyClassifierEvalThreshold(moderator.id, {
        evalSetId: communitySetId,
        runId: communityRun.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: fixture.communityCandidateId,
        override: { lower: 0.35, upper: 0.85 },
      }),
    ).toMatchObject({ outcome: 'changed' })

    await expect(
      loadRunThresholdChart(outsider.id, {
        evalSetId: communitySetId,
        runId: communityRun.id,
        promptVersionId: fixture.promptVersionId,
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      addEvalCase(moderator.id, {
        evalSetId: globalSetId,
        source: { kind: 'custom', title: 'Global', body: 'Blocked' },
        priority: 'low',
        required: false,
        expectedLabels: [],
      }),
    ).rejects.toMatchObject({ status: 403 })
    expect(caseId).toEqual(expect.any(String))
  })
})
