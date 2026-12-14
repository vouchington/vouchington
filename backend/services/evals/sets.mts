import { authorizeEvalScope, type AuthorizedEvalSet } from './authorization.mts'
import { validatePrecisionFloor } from './precision-floor.mts'
import { write, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
type SetInput = {
  classifierId: string
  communityId: string | null
  precisionFloor?: number
  graderKind: 'classifier' | 'topics' | 'story_choice' | 'story_post'
}
export async function createEvalSet(currentUserId: string, input: SetInput) {
  return (await insertEvalSet(currentUserId, input, { query: write })).id
}

export async function insertEvalSet(
  currentUserId: string,
  input: SetInput,
  { query }: { query: QueryExecutor },
) {
  const administrator = await authorizeEvalScope(currentUserId, input.communityId, query)
  const { precisionFloor = 0.8 } = input
  validatePrecisionFloor(precisionFloor)
  assert(
    input.graderKind === 'classifier' || input.communityId === null,
    400,
    'Community sets require a classifier',
  )
  // lock-reason: prevents: restoring creator identity after deletion; writer: deleteUser.
  const { rows } = await query<Omit<AuthorizedEvalSet, 'administrator'>>(sql`/* createEvalSet */
    INSERT INTO eval_sets (classifier_id, community_id, grader_kind, created_by_id, precision_floor)
    SELECT id, ${input.communityId}, ${input.graderKind}, ${currentUserId}, ${precisionFloor}
    FROM classifiers CROSS JOIN fn_lock_active_user_for_mutation(${currentUserId})
    WHERE id = ${input.classifierId} AND deleted_at IS NULL
    AND (${input.communityId}::uuid IS NULL OR candidate_kind='community_prompt')
    RETURNING id, classifier_id, community_id, grader_kind, precision_floor`)
  assert(rows[0], 404, 'Classifier unavailable')
  return { ...rows[0], administrator }
}
