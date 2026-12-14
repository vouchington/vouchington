import { write } from '@data-stores/psql'
import { setClassifierCandidateThreshold } from '@services/classifiers/change-classifier-candidate-threshold'
import type { ClassifierThresholdOverride } from '@services/classifiers/threshold-validation'
import { loadRunThresholdChart } from '@services/evals/threshold-charts'
import assert from 'http-assert'

export type ApplyClassifierEvalThresholdInput = {
  evalSetId: string
  runId: string
  promptVersionId: string
  candidateId: string
  candidateKey?: string
  override?: ClassifierThresholdOverride
}

/** Apply a chart-suggested or admin-chosen threshold override through the classifier threshold service. */
export async function applyClassifierEvalThreshold(
  currentUserId: string,
  input: ApplyClassifierEvalThresholdInput,
) {
  const chart = await loadRunThresholdChart(currentUserId, {
    evalSetId: input.evalSetId,
    runId: input.runId,
    promptVersionId: input.promptVersionId,
    candidateKey: input.candidateKey,
  })
  assert(
    chart.isProductionEquivalent,
    409,
    'Only production-equivalent arms can calibrate thresholds',
  )
  const targetOverride = input.override ?? chart.suggestion
  assert(targetOverride, 409, 'No suggested threshold available')

  const { rows } = await write<{
    candidate_id: string
    active_prompt_version_id: string | null
  }>(
    `/* verifyClassifierEvalThresholdTarget */
     SELECT c.id AS candidate_id, p.id AS active_prompt_version_id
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

  const result = await setClassifierCandidateThreshold(
    currentUserId,
    { classifierId: chart.set.classifier_id, candidateId: input.candidateId },
    targetOverride,
  )
  return { ...result, chart }
}
