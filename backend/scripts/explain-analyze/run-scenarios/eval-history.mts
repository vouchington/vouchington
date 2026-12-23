import { seedEvalHistory } from './seed-eval-history.mts'
import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { listEvalAttempts, listEvalRuns, recordEvalRun, scoreEvalRun } from '@services/evals'
import { getEvalSetThresholds, updateEvalSetPrecisionFloor } from '@services/evals/precision-floor'
import * as jobs from '@services/evals/job-store'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { classifierComparisonPromptVersions } from '../seed-data/classifier-human-vote-comparison.mts'

import { captureRetirementPage } from './eval-retention.mts'
const promptVersionId = classifierComparisonPromptVersions.community

export async function captureEvalHistory(
  setIds: string[],
  evalSetId: string,
  caseId: string,
  rowsPerSet: number,
  id: string,
) {
  await seedEvalHistory(setIds, rowsPerSet, promptVersionId)
  const claim = await captureDueEvalJobs(setIds, evalSetId, caseId, rowsPerSet, id)
  const run = {
    eval_set_id: evalSetId,
    attempts_per_arm: 3,
    is_complete_suite: false,
    planned_cases: claim.progress.plannedCases,
    status: 'completed' as const,
    byo_key_id: null,
    agent_cost_microunits: 60,
    judge_cost_microunits: 0,
    arms: claim.progress.arms,
  }
  const runId = await recordEvalRun(
    administratorActor(id),
    run,
    [1, 2, 3].map(attempt_number => ({
      prompt_version_id: promptVersionId,
      eval_case_id: caseId,
      attempt_number,
      raw_output: ['technology'],
      candidate_scores: { technology: 0.98 },
      passed: true,
      grader_detail: { matched: ['technology'] },
      cost_microunits: 20,
      error_kind: null,
    })),
    claim,
  )
  await write(
    '/* analyzeEvalHistory */ ANALYZE eval_run_case_labels, eval_runs, eval_run_arms, eval_attempts',
  )
  const count = setIds.length * rowsPerSet + 1
  const seededRows = {
    eval_run_case_labels: count,
    eval_runs: count,
    eval_run_arms: count,
    eval_attempts: count * 3,
    eval_cases: count,
  }
  registerScenarioContract('eval-run-page', {
    seededRows,
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_eval_runs__history'], noSort: true, maxRows: 11 },
      { kind: 'maxProcessedRows', relation: 'eval_run_arms', max: 11 },
    ],
  })
  await runAndCapture(
    'eval-run-page',
    async () => {
      const page = await listEvalRuns(administratorActor(id), evalSetId, {
        before: runId,
        limit: 10,
      })
      assert.equal(page.has_next_page, true)
      assert.equal(page.results.length, 10)
    },
    undefined,
    'listEvalRuns',
  )
  await updateEvalSetPrecisionFloor(administratorActor(id), evalSetId, 1)
  registerScenarioContract('eval-attempt-page', {
    seededRows,
    expectations: [{ kind: 'maxProcessedRows', relation: 'eval_attempts', max: 3 }],
  })
  await runAndCapture(
    'eval-attempt-page',
    async () => {
      const { results, has_next_page } = await listEvalAttempts(administratorActor(id), {
        evalSetId,
        runId,
        promptVersionId,
        caseId,
        limit: 2,
      })
      // A page of exclusively positive examples cannot calibrate a negative bound.
      const labels = [{ id: caseId, expected_labels: ['technology'] }]
      const chart = await getEvalSetThresholds(
        administratorActor(id),
        evalSetId,
        promptVersionId,
        labels,
        results,
      )
      assert.equal(chart.precisionFloor, 1)
      assert.equal(chart.upper[0]?.correct, 2)
      assert.equal(chart.reason, 'insufficient_evidence')
      assert.equal(has_next_page, true)
      // A paginated history response must never look like a full measurement.
      const partial = await scoreEvalRun(run, [promptVersionId], run.planned_cases, results)
      assert.equal(partial.verdict, 'undecided')
      assert.equal(partial.arms[0]!.rates, null)
      const numbers = results.map(row => row.attempt_number)
      assert.deepEqual(numbers, [3, 2])
    },
    undefined,
    'listEvalAttempts',
  )
  await captureRetirementPage(evalSetId, seededRows)
}

// Exercise the same claim and checkpoint the worker uses before a later delivery publishes.
async function captureDueEvalJobs(
  setIds: string[],
  evalSetId: string,
  caseId: string,
  rowsPerSet: number,
  actorId: string,
) {
  const id = await jobs.saveEvalJob(actorId, evalSetId, {
    arms: [
      {
        prompt_version_id: promptVersionId,
        provider: 'openai',
        model: 'gpt-6-luna',
        is_production_equivalent: true,
        provider_batch_ids: [],
      },
    ],
    plannedCases: [
      { id: caseId, expected_labels: ['technology'], priority: 'high', required: true },
    ],
    planned: 3,
    pilot: false,
    keyId: null,
    administratorAdmitted: true,
    armIndex: 0,
    round: 1,
    attempts: [],
    phase: 'ready',
  })
  const first = await jobs.claimEvalJob(id)
  assert(first)
  assert(await jobs.checkpointEvalJob(first, 0))
  // A ready backlog interleaved with future polls distinguishes a due-index walk from a full sort.
  await write(
    `/* seedEvalJobs */
     INSERT INTO eval_jobs (eval_set_id, requested_by_id, is_pilot, byo_key_id, progress, due_at)
     SELECT s.id, s.created_by_id, j.is_pilot, j.byo_key_id, j.progress, now() + (n % 2) * interval '1 day'
     FROM eval_sets s CROSS JOIN generate_series(1, $2::integer) n
     CROSS JOIN eval_jobs j WHERE s.id = ANY($1::uuid[]) AND j.id = $3`,
    [setIds, rowsPerSet, id],
  )
  await write('/* analyzeEvalJobs */ ANALYZE eval_jobs')
  registerScenarioContract('eval-job-due-page', {
    seededRows: { eval_jobs: setIds.length * rowsPerSet + 1, eval_sets: setIds.length },
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_eval_jobs__due'], noSort: true, maxRows: 25 },
    ],
  })
  await runAndCapture(
    'eval-job-due-page',
    async () => {
      const page = await jobs.listDueEvalJobs(25)
      assert.equal(page.length, 25)
      assert.equal(page[0], id)
    },
    undefined,
    'listDueEvalJobs',
  )
  const next = await jobs.claimEvalJob(id)
  assert(next)
  return next
}

/** The actor an administrator session with a second factor gives the eval services. */
function administratorActor(id: string) {
  return { id, roles: ['administrator'] }
}
