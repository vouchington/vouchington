import { write } from '../../data-stores/psql/index.mts'

/**
 * The actor a fully verified session would give the eval services: every role the user holds.
 * Queued jobs load theirs with `loadEvalJobActor`.
 */
export async function loadTestEvalActor(userId: string) {
  const { rows } = await write<{ roles: string[] }>(
    `/* loadTestEvalActor */
     SELECT COALESCE(array_agg(rt.slug), '{}') AS roles FROM user_roles ur
     JOIN user_role_types rt ON rt.id = ur.role_type_id WHERE ur.user_id = $1`,
    [userId],
  )
  return { id: userId, roles: rows[0]?.roles ?? [] }
}
