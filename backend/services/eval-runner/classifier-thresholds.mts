import { write } from '@data-stores/psql'
import { setClassifierCandidateThreshold } from '@services/classifiers/change-classifier-candidate-threshold'
import type { ClassifierThresholdOverride } from '@services/classifiers/threshold-validation'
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
  topic_id: string | null
  story_id: string | null
  topic_slug: string | null
}

function candidateMatchesTarget(candidate: FrozenRunCandidate, target: TargetRow): boolean {
  if (candidate.candidateId !== undefined) return candidate.candidateId === target.candidate_id
  const tokens = [target.candidate_id]
  if (target.topic_id) tokens.push(target.topic_id, `topic:${target.topic_id}`)
  if (target.topic_slug) tokens.push(`topic:${target.topic_slug}`)
  if (target.story_id) tokens.push(target.story_id, `story:${target.story_id}`)
  return tokens.includes(candidate.key)
}

function resolveExclusiveCandidateKeys(
  frozenCandidates: readonly FrozenRunCandidate[],
  target: TargetRow,
) {
  const matched = new Set<string>()
  const other = new Set<string>()
  for (const candidate of frozenCandidates) {
    if (candidateMatchesTarget(candidate, target)) matched.add(candidate.key)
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
  currentUserId: string,
  input: ApplyClassifierEvalThresholdInput,
) {
  let chart = await loadRunThresholdChart(currentUserId, {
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

  const { rows } = await write<TargetRow>(
    `/* verifyClassifierEvalThresholdTarget */
     SELECT c.id AS candidate_id,
       p.id AS active_prompt_version_id,
       c.topic_id,
       c.story_id,
       topic.slug AS topic_slug
     FROM classifier_candidates c
     LEFT JOIN classifier_prompt_versions p
       ON p.classifier_id = c.classifier_id
       AND p.activated_at IS NOT NULL
       AND p.deactivated_at IS NULL
       AND p.deleted_at IS NULL
     LEFT JOIN topics topic
       ON topic.id = c.topic_id
       AND topic.deleted_at IS NULL
       AND topic.merged_into_topic_id IS NULL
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

  const { matched, exclusiveKeys } = resolveExclusiveCandidateKeys(chart.frozenCandidates, target)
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
      chart = await loadRunThresholdChart(currentUserId, {
        evalSetId: input.evalSetId,
        runId: input.runId,
        promptVersionId: input.promptVersionId,
        candidateKey: calibrationKey,
      })
    }
  }

  const targetOverride = input.override ?? chart.suggestion
  assert(targetOverride, 409, 'No suggested threshold available')

  const result = await setClassifierCandidateThreshold(
    currentUserId,
    { classifierId: chart.set.classifier_id, candidateId: input.candidateId },
    targetOverride,
  )
  return { ...result, chart }
}
