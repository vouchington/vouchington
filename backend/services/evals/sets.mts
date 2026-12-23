import { authorizeEvalScope, type AuthorizedEvalSet, type EvalActor } from './authorization.mts'
import { validatePrecisionFloor } from './precision-floor.mts'
import { write, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
type SetInput = ({ classifierId: string } | { classifierSlug: string }) & {
  communityId: string | null
  precisionFloor?: number
  graderKind: 'classifier' | 'topics' | 'story_choice' | 'story_post'
}
export async function createEvalSet(actor: EvalActor, input: SetInput) {
  return (await insertEvalSet(actor, input, { query: write })).id
}

export async function insertEvalSet(
  actor: EvalActor,
  input: SetInput,
  { query }: { query: QueryExecutor },
) {
  const administrator = await authorizeEvalScope(actor, input.communityId, query)
  const { precisionFloor = 0.8 } = input
  validatePrecisionFloor(precisionFloor)
  assert(
    input.graderKind === 'classifier' || input.communityId === null,
    400,
    'Community sets require a classifier',
  )
  // lock-reason: prevents: restoring creator identity after deletion; writer: deleteOwnAccount and deleteUserAsStaff.
  const { rows } = await query<Omit<AuthorizedEvalSet, 'administrator'>>(sql`/* createEvalSet */
    WITH classifier AS (
      SELECT id, primitive
      FROM classifiers CROSS JOIN fn_lock_active_user_for_mutation(${actor.id})
      WHERE (id = ${'classifierId' in input ? input.classifierId : null}
        OR slug = ${'classifierSlug' in input ? input.classifierSlug : null})
        AND deleted_at IS NULL
        AND (${input.communityId}::uuid IS NULL OR candidate_kind = 'community_prompt')
      LIMIT 1
    ), inserted AS (
      INSERT INTO eval_sets (classifier_id, community_id, grader_kind, created_by_id, precision_floor)
      SELECT id, ${input.communityId}, ${input.graderKind}, ${actor.id}, ${precisionFloor}
      FROM classifier
      RETURNING id, classifier_id, community_id, grader_kind, precision_floor, archived_at
    )
    SELECT inserted.id, inserted.classifier_id, classifier.primitive AS classifier_primitive,
      inserted.community_id, inserted.grader_kind, inserted.precision_floor, inserted.archived_at
    FROM inserted JOIN classifier ON classifier.id = inserted.classifier_id`)
  assert(rows[0], 404, 'Classifier unavailable')
  return { ...rows[0], administrator }
}
