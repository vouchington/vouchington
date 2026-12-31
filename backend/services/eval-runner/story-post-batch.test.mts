import { createStoryPostSuite } from '@voucha/test-helpers/entities/eval-story-post'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { listEvalAttempts, listEvalRuns, scoreEvalRun } from '@services/evals'
import { claimEvalJob, checkpointEvalJob } from '@services/evals/job-store'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { makeEvalDue, retireEvalPrompt } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import {
  createStoryPostTestJudgePrompt,
  removeClassifierPromptVersion,
} from '@voucha/test-helpers/data-stores/psql/eval-runner-story-post'
import { response } from '@voucha/test-helpers/entities/eval-worker'
import { processEvalJob, requestEvalRun } from './index.mts'
import { STORY_POST_RUBRIC, type StoryPostRubricRuleKey } from './story-post.mts'

const validGeneration = {
  title: 'Grid Upgrade Approved By City Council',
  ai_summary_markdown:
    'City officials approved a major grid upgrade on Tuesday. Crews will begin substation work next spring.',
}

function judgeResponse(overrides: Partial<Record<StoryPostRubricRuleKey, boolean>> = {}) {
  const checks = Object.fromEntries(
    STORY_POST_RUBRIC.map(rule => [
      rule.key,
      { pass: overrides[rule.key] ?? true, reason: `evaluated ${rule.key}` },
    ]),
  )
  return {
    ...response('openai'),
    provider: 'openai' as const,
    model: 'gpt-6-luna',
    output: { checks },
  }
}

type JudgeMock = ReturnType<typeof judgeResponse>

describe('story_post batch runs, failure handling, and rubric scoring', () => {
  it('stops early on 2 judge errors and respects mid-judge spend cap and replay fence', async () => {
    const { admin, promptVersionId, evalSetId, caseId } = await createStoryPostSuite('anthropic')
    const errJob = await requestEvalRun(admin, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      pilotCaseId: caseId,
    })
    const errJudge = vi
      .fn<() => Promise<JudgeMock>>()
      .mockResolvedValueOnce({
        ...response('openai'),
        output: { invalid: true },
      } as unknown as JudgeMock)
      .mockRejectedValueOnce(new Error('judge down'))
    await processEvalJob(errJob, {
      checkCap: async () => null,
      pilot: async () => ({ ...response('anthropic'), output: validGeneration }),
      judge: errJudge,
    })
    expect(errJudge).toHaveBeenCalledTimes(2)
    const {
      results: [errRun],
    } = await listEvalRuns(admin, evalSetId)
    expect(errRun!.status).toBe('failed')
    expect(
      (await listEvalAttempts(admin, { evalSetId, runId: errRun!.id, promptVersionId, caseId }))
        .results[0],
    ).toMatchObject({ passed: null, error_kind: 'grader' })

    const capJob = await requestEvalRun(admin, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      pilotCaseId: caseId,
    })
    let capCalls = 0
    const capJudge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
    await processEvalJob(capJob, {
      checkCap: async () =>
        ++capCalls >= 3
          ? { reason: 'cap_exceeded', totalMicrounits: 2, dailyCapMicrounits: 1, day: '2026-10-10' }
          : null,
      pilot: async () => ({ ...response('anthropic'), output: validGeneration }),
      judge: capJudge,
    })
    expect(capJudge).toHaveBeenCalledTimes(1)
    expect(
      Number((await listEvalRuns(admin, evalSetId)).results[0]!.judge_cost_microunits),
    ).toBeGreaterThan(0)

    const replayJob = await requestEvalRun(admin, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      pilotCaseId: caseId,
    })
    const claimed = (await claimEvalJob(replayJob))!
    await checkpointEvalJob(
      {
        ...claimed,
        progress: {
          ...claimed.progress,
          phase: 'submitting',
          pendingJudge: [
            {
              prompt_version_id: promptVersionId,
              eval_case_id: caseId,
              attempt_number: 1,
              raw_output: validGeneration,
              cost_microunits: 10,
              unpriced: false,
              deterministic: { checks: {}, metrics: {} },
              judgeCostMicrounits: 5,
              judgeUnpriced: false,
              votes: [{ vote: 1, passed: true, checks: judgeResponse().output.checks }],
            },
          ],
        },
      },
      0,
    )
    const replayJudge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
    await processEvalJob(replayJob, { checkCap: async () => null, judge: replayJudge })
    expect(replayJudge).toHaveBeenCalledTimes(1)
    const {
      results: [replayRun],
    } = await listEvalRuns(admin, evalSetId)
    expect(
      (
        await listEvalAttempts(admin, {
          evalSetId,
          runId: replayRun!.id,
          promptVersionId,
          caseId,
        })
      ).results[0],
    ).toMatchObject({
      passed: true,
      grader_detail: { judge: { passes: 2, errors: 1, total_votes: 3 } },
    })
  })

  it.each(['anthropic', 'openai', 'gemini'] as const)(
    'batches generation across %s, grades via mocked judge, and scores rubric breakdown',
    async provider => {
      const { admin, promptVersionId, evalSetId, caseId } = await createStoryPostSuite(provider)
      const jobId = await requestEvalRun(admin, {
        evalSetId,
        promptVersionIds: [promptVersionId],
        attempts: 3,
      })
      await processEvalJob(jobId, {
        checkCap: async () => null,
        submit: async () => `${provider}-batch-1`,
      })
      await makeEvalDue(jobId)
      const judge = vi.fn<() => Promise<JudgeMock>>(async () =>
        judgeResponse({ concise_summary_structure: false }),
      )
      await processEvalJob(jobId, {
        checkCap: async () => null,
        poll: async (_, __, items) =>
          new Map(
            items.map(item => [
              item.id,
              {
                result: {
                  ...response(provider === 'openai' ? 'openai' : 'anthropic'),
                  provider,
                  output: item.request.parse(validGeneration),
                },
              },
            ]),
          ),
        judge,
      })
      expect(judge).toHaveBeenCalledTimes(4)
      const {
        results: [run],
      } = await listEvalRuns(admin, evalSetId)
      expect(run).toMatchObject({ status: 'completed', is_production_equivalent: false })
      const { results: attempts } = await listEvalAttempts(admin, {
        evalSetId,
        runId: run!.id,
        promptVersionId,
        caseId,
      })
      expect(attempts).toHaveLength(2)
      const scored = await scoreEvalRun(run!, [promptVersionId], run!.planned_cases, attempts)
      expect(scored.verdict).toBe('met')
      expect(scored.arms[0]?.rubric).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ rule: 'title_length', source: 'deterministic', rate: 1 }),
          expect.objectContaining({ rule: 'grounded_in_sources', source: 'judge', rate: 1 }),
          expect.objectContaining({ rule: 'concise_summary_structure', source: 'judge', rate: 0 }),
        ]),
      )
    },
  )

  it.each([
    ['valid generation', validGeneration],
    ['deterministic failure', { title: 'Short', ai_summary_markdown: 'Too short.' }],
  ] as const)(
    'closes cleanly without calling judge when custom judge prompt is retired mid-run (%s)',
    async (_label, output) => {
      const { admin, promptVersionId, evalSetId, caseId } = await createStoryPostSuite('anthropic')
      const customJudgeId = await createStoryPostTestJudgePrompt('6')
      onTestFinished(async () => {
        await removeEvalSet(evalSetId)
        await removeClassifierPromptVersion(customJudgeId)
      })
      const jobId = await requestEvalRun(admin, {
        evalSetId,
        promptVersionIds: [promptVersionId],
        attempts: 3,
        judgePromptVersionId: customJudgeId,
      })
      await processEvalJob(jobId, { checkCap: async () => null, submit: async () => 'paid-batch' })
      await retireEvalPrompt(customJudgeId)
      await makeEvalDue(jobId)
      const judge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
      await processEvalJob(jobId, {
        poll: async (_, __, items) =>
          new Map(items.map(item => [item.id, { result: { ...response('anthropic'), output } }])),
        judge,
      })
      expect(judge).not.toHaveBeenCalled()
      const {
        results: [run],
      } = await listEvalRuns(admin, evalSetId)
      expect(run!.status).toBe('cancelled')
      expect(Number(run!.agent_cost_microunits)).toBeGreaterThan(0)
      const { results: attempts } = await listEvalAttempts(admin, {
        evalSetId,
        runId: run!.id,
        promptVersionId,
        caseId,
      })
      expect(attempts.every(a => a.raw_output === null && a.error_kind === 'cancelled')).toBe(true)
    },
  )
})
