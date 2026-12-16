import { beginTransaction, write } from '@data-stores/psql'
import { caseDisplayLabels, restoreExpiredVerdicts } from './expired-verdicts.mts'
import { withRunLabels } from './run-labels.mts'
import assert from 'http-assert'
import { assertGlobalAdminEvalSet } from './authorization.mts'
import { readEvalHistory } from './history.mts'
import { scoreEvalRun } from './scoring.mts'
import { evalStoryChoiceThresholds } from './story-choice-thresholds.mts'
import { evalThresholds, incompleteThresholdSample } from './thresholds.mts'
import type { Attempt, EffectiveBounds } from './run-types.mts'

type Observation = Pick<
  Attempt,
  'prompt_version_id' | 'eval_case_id' | 'passed' | 'attempt_number' | 'candidate_scores'
> & {
  is_production_equivalent: boolean
  expected_labels: string[]
  grader_detail: unknown
  candidate_snapshot: { key: string; candidateId?: string }[]
}

async function observations(actor: string, setId: string, runId: string, promptId?: string) {
  // Retirement can hide a run and start draining attempts between the two reads.
  await using query = await beginTransaction({ isolationLevel: "repeatable read" })
  const { scope, page } = await readEvalHistory(actor, setId, { runId, limit: 1, query })
  const [run] = page.results
  assert(run, 404, 'Eval run unavailable')
  const hasArm = !promptId || run.arms.some(arm => arm.prompt_version_id === promptId)
  assert(hasArm, 404, 'Unknown eval arm')
  // The immutable roster bounds the read even when admission limits have since changed.
  const { rows } = await query<
    Omit<Observation, 'expected_labels'> & { expected_label_count: number }
  >(
    `/* evalObservations */
 SELECT arm.prompt_version_id, arm.is_production_equivalent, a.eval_case_id,
 a.has_passed AS passed,a.attempt_number,
 CASE WHEN $3::uuid IS NOT NULL THEN a.candidate_scores ELSE '{}'::jsonb END AS candidate_scores,
 CASE WHEN COALESCE(c.source_deleted_at, p.deleted_at, i.deleted_at) IS NULL THEN a.grader_detail ELSE NULL END AS grader_detail,
 CASE WHEN $3::uuid IS NOT NULL THEN c.candidate_snapshot ELSE '[]'::jsonb END AS candidate_snapshot,
 CASE WHEN $3::uuid IS NOT NULL THEN a.expected_label_count ELSE 0 END AS expected_label_count
 FROM eval_run_arms arm JOIN eval_attempts a ON a.eval_run_arm_id=arm.id
 JOIN eval_cases c ON c.eval_set_id=a.eval_set_id AND c.id=a.eval_case_id
 LEFT JOIN posts p ON p.id=c.source_post_id
 LEFT JOIN rss_feed_items i ON i.id=c.source_rss_feed_item_id
 WHERE arm.eval_set_id=$1 AND arm.eval_run_id=$2 AND ($3::uuid IS NULL OR arm.prompt_version_id=$3)
 ORDER BY arm.id,a.eval_case_id,a.attempt_number LIMIT $4`,
    [
      setId,
      run.id,
      promptId ?? null,
      run.planned_cases.length * run.attempts_per_arm * (promptId ? 1 : run.arms.length),
    ],
  )
  const observationsWithLabels = await withRunLabels(run.id, rows, { query })
  await query.commit()
  return { scope, run, rows: observationsWithLabels }
}

export async function evalRunDetail(actor: string, setId: string, runId: string) {
  const { run, rows } = await observations(actor, setId, runId)
  const { rows: labels } = await write<{ id: string; label: string }>(
    `/* evalCaseLabels */
    SELECT c.id,CASE WHEN COALESCE(c.source_deleted_at,p.deleted_at,i.deleted_at) IS NULL
       THEN left(coalesce(nullif(c.input_snapshot->>'title',''),c.input_snapshot->>'body'),100)
       ELSE '[source deleted]' END AS label
    FROM eval_cases c LEFT JOIN posts p ON p.id=c.source_post_id
    LEFT JOIN rss_feed_items i ON i.id=c.source_rss_feed_item_id
    WHERE c.eval_set_id=$1 AND c.id=ANY($2::uuid[]) ORDER BY c.id LIMIT $3`,
    [setId, run.planned_cases.map(c => c.id), run.planned_cases.length],
  )
  const { rows: versions } = await write<{ id: string; created_at: string }>(
    `/* evaluatedVersions */
    SELECT id,created_at FROM classifier_prompt_versions WHERE id=ANY($1::uuid[]) ORDER BY id LIMIT $2`,
    [run.arms.map(a => a.prompt_version_id), run.arms.length],
  )
  return {
    labels: caseDisplayLabels(run, labels),
    versions: Object.fromEntries(versions.map(v => [v.id, v.created_at])),
    status: run.status,
    score: await scoreEvalRun(
      run,
      run.arms.map(a => a.prompt_version_id),
      run.planned_cases,
      await restoreExpiredVerdicts(run, labels, rows),
    ),
  }
}

function boundCandidateId(
  candidate: Observation['candidate_snapshot'][number],
  effectiveBounds: EffectiveBounds | null | undefined,
): string | undefined {
  if (candidate.candidateId !== undefined) return candidate.candidateId
  const candidates = effectiveBounds?.candidates
  return candidates && Object.hasOwn(candidates, candidate.key)
    ? candidates[candidate.key]?.candidate_id
    : undefined
}

function filterRowsForCandidate(
  rows: readonly Observation[],
  effectiveBounds: EffectiveBounds | null | undefined,
  candidateId: string,
): { filtered: Observation[]; matchedScores: number } {
  let matchedScores = 0
  const filtered = rows.map(row => {
    const matchedKeys = new Set<string>()
    const otherKeys = new Set<string>()
    for (const candidate of row.candidate_snapshot) {
      const boundId = boundCandidateId(candidate, effectiveBounds)
      if (boundId === undefined) continue
      if (boundId === candidateId) matchedKeys.add(candidate.key)
      else otherKeys.add(candidate.key)
    }
    const candidate_scores: Record<string, number> = {}
    for (const [key, score] of Object.entries(row.candidate_scores)) {
      if (!matchedKeys.has(key) || otherKeys.has(key)) continue
      candidate_scores[key] = score
      matchedScores++
    }
    return { ...row, candidate_scores }
  })
  return { filtered, matchedScores }
}

function computeRunThresholdCurve(
  scope: Awaited<ReturnType<typeof observations>>['scope'],
  run: Awaited<ReturnType<typeof observations>>['run'],
  rows: readonly Observation[],
  promptId: string,
  candidateId?: string,
) {
  const incomplete = incompleteThresholdSample(
    run.planned_cases.length,
    rows,
    scope.precision_floor,
  )
  if (incomplete) return incomplete
  const effectiveBounds = run.arms.find(a => a.prompt_version_id === promptId)?.effective_bounds
  const boundCandidateIds = new Set<string>()
  for (const row of rows) {
    for (const candidate of row.candidate_snapshot) {
      const boundId = boundCandidateId(candidate, effectiveBounds)
      if (boundId !== undefined) boundCandidateIds.add(boundId)
    }
  }
  let scopedRows: readonly Observation[] = rows
  let suppressSuggestion = false
  if (candidateId !== undefined) {
    assert(boundCandidateIds.size > 0, 409, 'Threshold unavailable for this candidate and prompt')
    const { filtered, matchedScores } = filterRowsForCandidate(rows, effectiveBounds, candidateId)
    assert(matchedScores > 0, 409, 'Threshold unavailable for this candidate and prompt')
    scopedRows = filtered
  } else if (boundCandidateIds.size === 1) {
    const onlyCandidateId = [...boundCandidateIds][0]!
    scopedRows = filterRowsForCandidate(rows, effectiveBounds, onlyCandidateId).filtered
  } else if (boundCandidateIds.size > 1) {
    suppressSuggestion = true
  }
  const cases = scopedRows.map(row => ({
    id: row.eval_case_id,
    expected_labels: row.expected_labels,
  }))
  const curve =
    scope.grader_kind === 'story_choice'
      ? evalStoryChoiceThresholds(promptId, cases, scopedRows, scope.precision_floor)
      : evalThresholds(promptId, cases, scopedRows, scope.precision_floor)
  return suppressSuggestion
    ? { ...curve, suggestion: null, reason: 'candidate_required' as const }
    : curve
}

export async function evalRunThresholds(
  actor: string,
  setId: string,
  runId: string,
  promptId: string,
  candidateId?: string,
) {
  const { scope, run, rows } = await observations(actor, setId, runId, promptId)
  return computeRunThresholdCurve(scope, run, rows, promptId, candidateId)
}

export async function resolveApplicableEvalRunThreshold(
  actor: string,
  setId: string,
  runId: string,
  promptId: string,
  candidateId: string,
) {
  const { scope, run, rows } = await observations(actor, setId, runId, promptId)
  assertGlobalAdminEvalSet(scope)
  const { suggestion, reason } = computeRunThresholdCurve(scope, run, rows, promptId, candidateId)
  assert(reason !== 'incomplete_sample', 409, 'Incomplete eval sample')
  assert(suggestion, 409, 'No suggested threshold')
  return { classifierId: scope.classifier_id, suggestion }
}
