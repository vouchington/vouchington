import { randomUUID } from 'node:crypto'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { setClassifierCandidateThreshold } from '@services/classifiers/change-classifier-candidate-threshold'
import { addEvalCase, listEvalAttempts, listEvalRuns } from '@services/evals'
import { createEvalSet } from '@services/evals/sets'
import { evalConfig } from '@services/evals/config'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import {
  addTopicCandidate,
  createEvalPrompt,
  makeEvalDue,
} from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestTopic } from '@voucha/test-helpers/entities/create-test-entities'
import { response } from '@voucha/test-helpers/entities/eval-worker'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runEvalDecision } from './decisions.mts'
import { processEvalJob, requestEvalRun } from './index.mts'

describe('noul classifier evals', () => {
  it('grades noul classifiers against strict effective bounds and records bounds on the arm', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()
    const override = await setClassifierCandidateThreshold(
      admin.id,
      { classifierId: fixture.classifierId, candidateId: fixture.topicCandidateId },
      { lower: 0.2, upper: 0.8 },
    )
    expect(override).toMatchObject({ outcome: 'changed' })
    const thresholdId = override.outcome === 'changed' ? override.threshold.id : undefined

    const evalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const caseId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Noul case', body: 'Evaluating strict bounds.' },
      priority: 'medium',
      required: false,
      expectedLabels: [fixture.topicCandidateId],
      candidates: [
        {
          key: fixture.topicCandidateId,
          candidateId: fixture.topicCandidateId,
          title: 'Overridden',
          body: 'Overridden candidate?',
        },
        { key: 'other', title: 'Defaulted', body: 'Default candidate?' },
      ],
    })

    const draftPrompt = await createEvalPrompt(fixture.classifierId, 'anthropic')
    const job = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [fixture.promptVersionId, draftPrompt],
      attempts: 3,
    })

    const answersQueue = [
      [
        { name: fixture.topicCandidateId, type: 'predicate', probability: 0.85 },
        { name: 'other', type: 'predicate', probability: 0.15 },
      ],
      [
        { name: fixture.topicCandidateId, type: 'predicate', probability: 0.8 },
        { name: 'other', type: 'predicate', probability: 0.15 },
      ],
      [
        { name: fixture.topicCandidateId, type: 'predicate', probability: 0.85 },
        { name: 'other', type: 'predicate', probability: 0.25 },
      ],
    ]
    let answerIndex = 0
    const fetch = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({ answers: answersQueue[answerIndex++] }),
      ),
    )

    // Round 1: OpenAI (1 pass, 1 fail -> undecided) then Anthropic (2 passes -> decided).
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    await processEvalJob(job, {
      checkCap: async () => null,
      submit: async () => 'noul-batch-1',
    })
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, __, items) =>
        new Map(
          items.map(item => [
            item.id,
            {
              result: {
                ...response('anthropic'),
                output: item.request.parse({
                  scores: [
                    { key: fixture.topicCandidateId, probability: 0.9 },
                    { key: 'other', probability: 0.1 },
                  ],
                }),
              },
            },
          ]),
        ),
    })
    // Round 2: OpenAI attempt 3 (other=0.25 === lower -> fails) and publishes.
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })

    const {
      results: [run],
    } = await listEvalRuns(admin.id, evalSetId)
    expect(run?.status).toBe('completed')
    const expectedBound = {
      lower: 0.2,
      upper: 0.8,
      candidate_id: fixture.topicCandidateId,
      threshold_id: thresholdId,
    }
    expect(run?.arms[0]?.effective_bounds).toEqual({
      default: { lower: 0.25, upper: 0.75 },
      candidates: { [fixture.topicCandidateId]: expectedBound },
      by_candidate_id: { [fixture.topicCandidateId]: expectedBound },
    })
    expect(run?.arms[1]?.effective_bounds).toEqual({
      default: { lower: 0.25, upper: 0.75 },
      candidates: {},
    })

    const openaiAttempts = (
      await listEvalAttempts(admin.id, {
        evalSetId,
        runId: run!.id,
        promptVersionId: fixture.promptVersionId,
        caseId,
      })
    ).results
    expect(openaiAttempts.map(a => a.passed)).toEqual([false, false, true])
    expect(openaiAttempts[0]?.candidate_scores).toEqual({
      [fixture.topicCandidateId]: 0.85,
      other: 0.25,
    })
    expect(openaiAttempts[0]?.grader_detail).toMatchObject({
      primitive: 'noul',
      neutral: ['other'],
      unexpected: ['other'],
    })
    expect(openaiAttempts[1]?.grader_detail).toMatchObject({
      primitive: 'noul',
      neutral: [fixture.topicCandidateId],
      missed: [fixture.topicCandidateId],
    })

    const batchAttempts = (
      await listEvalAttempts(admin.id, {
        evalSetId,
        runId: run!.id,
        promptVersionId: draftPrompt,
        caseId,
      })
    ).results
    expect(batchAttempts.map(a => a.passed)).toEqual([true, true])
  })

  it('keeps distinct effective bounds across cases that reuse the same candidate key', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()
    const secondTopic = await createTestTopic({ user: admin, name: `Second ${randomUUID()}` })
    const secondCandidateId = await addTopicCandidate(
      fixture.classifierId,
      secondTopic.id,
      fixture.promptVersionId,
    )
    expect(
      await setClassifierCandidateThreshold(
        admin.id,
        { classifierId: fixture.classifierId, candidateId: fixture.topicCandidateId },
        { lower: 0.2, upper: 0.7 },
      ),
    ).toMatchObject({ outcome: 'changed' })
    expect(
      await setClassifierCandidateThreshold(
        admin.id,
        { classifierId: fixture.classifierId, candidateId: secondCandidateId },
        { lower: 0.2, upper: 0.9 },
      ),
    ).toMatchObject({ outcome: 'changed' })

    const evalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const addSharedCase = (title: string, candidateId?: string) =>
      addEvalCase(admin.id, {
        evalSetId,
        source: { kind: 'custom', title, body: title },
        priority: 'medium',
        required: false,
        expectedLabels: [fixture.topicCandidateId],
        candidates: [
          { key: fixture.topicCandidateId, candidateId, title: 'Topic', body: 'Matches topic?' },
        ],
      })
    const caseA = await addSharedCase('Case A', fixture.topicCandidateId)
    const caseB = await addSharedCase('Case B')
    const caseC = await addSharedCase('Case C', secondCandidateId)

    const job = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [fixture.promptVersionId],
      attempts: 3,
    })
    const fetch = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          answers: [{ name: fixture.topicCandidateId, type: 'predicate', probability: 0.8 }],
        }),
      ),
    )
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })

    const run = (await listEvalRuns(admin.id, evalSetId)).results[0]!
    expect(run.arms[0]?.effective_bounds?.by_candidate_id).toMatchObject({
      [fixture.topicCandidateId]: { lower: 0.2, upper: 0.7 },
      [secondCandidateId]: { lower: 0.2, upper: 0.9 },
    })
    const firstAttemptPassed = async (id: string) =>
      (
        await listEvalAttempts(admin.id, {
          evalSetId,
          runId: run.id,
          promptVersionId: fixture.promptVersionId,
          caseId: id,
        })
      ).results[0]?.passed
    expect(await firstAttemptPassed(caseA)).toBe(true)
    expect(await firstAttemptPassed(caseB)).toBe(true)
    expect(await firstAttemptPassed(caseC)).toBe(false)
  })
})
