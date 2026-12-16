import { randomUUID } from 'node:crypto'
import {
  editEvalCost,
  editEvalVerdict,
  retainedEvalAttempts,
  removeEvalSet,
} from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { setEvalRssSource } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { insertTestPost } from '../../test-helpers/entities/posts.mts'
import { softDeleteTestRssFeedItem } from '../../test-helpers/entities/url-ranking.mts'
import { deletePost } from '../posts/delete.mts'
import { getPostByAny } from '../posts/get.mts'
import { deleteUser } from '../users/delete.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { saveEvalJob, claimEvalJob, checkpointEvalJob, listDueEvalJobs } from './job-store.mts'
import { evalConfig } from './config.mts'
import { listEvalRuns } from './history.mts'
import { listEvalAttempts, recordEvalRun } from './runs.mts'

const quote = 'Quoted source text'

async function comparison(kind: 'post' | 'rss' | 'custom' = 'custom') {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true, runs_per_set: 2 }),
  )
  const admin = await createTestUser({ administrator: true })
  const { id } = admin
  const { classifierId, promptVersionId, storyPromptVersionId, rssFeedItemId } =
    await createClassifierFixture()
  const evalSetId = await createEvalSet(id, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  if (kind === 'rss') await setEvalRssSource(rssFeedItemId, { title: quote })
  const sourceId =
    kind === 'post'
      ? await insertTestPost({
          createdById: id,
          slug: randomUUID(),
          title: quote,
          markdown: quote,
          privacy: 'private',
          broadcast: 'followers',
        })
      : rssFeedItemId
  const caseId = await addEvalCase(id, {
    evalSetId,
    source: kind === 'custom' ? { kind, title: 'Example', body: 'Input' } : { kind, id: sourceId },
    expectedLabels: ['yes'],
    priority: 'critical',
    required: true,
  })
  const arm = {
    prompt_version_id: promptVersionId,
    provider: 'openai' as const,
    model: 'resolved-model',
    provider_batch_ids: ['batch'],
    is_production_equivalent: false,
  }
  const run = {
    eval_set_id: evalSetId,
    attempts_per_arm: 3,
    is_complete_suite: false,
    planned_cases: [
      { id: caseId, expected_labels: ['yes'], priority: 'critical' as const, required: true },
    ],
    status: 'completed' as const,
    byo_key_id: randomUUID(),
    agent_cost_microunits: 42,
    judge_cost_microunits: 2,
    arms: [arm],
  }
  const attempt = {
    prompt_version_id: promptVersionId,
    eval_case_id: caseId,
    attempt_number: 1,
    raw_output: { label: 'yes' },
    candidate_scores: { yes: 0.72, no: 0.28 },
    passed: true,
    error_kind: null,
    grader_detail: { match: true },
    cost_microunits: 14,
  }
  return {
    admin,
    sourceId,
    id,
    evalSetId,
    caseId,
    promptVersionId,
    storyPromptVersionId,
    run,
    arm,
    attempt,
  }
}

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
    // Other suites may own every earlier slot in the global due page.
    expect(await listDueEvalJobs(1)).toHaveLength(1)
    const first = (await claimEvalJob(jobId))!
    expect(first).toMatchObject({ id: jobId, eval_set_id: evalSetId, revision: 1 })
    expect(await claimEvalJob(jobId)).toBeUndefined()
    expect(await checkpointEvalJob(first, 0)).toBe(true)
    const next = (await claimEvalJob(jobId))!
    expect(await checkpointEvalJob(first, 0)).toBe(false)
    await expect(recordEvalRun(id, run, [attempt], first)).rejects.toMatchObject({ status: 409 })
    await recordEvalRun(id, run, [attempt], next)
    expect(await claimEvalJob(jobId)).toBeUndefined()
    await expect(recordEvalRun(id, run, [attempt], next)).rejects.toMatchObject({ status: 409 })
    expect((await listEvalRuns(id, evalSetId)).results).toHaveLength(1)
  })

  it('rejects a restricted post in a global set with BYO but accepts it with a platform key', async () => {
    const { id, evalSetId, run, attempt } = await comparison('post')
    await expect(recordEvalRun(id, run, [attempt])).rejects.toMatchObject({ status: 400 })
    expect((await listEvalRuns(id, evalSetId)).results).toEqual([])
    const runId = await recordEvalRun(id, { ...run, byo_key_id: null }, [attempt])
    expect((await listEvalRuns(id, evalSetId)).results).toMatchObject([{ id: runId }])
  })

  it.each(['post', 'rss'] as const)(
    'redacts attempt text after %s deletion but retains scores and verdict',
    async kind => {
      const { admin, id, sourceId, evalSetId, caseId, promptVersionId, run, attempt } =
        await comparison(kind)
      const text = { raw_output: { quote }, grader_detail: { evidence: quote } }
      const runId = await recordEvalRun(id, { ...run, byo_key_id: null }, [{ ...attempt, ...text }])
      const input = { evalSetId, caseId, promptVersionId, runId }
      expect((await listEvalAttempts(id, input)).results).toMatchObject([text])
      if (kind === 'post') await deletePost(admin, (await getPostByAny(sourceId))!)
      else await softDeleteTestRssFeedItem(sourceId)
      expect((await listEvalAttempts(id, input)).results).toMatchObject([
        {
          raw_output: '[source deleted]',
          grader_detail: '[source deleted]',
          candidate_scores: attempt.candidate_scores,
          passed: true,
        },
      ])
    },
  )

  it('preserves per-candidate scores and errors and retires only history beyond the configured window', async () => {
    const { id, evalSetId, caseId, promptVersionId, run, attempt } = await comparison()
    const first = await recordEvalRun(id, run, [attempt])
    const second = await recordEvalRun(id, { ...run, status: 'failed' }, [
      attempt,
      {
        ...attempt,
        attempt_number: 2,
        passed: null,
        error_kind: 'provider',
        raw_output: null,
        candidate_scores: {},
      },
    ])
    const newest = await recordEvalRun(id, run, [attempt])
    const page = await listEvalRuns(id, evalSetId, { limit: 1 })
    expect(page).toMatchObject({
      results: [
        { id: newest, arms: run.arms, agent_cost_microunits: '42', judge_cost_microunits: '2' },
      ],
      has_next_page: true,
      next_cursor: newest,
    })
    expect(await listEvalRuns(id, evalSetId, { before: newest })).toMatchObject({
      results: [{ id: second, status: 'failed' }],
      has_next_page: false,
      next_cursor: null,
    })
    const input = { evalSetId, caseId, promptVersionId, runId: second }
    expect((await listEvalAttempts(id, input)).results).toMatchObject([
      { attempt_number: 2, passed: null, error_kind: 'provider' },
      { ...attempt, cost_microunits: '14' },
    ])
    expect((await listEvalAttempts(id, { ...input, runId: first })).results).toEqual([])
    expect(await retainedEvalAttempts(caseId)).toBe(3)
  })

  it('rolls the whole comparison back for invalid version, case or duplicate repetition', async () => {
    const { id, evalSetId, storyPromptVersionId, run, arm, attempt } = await comparison()
    await expect(
      recordEvalRun(
        id,
        { ...run, arms: [{ ...arm, prompt_version_id: storyPromptVersionId }] },
        [],
      ),
    ).rejects.toMatchObject({ code: '23503' })
    await expect(
      recordEvalRun(id, run, [{ ...attempt, eval_case_id: randomUUID() }]),
    ).rejects.toMatchObject({ status: 400 })
    await expect(recordEvalRun(id, run, [attempt, attempt])).rejects.toMatchObject({
      code: '23505',
    })
    expect((await listEvalRuns(id, evalSetId)).results).toEqual([])
  })

  it('rejects array-valued candidate scores at the database boundary', async () => {
    const { id, run, attempt } = await comparison()
    const scores = JSON.parse('{"yes":[0.7,0.2]}')
    await expect(
      recordEvalRun(id, run, [{ ...attempt, candidate_scores: scores }]),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'chk_eval_attempts__scores',
    })
  })

  it('keeps history but forgets the requester on account deletion', async () => {
    const { admin, evalSetId, run, attempt } = await comparison()
    const reader = await createTestUser({ administrator: true })
    const runId = await recordEvalRun(admin.id, run, [attempt])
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
      admin_enabled: false,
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
    const history = await listEvalRuns(reader.id, evalSetId)
    expect(history.results).toMatchObject([{ id: runId, requested_by_id: null }])
    expect(JSON.stringify(history)).not.toContain(admin.id)
  })

  it('retires the entire case and run graph with the owning set', async () => {
    const { id, evalSetId, caseId, run, attempt } = await comparison()
    await recordEvalRun(id, run, [attempt])
    await removeEvalSet(evalSetId)
    expect(await retainedEvalAttempts(caseId)).toBe(0)
  })

  it('rejects changes to stored costs and verdicts in Postgres', async () => {
    const { id, caseId, run, attempt } = await comparison()
    const runId = await recordEvalRun(id, run, [attempt])
    await expect(editEvalCost(runId)).rejects.toMatchObject({ code: '23514' })
    await expect(editEvalVerdict(caseId)).rejects.toMatchObject({ code: '23514' })
  })
})
