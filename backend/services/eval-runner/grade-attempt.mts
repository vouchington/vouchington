import type { ClassifierEvalPrimitive } from '@services/evals/admission-classifiers'
import type { EffectiveBounds } from '@services/evals/run-types'
import { gradeClassifierOutput } from './classifier-grader.mts'
import type { EvalSnapshot } from './render.mts'
import { gradeStoryChoice } from './story-choice.mts'
import { buildStoryPostGraderDetail } from './story-post.mts'
import { evaluateStoryPostDeterministic } from './story-post-deterministic.mts'
import { gradeTopics } from './topics.mts'

export function gradeEvaluatedOutput({
  snapshot,
  raw_output,
  cost,
  primitive,
  bounds,
}: {
  snapshot: EvalSnapshot
  raw_output: unknown
  cost: number | null
  primitive?: ClassifierEvalPrimitive
  bounds?: EffectiveBounds
}): {
  raw_output: unknown
  candidate_scores: Record<string, number>
  passed: boolean
  error_kind: null
  grader_detail: unknown
} {
  if (snapshot.grader_kind === 'topics') {
    const { passed, detail } = gradeTopics(snapshot, raw_output)
    return {
      raw_output,
      candidate_scores: {},
      passed,
      error_kind: null,
      grader_detail: { ...detail, unpriced: cost === null },
    }
  }
  if (snapshot.grader_kind === 'story_post') {
    const { passed, output, checks, metrics } = evaluateStoryPostDeterministic(snapshot, raw_output)
    return {
      raw_output: output,
      candidate_scores: {},
      passed,
      error_kind: null,
      grader_detail: buildStoryPostGraderDetail({ checks, metrics }, null, cost === null),
    }
  }
  if (!bounds) throw new TypeError('Missing classifier bounds')
  if (snapshot.grader_kind === 'story_choice') {
    const { candidate_scores, passed, detail } = gradeStoryChoice(
      snapshot,
      raw_output,
      bounds.default.lower,
    )
    return {
      raw_output,
      candidate_scores,
      passed,
      error_kind: null,
      grader_detail: { ...detail, unpriced: cost === null },
    }
  }
  const { passed, candidate_scores, detail } = gradeClassifierOutput(
    primitive ?? 'noul',
    snapshot,
    raw_output,
    bounds,
  )
  return {
    raw_output,
    candidate_scores,
    grader_detail: { ...detail, unpriced: cost === null },
    passed,
    error_kind: null,
  }
}
