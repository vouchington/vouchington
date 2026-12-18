import { randomUUID } from 'node:crypto'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { addEvalCase, listEvalRuns } from '@services/evals'
import { createEvalSet } from '@services/evals/sets'
import { evalConfig } from '@services/evals/config'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { addTopicCandidate } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestTopic } from '@voucha/test-helpers/entities/create-test-entities'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runEvalDecision } from './decisions.mts'
import { applyClassifierEvalThreshold, processEvalJob, requestEvalRun } from './index.mts'

describe('classifier threshold application guards', () => {
  it('resolves exclusive candidate keys, rejects pooled/mismatched auto-apply, and keeps explicit overrides', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const fixture = await createClassifierFixture()
    await fixture.activateClassifierConfigurations()
    const secondTopic = await createTestTopic({ user: admin, name: `Guard topic ${randomUUID()}` })
    const secondCandidateId = await addTopicCandidate(
      fixture.classifierId,
      secondTopic.id,
      fixture.promptVersionId,
    )
    const unrunTopic = await createTestTopic({ user: admin, name: `Unrun topic ${randomUUID()}` })
    const unrunCandidateId = await addTopicCandidate(
      fixture.classifierId,
      unrunTopic.id,
      fixture.promptVersionId,
    )

    const evalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    // Candidate A gets tight clear separation [0.95+, 0.15-]; Candidate B is noisy [0.3+, 0.85-].
    const cases = [
      { title: 'C1', exp: [fixture.topicCandidateId], a: 0.95, b: 0.3 },
      { title: 'C2', exp: [secondCandidateId], a: 0.15, b: 0.85 },
    ]
    for (const c of cases) {
      await addEvalCase(admin.id, {
        evalSetId,
        source: { kind: 'custom', title: c.title, body: c.title },
        priority: 'medium',
        required: false,
        expectedLabels: c.exp,
        candidates: [
          {
            key: fixture.topicCandidateId,
            candidateId: fixture.topicCandidateId,
            title: 'A',
            body: 'A?',
          },
          { key: secondCandidateId, candidateId: secondCandidateId, title: 'B', body: 'B?' },
        ],
      })
    }

    const job = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [fixture.promptVersionId],
      attempts: 3,
    })
    const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) => {
      const body = JSON.parse(init?.body as string) as { input: string }
      const matched = cases.find(c => body.input.includes(c.title))!
      return makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          answers: [
            { name: fixture.topicCandidateId, type: 'predicate', probability: matched.a },
            { name: secondCandidateId, type: 'predicate', probability: matched.b },
          ],
        }),
      )
    })
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    const run = (await listEvalRuns(admin.id, evalSetId)).results[0]!

    // Mismatched candidateKey is rejected with 400.
    await expect(
      applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: run.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: fixture.topicCandidateId,
        candidateKey: secondCandidateId,
      }),
    ).rejects.toMatchObject({ status: 400 })

    // Candidate with no key in the run cannot auto-apply (409), while explicit override works.
    await expect(
      applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: run.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: unrunCandidateId,
      }),
    ).rejects.toMatchObject({ status: 409 })
    expect(
      await applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: run.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: unrunCandidateId,
        override: { lower: 0.3, upper: 0.8 },
      }),
    ).toMatchObject({ outcome: 'changed' })

    // A candidate created after the run has no frozen binding even if key-only scores match its topic.
    const lateTopic = await createTestTopic({ user: admin, name: `Late topic ${randomUUID()}` })
    await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Late', body: 'Late body' },
      priority: 'medium',
      required: false,
      expectedLabels: [`topic:${lateTopic.id}`],
      candidates: [{ key: `topic:${lateTopic.id}`, title: 'Late', body: 'Late?' }],
    })
    const lateJob = await requestEvalRun(admin.id, {
      evalSetId,
      promptVersionIds: [fixture.promptVersionId],
      attempts: 3,
    })
    const lateFetch = vi.fn<StructuredDecisionFetch>(async (_url, init) => {
      const body = JSON.parse(init?.body as string) as { input: string }
      const lateScore = body.input.includes('Late body') ? 0.92 : 0.1
      return makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          answers: body.input.includes('Late body')
            ? [{ name: `topic:${lateTopic.id}`, type: 'predicate', probability: lateScore }]
            : [
                { name: fixture.topicCandidateId, type: 'predicate', probability: 0.9 },
                { name: secondCandidateId, type: 'predicate', probability: 0.1 },
              ],
        }),
      )
    })
    await processEvalJob(lateJob, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch: lateFetch }),
    })
    const lateRun = (await listEvalRuns(admin.id, evalSetId)).results[0]!
    const lateCandidateId = await addTopicCandidate(
      fixture.classifierId,
      lateTopic.id,
      fixture.promptVersionId,
    )
    await expect(
      applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: lateRun.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: lateCandidateId,
      }),
    ).rejects.toMatchObject({ status: 409 })
    expect(
      await applyClassifierEvalThreshold(admin.id, {
        evalSetId,
        runId: lateRun.id,
        promptVersionId: fixture.promptVersionId,
        candidateId: lateCandidateId,
        override: { lower: 0.3, upper: 0.8 },
      }),
    ).toMatchObject({ outcome: 'changed' })

    // Omitting candidateKey calibrates solely from Candidate A's scores (not pooled with B).
    const appliedA = await applyClassifierEvalThreshold(admin.id, {
      evalSetId,
      runId: run.id,
      promptVersionId: fixture.promptVersionId,
      candidateId: fixture.topicCandidateId,
    })
    expect(appliedA).toMatchObject({
      outcome: 'changed',
      threshold: { effective_lower_threshold: 0.1501, effective_upper_threshold: 0.9499 },
    })
  })
})
