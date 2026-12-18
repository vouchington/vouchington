import type { EvalActor } from '@services/evals/authorization'
import { write } from '@data-stores/psql'
import { setClassifierCandidateThreshold } from '@services/classifiers/change-classifier-candidate-threshold'
import type { ClassifierThresholdOverride } from '@services/classifiers/threshold-validation'
import type { EffectiveBounds } from '@services/evals/run-types'
import { loadRunThresholdChart, type FrozenRunCandidate } from '@services/evals/threshold-charts'
import assert from 'http-assert'

export type ApplyClassifierEvalThresholdInput = {
  evalSetId: string
  runId: string
  promptVersionId: string
  candidateId: string
  candidateKey?: string
  override?: ClassifierThresholdOverride
}

type TargetRow = {
  candidate_id: string
  active_prompt_version_id: string | null
}

function candidateMatchesTarget(
  candidate: FrozenRunCandidate,
  targetId: string,
  effectiveBounds: EffectiveBounds | null,
): boolean {
  if (candidate.candidateId !== undefined) return candidate.candidateId === targetId
  return (
    effectiveBounds !== null &&
    Object.hasOwn(effectiveBounds.candidates, candidate.key) &&
    effectiveBounds.candidates[candidate.key]?.candidate_id === targetId
  )
}

function resolveExclusiveCandidateKeys(
  frozenCandidates: readonly FrozenRunCandidate[],
  targetId: string,
  effectiveBounds: EffectiveBounds | null,
) {
  const matched = new Set<string>()
  const other = new Set<string>()
  for (const candidate of frozenCandidates) {
    if (candidateMatchesTarget(candidate, targetId, effectiveBounds)) matched.add(candidate.key)
    else other.add(candidate.key)
  }
  const exclusiveKeys: string[] = []
  for (const key of matched) {
    if (!other.has(key)) exclusiveKeys.push(key)
  }
  return { matched, exclusiveKeys }
}

/** Apply a chart-suggested or admin-chosen threshold override through the classifier threshold service. */
export async function applyClassifierEvalThreshold(
  actor: EvalActor,
  input: ApplyClassifierEvalThresholdInput,
) {
  let chart = await loadRunThresholdChart(actor, {
    evalSetId: input.evalSetId,
    runId: input.runId,
    promptVersionId: input.promptVersionId,
    candidateKey: input.candidateKey,
  })
  assert(chart.reason !== 'incomplete_sample', 409, 'Incomplete eval sample')
  assert(
    chart.isProductionEquivalent,
    409,
    'Only production-equivalent arms can calibrate thresholds',
  )

  const { rows } = await write<TargetRow>(
    `/* verifyClassifierEvalThresholdTarget */
     SELECT c.id AS candidate_id,
       p.id AS active_prompt_version_id
     FROM classifier_candidates c
     LEFT JOIN classifier_prompt_versions p
       ON p.classifier_id = c.classifier_id
       AND p.activated_at IS NOT NULL
       AND p.deactivated_at IS NULL
       AND p.deleted_at IS NULL
     WHERE c.id = $1
       AND c.classifier_id = $2
       AND c.community_id IS NOT DISTINCT FROM $3::uuid
       AND c.deleted_at IS NULL
     LIMIT 1`,
    [input.candidateId, chart.set.classifier_id, chart.set.community_id],
  )
  const target = rows[0]
  if (!target) return { outcome: 'not_found' as const, chart }
  if (target.active_prompt_version_id !== input.promptVersionId) {
    return {
      outcome: 'conflict' as const,
      reason: 'Evaluated prompt version is not active',
      chart,
    }
  }

  const { matched, exclusiveKeys } = resolveExclusiveCandidateKeys(
    chart.frozenCandidates,
    target.candidate_id,
    chart.effectiveBounds,
  )
  if (input.candidateKey !== undefined) {
    assert(exclusiveKeys.includes(input.candidateKey), 400, 'Candidate key does not match target')
  }
  if (input.override === undefined) {
    const calibrationKey =
      input.candidateKey ?? (exclusiveKeys.length === 1 ? exclusiveKeys[0] : undefined)
    assert(
      calibrationKey,
      409,
      matched.size === 0
        ? 'No candidate score key found for threshold calibration'
        : 'Ambiguous candidate key for threshold calibration',
    )
    if (input.candidateKey === undefined) {
      chart = await loadRunThresholdChart(actor, {
        evalSetId: input.evalSetId,
        runId: input.runId,
        promptVersionId: input.promptVersionId,
        candidateKey: calibrationKey,
      })
    }
  }

  assert(chart.reason !== 'incomplete_sample', 409, 'Incomplete eval sample')
  const targetOverride = input.override ?? chart.suggestion
  assert(targetOverride, 409, 'No suggested threshold available')

  const result = await setClassifierCandidateThreshold(
    actor.id,
    { classifierId: chart.set.classifier_id, candidateId: input.candidateId },
    targetOverride,
  )
  return { ...result, chart }
}
