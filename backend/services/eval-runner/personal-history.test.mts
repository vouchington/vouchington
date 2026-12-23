import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { createTestMembership, insertTestCommunityMember } from '@voucha/test-helpers'
import { createClassifierCommunityPromptFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { comparison } from '../../test-helpers/entities/eval-comparison.mts'
import { removeEvalCaseFixture } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { addEvalCase, createEvalSet, recordEvalRun } from '@services/evals'
import { claimEvalJob, saveEvalJob } from '@services/evals/job-store'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { recentPersonalRuns } from './personal-history.mts'
import { applyClassifierEvalThreshold } from './classifier-thresholds.mts'

describe('retained personal run outcomes', () => {
  it('keeps passes, failures and errors after the case and attempts cascade away', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const { id, run, arm, attempt } = await comparison()
    const fixture = await createClassifierCommunityPromptFixture()
    const {
      communityId,
      communityPromptClassifierId: classifierId,
      communityPromptVersionId: promptVersionId,
    } = fixture
    await fixture.activateCommunityPromptConfiguration()
    await insertTestCommunityMember({ communityId, userId: id, role: 'moderator' })
    await createTestMembership({ user_id: id })
    expect(await claimCommunityClassifierSlot(id, communityId)).toBe('ok')
    const setId = await createEvalSet(await loadTestEvalActor(id), {
      communityId,
      classifierId,
      graderKind: 'classifier',
    })
    const caseId = await addEvalCase(await loadTestEvalActor(id), {
      evalSetId: setId,
      source: { kind: 'custom', title: 'Example', body: 'Text' },
      expectedLabels: ['yes'],
      priority: 'critical',
      required: true,
      candidates: [{ key: 'yes', title: 'Rule', body: 'Is this on topic?' }],
    })
    const arms = [{ ...arm, prompt_version_id: promptVersionId }]
    const plannedCases = [{ ...run.planned_cases[0]!, id: caseId }]
    const jobId = await saveEvalJob(id, setId, {
      arms,
      plannedCases,
      planned: 3,
      pilot: false,
      keyId: run.byo_key_id,
      administratorAdmitted: false,
      armIndex: 0,
      round: 1,
      attempts: [],
      phase: 'ready',
    })
    const claim = await claimEvalJob(jobId)
    const pass = { ...attempt, prompt_version_id: promptVersionId, eval_case_id: caseId }
    const runId = await recordEvalRun(
      await loadTestEvalActor(id),
      { ...run, eval_set_id: setId, arms, planned_cases: plannedCases, status: 'failed' },
      [
        pass,
        { ...pass, attempt_number: 2, passed: false },
        {
          ...pass,
          attempt_number: 3,
          passed: null,
          error_kind: 'provider',
          raw_output: null,
          candidate_scores: {},
        },
      ],
      claim!,
    )
    const counts = [{ id: jobId, passed: 1, failed: 1, errors: 1 }]
    expect(await recentPersonalRuns(id, communityId)).toMatchObject(counts)
    await removeEvalCaseFixture(caseId)
    expect(await recentPersonalRuns(id, communityId)).toMatchObject(counts)
    await expect(
      applyClassifierEvalThreshold(await loadTestEvalActor(id), {
        evalSetId: setId,
        runId,
        promptVersionId,
        candidateId: fixture.communityPromptId,
        override: { lower: 0.2, upper: 0.8 },
      }),
    ).rejects.toThrow('Incomplete eval sample')
  })
})
