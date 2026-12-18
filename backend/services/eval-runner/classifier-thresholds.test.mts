import { removeEvalCaseFixture } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { geminiTextConfig } from '@services/ai-usage/gemini-config'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { listClassifierThresholdRevisions } from '@services/classifiers'
import { addEvalCase, listEvalAttempts, listEvalRuns, loadRunThresholdChart } from '@services/evals'
import { createEvalSet } from '@services/evals/sets'
import { evalConfig } from '@services/evals/config'
import { updateEvalSetPrecisionFloor } from '@services/evals/precision-floor'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { createEvalPrompt } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runEvalDecision } from './decisions.mts'
import { applyClassifierEvalThreshold, processEvalJob, requestEvalRun } from './index.mts'

function curvePoint(
  threshold: number,
  predicted: number,
  correct: number,
  relevant: number,
  precision: number,
  recall: number,
  f1: number,
) {
  return { threshold, predicted, correct, relevant, precision, recall, f1 }
}

describe('classifier threshold tuning', () => {
  it('matches a hand-computed threshold curve, applies suggestions through classifier services, and records updated bounds', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()

    const evalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const observations = [
      { title: 'Pos 1', expected: true, score: 0.92 },
      { title: 'Pos 2', expected: true, score: 0.81 },
      { title: 'Pos 3', expected: true, score: 0.64 },
      { title: 'Neg 1', expected: false, score: 0.7 },
      { title: 'Neg 2', expected: false, score: 0.38 },
      { title: 'Neg 3', expected: false, score: 0.15 },
    ]
    const caseIds: string[] = []
    for (const obs of observations) {
      const id = await addEvalCase(admin.id, {
        evalSetId,
        source: { kind: 'custom', title: obs.title, body: obs.title },
        priority: 'medium',
        required: false,
        expectedLabels: obs.expected ? [fixture.topicCandidateId] : [],
        candidates: [{ key: fixture.topicCandidateId, title: 'Topic', body: 'Matches topic?' }],
      })
      caseIds.push(id)
    }

    const job1 = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [fixture.promptVersionId],
      attempts: 3,
    })
    const fetchRun1 = vi.fn<StructuredDecisionFetch>(async (_url, init) => {
      const body = JSON.parse(init?.body as string) as { input: string }
      const matched = observations.find(o => body.input.includes(o.title))!
      return makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          answers: [
            { name: fixture.topicCandidateId, type: 'predicate', probability: matched.score },
          ],
        }),
      )
    })

    await processEvalJob(job1, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch: fetchRun1 }),
    })
    await processEvalJob(job1, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch: fetchRun1 }),
    })
    const run1 = (await listEvalRuns(admin.id, evalSetId)).results[0]!

    const chart = await loadRunThresholdChart(admin.id, {
      evalSetId,
      runId: run1.id,
      promptVersionId: fixture.promptVersionId,
      candidateKey: fixture.topicCandidateId,
    })
    expect(chart.precisionFloor).toBe(0.8)
    expect(chart.reason).toBeNull()
    expect(chart.suggestion).toEqual({ lower: 0.3801, upper: 0.8099 })
    expect(chart.effectiveBounds).toEqual({
      default: { lower: 0.25, upper: 0.75 },
      candidates: {
        [fixture.topicCandidateId]: {
          lower: 0.25,
          upper: 0.75,
          candidate_id: fixture.topicCandidateId,
          threshold_id: fixture.topicThresholdId,
        },
      },
    })

    // 6 medium cases stop deterministically at 2 attempts each = 12 observations.
    expect(chart.upper).toEqual([
      curvePoint(0.9199, 2, 2, 6, 1, 1 / 3, 0.5),
      curvePoint(0.8099, 4, 4, 6, 1, 2 / 3, 0.8),
      curvePoint(0.6999, 6, 4, 6, 2 / 3, 2 / 3, 2 / 3),
      curvePoint(0.6399, 8, 6, 6, 0.75, 1, 6 / 7),
      curvePoint(0.3799, 10, 6, 6, 0.6, 1, 0.75),
      curvePoint(0.1499, 12, 6, 6, 0.5, 1, 2 / 3),
    ])
    expect(chart.lower).toEqual([
      curvePoint(0.1501, 2, 2, 6, 1, 1 / 3, 0.5),
      curvePoint(0.3801, 4, 4, 6, 1, 2 / 3, 0.8),
      curvePoint(0.6401, 6, 4, 6, 2 / 3, 2 / 3, 2 / 3),
      curvePoint(0.7001, 8, 6, 6, 0.75, 1, 6 / 7),
      curvePoint(0.8101, 10, 6, 6, 0.6, 1, 0.75),
      curvePoint(0.9201, 12, 6, 6, 0.5, 1, 2 / 3),
    ])

    await updateEvalSetPrecisionFloor(admin.id, evalSetId, 0.75)
    const crossed = await loadRunThresholdChart(admin.id, {
      evalSetId,
      runId: run1.id,
      promptVersionId: fixture.promptVersionId,
      candidateKey: fixture.topicCandidateId,
    })
    expect(crossed).toMatchObject({
      precisionFloor: 0.75,
      suggestion: null,
      reason: 'bounds_cross',
    })
    expect(fetchRun1).toHaveBeenCalledTimes(12)

    await updateEvalSetPrecisionFloor(admin.id, evalSetId, 0.8)
    const applied = await applyClassifierEvalThreshold(admin.id, {
      evalSetId,
      runId: run1.id,
      promptVersionId: fixture.promptVersionId,
      candidateId: fixture.topicCandidateId,
      candidateKey: fixture.topicCandidateId,
    })
    expect(applied).toMatchObject({
      outcome: 'changed',
      threshold: { effective_lower_threshold: 0.3801, effective_upper_threshold: 0.8099 },
    })

    const revisions = await listClassifierThresholdRevisions({
      classifierId: fixture.classifierId,
      candidateId: fixture.topicCandidateId,
      limit: 5,
    })
    expect(revisions).toMatchObject({
      outcome: 'ok',
      results: [
        expect.objectContaining({
          effective_lower_threshold: 0.3801,
          effective_upper_threshold: 0.8099,
          deactivated_at: null,
        }),
        expect.objectContaining({
          effective_lower_threshold: 0.25,
          effective_upper_threshold: 0.75,
        }),
      ],
    })

    // Borderline score 0.78 (> 0.75 before tuning) is now neutral under <= 0.8099.
    const borderlineCaseId = caseIds[0]!
    const job2 = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [fixture.promptVersionId],
      pilotCaseId: borderlineCaseId,
    })
    const fetchRun2 = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          answers: [{ name: fixture.topicCandidateId, type: 'predicate', probability: 0.78 }],
        }),
      ),
    )
    await processEvalJob(job2, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch: fetchRun2 }),
    })

    const run2 = (await listEvalRuns(admin.id, evalSetId)).results[0]!
    expect(run1.arms[0]?.effective_bounds?.candidates[fixture.topicCandidateId]).toMatchObject({
      lower: 0.25,
      upper: 0.75,
    })
    expect(run2.arms[0]?.effective_bounds?.candidates[fixture.topicCandidateId]).toMatchObject({
      lower: 0.3801,
      upper: 0.8099,
    })
    const run2Attempt = (
      await listEvalAttempts(admin.id, {
        evalSetId,
        runId: run2.id,
        promptVersionId: fixture.promptVersionId,
        caseId: borderlineCaseId,
      })
    ).results[0]!
    expect(run2Attempt.passed).toBe(false)
    expect(run2Attempt.grader_detail).toMatchObject({
      neutral: [fixture.topicCandidateId],
      missed: [fixture.topicCandidateId],
    })

    expect(
      await applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: run1.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: fixture.topicCandidateId,
        override: { lower: 0.4, upper: 0.85 },
      }),
    ).toMatchObject({ outcome: 'changed' })

    const draftPrompt = await createEvalPrompt(fixture.classifierId, 'openai')
    const draftJob = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [draftPrompt],
      pilotCaseId: borderlineCaseId,
    })
    await processEvalJob(draftJob, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch: fetchRun2 }),
    })
    const draftRun = (await listEvalRuns(admin.id, evalSetId)).results[0]!
    expect(
      await applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: draftRun.id,
        promptVersionId: draftPrompt,
        candidateId: fixture.topicCandidateId,
        override: { lower: 0.4, upper: 0.85 },
      }),
    ).toMatchObject({ outcome: 'conflict' })

    onTestFinished(overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled: true }))
    const geminiPrompt = await createEvalPrompt(fixture.classifierId, 'gemini')
    const geminiJob = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [geminiPrompt],
      pilotCaseId: borderlineCaseId,
    })
    await processEvalJob(geminiJob, {
      checkCap: async () => null,
      decide: (model, req) =>
        runEvalDecision(model, req, {
          apiKey: 'test-key',
          fetch: async () =>
            makeStructuredDecisionResponse({
              usage: { total_input_tokens: 100 },
              answers: { [fixture.topicCandidateId]: { type: 'noul', noul: 0.9, confidence: 0.9 } },
            }),
        }),
    })
    const geminiRun = (await listEvalRuns(admin.id, evalSetId)).results[0]!
    await expect(
      applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: geminiRun.id,
        promptVersionId: geminiPrompt,
        candidateId: fixture.topicCandidateId,
        override: { lower: 0.4, upper: 0.85 },
      }),
    ).rejects.toMatchObject({ status: 409 })
    await removeEvalCaseFixture(borderlineCaseId)
    const incomplete = {
      evalSetId,
      runId: run1.id,
      promptVersionId: fixture.promptVersionId,
      candidateId: fixture.topicCandidateId,
    }
    await expect(applyClassifierEvalThreshold(admin.id, incomplete)).rejects.toThrow(
      'Incomplete eval sample',
    )
  })
})
