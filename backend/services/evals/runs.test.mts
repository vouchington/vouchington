import { loadEvalJobActor as actorOf } from '@services/evals/authorization'
import { loadRunThresholdChart } from './threshold-charts.mts'
import { evalRunThresholds, resolveApplicableEvalRunThreshold, evalRunDetail } from './results.mts'
import { expireEvalCases } from './deletion.mts'
import { addEvalCase } from './cases.mts'
import { comparison } from '../../test-helpers/entities/eval-comparison.mts'
import { randomUUID } from 'node:crypto'
import {
  editEvalCost,
  editEvalVerdict,
  retainedEvalAttempts,
  removeEvalSet,
} from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import {
  ageDeletedEvalCase,
  withEvalCaseTransaction,
  readStoredEvalCase,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { softDeleteTestRssFeedItem } from '../../test-helpers/entities/url-ranking.mts'
import { deletePost } from '../posts/delete.mts'
import { getPostByAny } from '../posts/get.mts'
import { deleteUser } from '../users/delete.mts'
import { prioritizeEvalJob } from '../../test-helpers/data-stores/psql/eval-job-expiry.mts'
import {
  saveEvalJob,
  deferEvalPoll,
  claimEvalJob,
  checkpointEvalJob,
  listDueEvalJobs,
} from './job-store.mts'
import { evalConfig } from './config.mts'
import { deleteRetiredEvalRunPage, startEvalRunRetirement } from './retention.mts'
import { listEvalRuns } from './history.mts'
import { listEvalAttempts, recordEvalRun } from './runs.mts'

describe('eval run history', () => {
  it('fences duplicate deliveries and atomically publishes the claimed comparison once', async () => {
    const { id, evalSetId, run, attempt } = await comparison()
    const jobId = await saveEvalJob(id, evalSetId, {
      arms: run.arms,
      plannedCases: run.planned_cases,
      planned: 3,
      pilot: false,
      keyId: run.byo_key_id,
      armIndex: 0,
      round: 1,
      attempts: [],
      phase: 'ready',
    })
    await prioritizeEvalJob(jobId)
    expect(await listDueEvalJobs(100)).toContain(jobId)
    const first = (await claimEvalJob(jobId))!
    expect(first).toMatchObject({ id: jobId, eval_set_id: evalSetId, revision: 1 })
    expect(await claimEvalJob(jobId)).toBeUndefined()
    expect(await checkpointEvalJob(first, 0)).toBe(true)
    const next = (await claimEvalJob(jobId))!
    expect(await checkpointEvalJob(first, 0)).toBe(false)
    expect(await deferEvalPoll(first)).toBe(false)
    await expect(recordEvalRun(await actorOf(id), run, [attempt], first)).rejects.toMatchObject({
      status: 409,
    })
    // Keep the roster valid so the missing case fails after consumption inside the transaction.
    const missing = randomUUID()
    await expect(
      recordEvalRun(
        await actorOf(id),
        { ...run, planned_cases: [{ ...run.planned_cases[0]!, id: missing }] },
        [{ ...attempt, eval_case_id: missing }],
        next,
      ),
    ).rejects.toMatchObject({ status: 400 })
    expect((await listEvalRuns(await actorOf(id), evalSetId)).results).toEqual([])
    await recordEvalRun(await actorOf(id), run, [attempt], next)
    expect(await claimEvalJob(jobId)).toBeUndefined()
    await expect(recordEvalRun(await actorOf(id), run, [attempt], next)).rejects.toMatchObject({
      status: 409,
    })
    expect((await listEvalRuns(await actorOf(id), evalSetId)).results).toHaveLength(1)
  })

  it('rejects a restricted post in a global set with BYO but accepts it with a platform key', async () => {
    const { id, evalSetId, run, attempt } = await comparison('post')
    await expect(recordEvalRun(await actorOf(id), run, [attempt])).rejects.toMatchObject({
      status: 400,
    })
    expect((await listEvalRuns(await actorOf(id), evalSetId)).results).toEqual([])
    const runId = await recordEvalRun(await actorOf(id), { ...run, byo_key_id: null }, [attempt])
    expect((await listEvalRuns(await actorOf(id), evalSetId)).results).toMatchObject([
      { id: runId },
    ])
  })

  it.each(['post', 'rss'] as const)(
    'redacts attempt text after %s deletion but retains scores and verdict',
    async kind => {
      const { admin, id, sourceId, evalSetId, caseId, promptVersionId, run, attempt, quote } =
        await comparison(kind)
      const text = { raw_output: { quote }, grader_detail: { evidence: quote } }
      const live = await addEvalCase(await actorOf(id), {
        evalSetId,
        source: { kind: 'custom', title: 'Live', body: 'Still available' },
        expectedLabels: ['yes'],
        priority: 'critical',
        required: true,
      })
      run.planned_cases.push({ ...run.planned_cases[0]!, id: live })
      const runId = await recordEvalRun(await actorOf(id), { ...run, byo_key_id: null }, [
        { ...attempt, ...text },
        { ...attempt, eval_case_id: live },
      ])
      const input = { evalSetId, caseId, promptVersionId, runId }
      expect((await listEvalAttempts(await actorOf(id), input)).results).toMatchObject([text])
      if (kind === 'post') await deletePost(admin, (await getPostByAny(sourceId))!)
      else await softDeleteTestRssFeedItem(sourceId)
      expect((await listEvalAttempts(await actorOf(id), input)).results).toMatchObject([
        {
          raw_output: '[source deleted]',
          grader_detail: '[source deleted]',
          candidate_scores: attempt.candidate_scores,
          passed: true,
        },
      ])
      const before = await evalRunDetail(await actorOf(id), evalSetId, runId)
      await withEvalCaseTransaction(async query => {
        await ageDeletedEvalCase(query, caseId, 89)
        await expireEvalCases(query, evalSetId)
        expect(await retainedEvalAttempts(caseId, query)).toBe(1)
        await ageDeletedEvalCase(query, caseId, 90)
        await expireEvalCases(query, evalSetId)
        await query.commit()
      })
      expect(await readStoredEvalCase(caseId)).toBeUndefined()
      expect(await retainedEvalAttempts(caseId)).toBe(0)
      const after = await evalRunDetail(await actorOf(id), evalSetId, runId)
      expect(after.score).toEqual(before.score)
      const unavailable = { reason: 'incomplete_sample', suggestion: null, lower: [], upper: [] }
      expect(
        await evalRunThresholds(await actorOf(id), evalSetId, runId, promptVersionId),
      ).toMatchObject(unavailable)
      expect(await loadRunThresholdChart(await actorOf(id), input)).toMatchObject(unavailable)
      await expect(
        resolveApplicableEvalRunThreshold(
          await actorOf(id),
          evalSetId,
          runId,
          promptVersionId,
          live,
        ),
      ).rejects.toThrow('Incomplete eval sample')
      expect(after.labels[live]).toBe('Live')
      expect(after.labels[caseId]).toBe('[source deleted]')
    },
  )

  it('converges after a cap reduction on an idle set and hides a run before draining it', async () => {
    const { id, evalSetId, caseId, promptVersionId, run, attempt } = await comparison()
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { runs_per_set: 3 }))
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })
    run.planned_cases[0]!.expected_labels.push('no')
    const first = await recordEvalRun(await actorOf(id), run, [
      attempt,
      { ...attempt, attempt_number: 2 },
    ])
    const second = await recordEvalRun(await actorOf(id), { ...run, status: 'failed' }, [
      attempt,
      {
        ...attempt,
        attempt_number: 2,
        passed: null,
        error_kind: 'provider',
        grader_detail: {
          diagnostic: {
            errors: [
              { code: 'invalid_request', status: 400, message: 'Private example' },
              { code: 'invalid_model' },
            ],
          },
        },
        raw_output: null,
        candidate_scores: {},
      },
    ])
    const detail = await evalRunDetail(await actorOf(id), evalSetId, second)
    expect(detail.failures).toEqual([
      'provider · HTTP 400 · invalid_request',
      'provider · invalid_model',
    ])
    const newest = await recordEvalRun(await actorOf(id), run, [attempt])
    const firstInput = { evalSetId, caseId, promptVersionId, runId: first }
    expect((await listEvalAttempts(await actorOf(id), firstInput)).results).toHaveLength(2)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        runs_per_set: 2,
        retirement_child_page_size: 1,
      }),
    )
    expect(await startEvalRunRetirement(evalSetId)).toBe(first)
    expect((await listEvalAttempts(await actorOf(id), firstInput)).results).toEqual([])
    const drain = () => deleteRetiredEvalRunPage(first)
    expect(await drain()).toEqual({ verdicts: 0, attempts: 1, labels: 0, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 1, labels: 0, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 1, attempts: 0, labels: 0, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 1, attempts: 0, labels: 0, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 0, arms: 1, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 1, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 1, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 0, arms: 0, runs: 1 })
    expect(await startEvalRunRetirement(evalSetId)).toBeUndefined()
    expect(await listEvalRuns(await actorOf(id), evalSetId, { limit: 1 })).toMatchObject({
      results: [
        { id: newest, arms: run.arms, agent_cost_microunits: '42', judge_cost_microunits: '2' },
      ],
      has_next_page: true,
      next_cursor: newest,
    })
    expect(await listEvalRuns(await actorOf(id), evalSetId, { before: newest })).toMatchObject({
      results: [{ id: second, status: 'failed', verdict: detail.score.verdict }],
      has_next_page: false,
      next_cursor: null,
    })
    const input = { evalSetId, caseId, promptVersionId, runId: second }
    expect((await listEvalAttempts(await actorOf(id), input)).results).toMatchObject([
      { attempt_number: 2, passed: null, error_kind: 'provider' },
      { ...attempt, cost_microunits: '14' },
    ])
    expect(await retainedEvalAttempts(caseId)).toBe(3)
  })

  it('rolls the whole comparison back for invalid version, case or duplicate repetition', async () => {
    const { id, evalSetId, storyPromptVersionId, run, arm, attempt } = await comparison()
    await expect(
      recordEvalRun(
        await actorOf(id),
        { ...run, arms: [{ ...arm, prompt_version_id: storyPromptVersionId }] },
        [],
      ),
    ).rejects.toMatchObject({ code: '23503' })
    await expect(
      recordEvalRun(await actorOf(id), run, [{ ...attempt, eval_case_id: randomUUID() }]),
    ).rejects.toMatchObject({ status: 400 })
    await expect(recordEvalRun(await actorOf(id), run, [attempt, attempt])).rejects.toMatchObject({
      code: '23505',
    })
    expect((await listEvalRuns(await actorOf(id), evalSetId)).results).toEqual([])
  })

  it('rejects array-valued candidate scores at the database boundary', async () => {
    const { id, run, attempt } = await comparison()
    const scores = JSON.parse('{"yes":[0.7,0.2]}')
    await expect(
      recordEvalRun(await actorOf(id), run, [{ ...attempt, candidate_scores: scores }]),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'chk_eval_attempts__scores',
    })
  })

  it('keeps history but forgets the requester on account deletion', async () => {
    const { admin, evalSetId, run, attempt } = await comparison()
    const reader = await createTestUser({ administrator: true })
    const runId = await recordEvalRun(admin, run, [attempt])
    const pending = await saveEvalJob(admin.id, evalSetId, {
      arms: run.arms,
      plannedCases: run.planned_cases,
      planned: 3,
      pilot: false,
      keyId: null,
      armIndex: 0,
      round: 1,
      attempts: [],
      phase: 'ready',
    })
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
      global_enabled: false,
    })
    try {
      expect(await claimEvalJob(pending)).toBeUndefined()
    } finally {
      restore()
    }
    const claimed = (await claimEvalJob(pending))!
    expect(claimed).toMatchObject({ id: pending, revision: 1, timed_out: false })
    expect(await checkpointEvalJob(claimed, 0)).toBe(true)
    await deleteUser(admin, admin)
    expect(await claimEvalJob(pending)).toBeUndefined()
    const history = await listEvalRuns(reader, evalSetId)
    expect(history.results).toMatchObject([{ id: runId, requested_by_id: null }])
    expect(JSON.stringify(history)).not.toContain(admin.id)
  })

  it('retires the entire case and run graph with the owning set', async () => {
    const { id, evalSetId, caseId, run, attempt } = await comparison()
    await recordEvalRun(await actorOf(id), run, [attempt])
    await removeEvalSet(evalSetId)
    expect(await retainedEvalAttempts(caseId)).toBe(0)
  })

  it('rejects changes to stored costs and verdicts in Postgres', async () => {
    const { id, caseId, run, attempt } = await comparison()
    const runId = await recordEvalRun(await actorOf(id), run, [attempt])
    await expect(editEvalCost(runId)).rejects.toMatchObject({ code: '23514' })
    await expect(editEvalVerdict(caseId)).rejects.toMatchObject({ code: '23514' })
  })
})
