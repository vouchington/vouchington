import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import type { Dependencies } from './dispatch.mts'
import { describe, it, expect, onTestFinished, vi } from 'vitest'
import { createEvalSet } from '@services/evals/sets'
import { listEvalAttempts, listEvalRuns, scoreEvalRun } from '@services/evals'
import { updateEvalCaseExpectedLabels } from '@services/evals/case-labels'
import { evalRunDetail } from '@services/evals/results'
import { autotaggerPaidLimitsConfig } from '@services/autotagger/limits-config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  createAutotaggerPostFixture,
  createNearbyTopic,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/autotagger-fixture'
import { makeEvalDue, productionEffects } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { setup, response } from '@voucha/test-helpers/entities/eval-worker'
import { addEvalCaseWithTopics, processEvalJob, requestEvalRun } from './index.mts'
import { gradeTopics } from './topics.mts'
import type { EvalSnapshot } from './render.mts'

const snapshot: EvalSnapshot = {
  id: 'case',
  input_snapshot: { title: 'Test', body: '' },
  expected_labels: ['a', 'b'],
  candidate_snapshot: [
    { key: 'a', title: 'A', body: '' },
    { key: 'b', title: 'B', body: '' },
    { key: 'c', title: 'C', body: '', topicRole: 'acceptable' },
    { key: 'd', title: 'D', body: '', topicRole: 'forbidden' },
    { key: 'e', title: 'E', body: '' },
  ],
}
describe('topic sets', () => {
  it.each([
    { ids: ['b', 'a'], pass: true },
    { ids: ['a', 'b', 'c', 'c'], pass: true },
    { ids: ['a', 'c'], pass: false },
    { ids: ['a', 'b', 'd'], pass: false },
    { ids: ['a', 'b', 'e'], pass: false },
    { ids: ['a', 'b', 'unknown'], pass: false },
  ])('grades $ids as $pass', ({ ids, pass }) => {
    expect(gradeTopics(snapshot, { topic_ids: ids }).passed).toBe(pass)
  })
  it('distinguishes an empty submission from invalid output', () => {
    expect(gradeTopics({ ...snapshot, expected_labels: [] }, { topic_ids: [] }).passed).toBe(true)
    expect(() => gradeTopics(snapshot, { topic_ids: [3] })).toThrow(TypeError)
  })
  it('scores optional choices, missed requirements and forbidden picks separately', async () => {
    const results = [
      ['a', 'c', 'd'],
      ['a', 'b'],
    ].map((topic_ids, index) => {
      const { passed, detail } = gradeTopics(snapshot, { topic_ids })
      return {
        eval_case_id: 'case',
        prompt_version_id: 'arm',
        attempt_number: index + 1,
        passed,
        grader_detail: detail,
      }
    })
    expect(results[0]?.grader_detail).toMatchObject({ missing: ['b'], forbidden: ['d'] })
    const score = await scoreEvalRun(
      {
        status: 'completed',
        is_complete_suite: true,
        attempts_per_arm: 2,
        arms: [{ provider: 'anthropic', prompt_version_id: 'arm' }],
      },
      ['arm'],
      [{ id: 'case', priority: 'medium', required: false }],
      results,
    )
    expect(score.arms[0]?.topics).toMatchObject([
      { topic: 'a', precision: 1, recall: 1 },
      { topic: 'b', precision: 1, recall: 0.5 },
      { topic: 'c', precision: 1, recall: null },
      { topic: 'd', precision: 0, recall: null },
    ])
  })
  it('persists custom labels and reports a forbidden choice on a pilot', async () => {
    const { id, classifierId, request } = await setup(true)
    const evalSetId = await createEvalSet(await loadTestEvalActor(id), {
      classifierId,
      communityId: null,
      graderKind: 'topics',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })
    const input = {
      evalSetId,
      source: { kind: 'custom', title: 'Fruit', body: 'Orange' },
      priority: 'high',
      required: false,
      expectedLabels: ['a'],
      acceptableLabels: ['c'],
      forbiddenLabels: ['d'],
      candidates: snapshot.candidate_snapshot,
    } as const
    await expect(
      addEvalCaseWithTopics(await loadTestEvalActor(id), { ...input, forbiddenLabels: ['c'] }),
    ).rejects.toMatchObject({ status: 400 })
    const caseId = await addEvalCaseWithTopics(await loadTestEvalActor(id), input)
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      evalSetId,
      pilotCaseId: caseId,
    })
    await processEvalJob(job, {
      checkCap: async () => null,
      pilot: async () => ({ ...response(), output: { topic_ids: ['a', 'c', 'd'] } }),
    })
    const {
      results: [run],
    } = await listEvalRuns(await loadTestEvalActor(id), evalSetId)
    const { results } = await listEvalAttempts(await loadTestEvalActor(id), {
      evalSetId,
      caseId,
      runId: run!.id,
      promptVersionId: request.promptVersionIds[0]!,
    })
    expect(results).toMatchObject([
      { passed: false, grader_detail: { unexpected: ['d'], forbidden: ['d'], missing: [] } },
    ])
    const detail = await evalRunDetail(await loadTestEvalActor(id), evalSetId, run!.id)
    expect(detail.topicNames).toEqual({ a: 'A', b: 'B', c: 'C', d: 'D', e: 'E' })
    await updateEvalCaseExpectedLabels(await loadTestEvalActor(id), evalSetId, caseId, ['b'])
    await expect(
      updateEvalCaseExpectedLabels(await loadTestEvalActor(id), evalSetId, caseId, ['c']),
    ).rejects.toMatchObject({
      status: 400,
    })
  })
  it.each(['anthropic', 'openai', 'gemini'] as const)(
    'batches frozen post topics with %s',
    async provider => {
      const { id, classifierId, request } = await setup(
        true,
        provider === 'gemini' ? 'flash' : provider,
      )
      const evalSetId = await createEvalSet(await loadTestEvalActor(id), {
        classifierId,
        communityId: null,
        graderKind: 'topics',
      })
      onTestFinished(async () => {
        await removeEvalSet(evalSetId)
      })
      onTestFinished(
        overrideDynamicConfigFieldsForTest(autotaggerPaidLimitsConfig, { post_plus_max_topics: 1 }),
      )
      const { post, embedding } = await createAutotaggerPostFixture({ topicCount: 0 })
      const topic = await createNearbyTopic(embedding, 0.05)
      const caseId = await addEvalCaseWithTopics(await loadTestEvalActor(id), {
        evalSetId,
        source: { kind: 'post', id: post.id },
        expectedLabels: [topic.id],
        priority: 'medium',
        required: false,
      })
      const before = await productionEffects(post.id)
      const newer = await createNearbyTopic(embedding, 0.001)
      const job = await requestEvalRun(await loadTestEvalActor(id), {
        ...request,
        evalSetId,
        attempts: 3,
      })
      const submit = vi.fn<NonNullable<Dependencies['submit']>>(async () => 'topics-batch')
      await processEvalJob(job, { checkCap: async () => null, submit })
      const inputs = submit.mock.calls.flatMap(([, items]) => items.map(item => item.request.input))
      expect(inputs).toHaveLength(3)
      expect(inputs[0]).toContain(topic.name)
      expect(inputs[0]).toContain(topic.id)
      expect(inputs[0]).not.toContain(newer.id)
      await makeEvalDue(job)
      await processEvalJob(job, {
        poll: async (_, __, items) =>
          new Map(
            items.map(item => [
              item.id,
              {
                result: {
                  ...response(),
                  provider,
                  output: item.request.parse({ topic_ids: [topic.id, topic.id] }),
                },
              },
            ]),
          ),
      })
      const {
        results: [run],
      } = await listEvalRuns(await loadTestEvalActor(id), evalSetId)
      expect(run).toMatchObject({ status: 'completed', is_production_equivalent: false })
      const promptVersionId = request.promptVersionIds[0]!
      const { results } = await listEvalAttempts(await loadTestEvalActor(id), {
        caseId,
        evalSetId,
        runId: run!.id,
        promptVersionId,
      })
      expect(await productionEffects(post.id)).toEqual(before)
      expect(results).toHaveLength(3)
      expect(results[0]).toMatchObject({
        passed: true,
        candidate_scores: {},
        raw_output: { topic_ids: [topic.id, topic.id] },
        grader_detail: { selected: [topic.id] },
      })
      const score = await scoreEvalRun(run!, [promptVersionId], run!.planned_cases, results)
      expect(score.arms[0]?.topics).toMatchObject([
        { topic: topic.id, precision: 1, recall: 1, found: 3 },
      ])
    },
  )
})
