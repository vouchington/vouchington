import { write } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { authorizeEvalSet } from './authorization.mts'
import { evalStoryChoiceThresholds } from './story-choice-thresholds.mts'
import { evalThresholds } from './thresholds.mts'

export function validatePrecisionFloor(value: number) {
  assert(
    Number.isFinite(value) && value >= 0 && value <= 1,
    400,
    'Expected a precision floor between zero and one',
  )
}

export async function updateEvalSetPrecisionFloor(
  currentUserId: string,
  evalSetId: string,
  precisionFloor: number,
) {
  await authorizeEvalSet(currentUserId, evalSetId)
  validatePrecisionFloor(precisionFloor)
  const { rowCount } = await write(sql`/* updateEvalSetPrecisionFloor */
    UPDATE eval_sets SET precision_floor = ${precisionFloor} WHERE id = ${evalSetId} AND archived_at IS NULL`)
  assert(rowCount, 404, 'Eval set unavailable')
}

export async function getEvalSetThresholds(
  currentUserId: string,
  evalSetId: string,
  promptVersionId: string,
  cases: Parameters<typeof evalThresholds>[1],
  attempts: Parameters<typeof evalThresholds>[2],
) {
  const set = await authorizeEvalSet(currentUserId, evalSetId)
  if (set.grader_kind === 'story_choice') {
    return evalStoryChoiceThresholds(promptVersionId, cases, attempts, set.precision_floor)
  }
  return evalThresholds(promptVersionId, cases, attempts, set.precision_floor)
}
