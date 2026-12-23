import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createEvalSet, listEvalAttempts, listEvalRuns } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { claimEvalJob, checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import type { LoadedJudgePrompt } from '@services/evals/judge-prompt'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import {
  createStoryPostTestClassifier,
  removeStoryPostTestClassifier,
} from '@voucha/test-helpers/data-stores/psql/eval-runner-story-post'
import { response } from '@voucha/test-helpers/entities/eval-worker'
import { addEvalCaseWithStoryPost, processEvalJob, requestEvalRun } from './index.mts'
import { STORY_POST_RUBRIC } from './story-post.mts'
import { judgePendingAttempts } from './story-post-judge.mts'

const validGeneration = {
  title: 'Grid Upgrade Approved By City Council',
  ai_summary_markdown:
    'City officials approved a major grid upgrade on Tuesday. Crews will begin substation work next spring.',
}

function judgeResponse() {
  const checks = Object.fromEntries(
    STORY_POST_RUBRIC.map(rule => [rule.key, { pass: true, reason: `evaluated ${rule.key}` }]),
  )
  return {
    ...response('openai'),
    provider: 'openai' as const,
    model: 'gpt-6-luna',
    output: { checks },
  }
}

type JudgeMock = ReturnType<typeof judgeResponse>

async function createSingleCaseSuite() {
  const admin = await createTestUser({ administrator: true })
  const { classifierId, promptVersionId } = await createStoryPostTestClassifier(
    `story-post-edges-${randomUUID()}`,
    'anthropic',
  )
  const evalSetId = await createEvalSet(admin, {
    classifierId,
    communityId: null,
    graderKind: 'story_post',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
    await removeStoryPostTestClassifier(classifierId, promptVersionId)
  })
  const caseId = await addEvalCaseWithStoryPost(admin, {
    evalSetId,
    source: { kind: 'custom', title: 'City Grid Plan', publishedAt: '2026-10-01T12:00:00Z' },
    expectedLabels: [],
    candidates: [
      {
        key: 'article_1',
        title: 'City Approves Grid Plan',
        body: 'Officials approved a grid upgrade in Tuesday voting.',
      },
    ],
    priority: 'medium',
    required: false,
  })
  return { admin, promptVersionId, evalSetId, caseId }
}

function makeFakeJob(pendingJudge: NonNullable<EvalJob['progress']['pendingJudge']>): EvalJob {
  const caseId = pendingJudge[0]?.eval_case_id ?? randomUUID()
  const promptVersionId = pendingJudge[0]?.prompt_version_id ?? randomUUID()
  return {
    id: randomUUID(),
    eval_set_id: randomUUID(),
    requested_by_id: randomUUID(),
    revision: 1,
    community_id: null,
    timed_out: false,
    receipts_expired: false,
    progress: {
      phase: 'judging',
      arms: [
        {
          prompt_version_id: promptVersionId,
          provider: 'anthropic',
          model: 'claude-test',
          provider_batch_ids: [],
          is_production_equivalent: false,
        },
      ],
      armIndex: 0,
      round: 1,
      planned: 3,
      completeSuite: false,
      keyId: null,
      administratorAdmitted: true,
      pilot: false,
      plannedCases: [{ id: caseId, expected_labels: [], priority: 'medium', required: false }],
      attempts: [],
      pendingJudge,
    },
  }
}

describe('story_post judge paging, edge guards, and invalid batch outputs', () => {
  it('handles already-decided items and decision paging', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        global_enabled: true,
        decisions_page_size: 1,
      }),
    )
    const { admin, promptVersionId, evalSetId, caseId } = await createSingleCaseSuite()
    const jobId = await requestEvalRun(admin, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      attempts: 3,
    })
    const claimed = (await claimEvalJob(jobId))!
    const { checks } = judgeResponse().output
    await checkpointEvalJob(
      {
        ...claimed,
        progress: {
          ...claimed.progress,
          phase: 'judging',
          pendingJudge: [
            {
              prompt_version_id: promptVersionId,
              eval_case_id: caseId,
              attempt_number: 1,
              raw_output: validGeneration,
              cost_microunits: 10,
              unpriced: false,
              deterministic: { checks: {}, metrics: {} },
              judgeCostMicrounits: 0,
              judgeUnpriced: false,
              votes: [
                { vote: 1, passed: true, checks },
                { vote: 2, passed: true, checks },
              ],
            },
            {
              prompt_version_id: promptVersionId,
              eval_case_id: caseId,
              attempt_number: 2,
              raw_output: validGeneration,
              cost_microunits: 10,
              unpriced: false,
              deterministic: { checks: {}, metrics: {} },
              judgeCostMicrounits: 0,
              judgeUnpriced: false,
              votes: [],
            },
          ],
        },
      },
      0,
    )
    const judge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
    await processEvalJob(jobId, { checkCap: async () => null, judge })
    expect(judge).toHaveBeenCalledTimes(1)

    await makeEvalDue(jobId)
    await processEvalJob(jobId, { checkCap: async () => null, judge })
    expect(judge).toHaveBeenCalledTimes(2)

    const {
      results: [run],
    } = await listEvalRuns(admin, evalSetId)
    expect(run!.status).toBe('completed')
    const { results: attempts } = await listEvalAttempts(admin, {
      evalSetId,
      runId: run!.id,
      promptVersionId,
      caseId,
    })
    expect(attempts).toHaveLength(2)
    expect(attempts.every(a => a.passed === true)).toBe(true)
  })

  it('handles empty pending judge list and missing case snapshots in judgePendingAttempts', async () => {
    const judgePrompt: LoadedJudgePrompt = {
      id: randomUUID(),
      prompt: 'judge prompt',
      provider: 'openai',
      model: 'gpt-6-luna',
    }
    const emptyJob = makeFakeJob([])
    expect(await judgePendingAttempts(emptyJob, judgePrompt, [], {})).toBe(true)
    expect(emptyJob.progress.phase).toBe('graded')

    const missingJob = makeFakeJob([
      {
        prompt_version_id: randomUUID(),
        eval_case_id: randomUUID(),
        attempt_number: 1,
        raw_output: validGeneration,
        cost_microunits: 10,
        unpriced: false,
        deterministic: { checks: {}, metrics: {} },
        judgeCostMicrounits: 0,
        judgeUnpriced: false,
        votes: [],
      },
    ])
    expect(
      await judgePendingAttempts(missingJob, judgePrompt, [], { checkCap: async () => null }),
    ).toBe(true)
    expect(missingJob.progress.phase).toBe('graded')
    expect(missingJob.progress.pendingJudge).toEqual([])
    expect(missingJob.progress.attempts[0]).toMatchObject({ passed: null, error_kind: 'grader' })
  })

  it('records invalid_output when batch poll returns unparseable story post output', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const { admin, promptVersionId, evalSetId, caseId } = await createSingleCaseSuite()
    const jobId = await requestEvalRun(admin, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      attempts: 3,
    })
    const judge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
    const poll = async (_: unknown, __: unknown, items: readonly { id: string }[]) =>
      new Map(
        items.map(item => [
          item.id,
          { result: { ...response('anthropic'), output: { invalid: true } } },
        ]),
      )
    await processEvalJob(jobId, { checkCap: async () => null, submit: async () => 'bad-batch-1' })
    await makeEvalDue(jobId)
    await processEvalJob(jobId, { checkCap: async () => null, poll, judge })
    await makeEvalDue(jobId)
    await processEvalJob(jobId, { checkCap: async () => null, submit: async () => 'bad-batch-2' })
    await makeEvalDue(jobId)
    await processEvalJob(jobId, { checkCap: async () => null, poll, judge })

    expect(judge).not.toHaveBeenCalled()
    const {
      results: [run],
    } = await listEvalRuns(admin, evalSetId)
    expect(run).toBeDefined()
    const { results: attempts } = await listEvalAttempts(admin, {
      evalSetId,
      runId: run!.id,
      promptVersionId,
      caseId,
    })
    expect(attempts).toHaveLength(3)
    expect(attempts.every(a => a.passed === null && a.error_kind === 'invalid_output')).toBe(true)
  })
})
