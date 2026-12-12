import { write } from '@data-stores/psql'
import assert from 'http-assert'
import { getEvalConfig } from './config.mts'

export async function authorizeEvalScope(currentUserId: string, communityId: string | null) {
  const { adminEnabled, moderatorEnabled } = getEvalConfig()
  assert(communityId === null ? adminEnabled : moderatorEnabled, 404, 'Evals disabled')
  const { rowCount } = await write(
    `/* authorizeEvalScope */
     SELECT 1 FROM users actor
     WHERE actor.id = $1 AND actor.deleted_at IS NULL
       AND ($2::uuid IS NULL OR EXISTS (
         SELECT 1 FROM communities WHERE id = $2 AND deleted_at IS NULL AND archived_at IS NULL
       ))
       AND (EXISTS (
         SELECT 1 FROM user_roles ur JOIN user_role_types rt ON rt.id = ur.role_type_id
         WHERE ur.user_id = actor.id AND rt.slug = 'administrator'
       ) OR EXISTS (
         SELECT 1 FROM community_members member
         WHERE member.community_id = $2 AND member.user_id = actor.id
           AND member.removed_at IS NULL AND member.role IN ('owner', 'moderator')
       ))`,
    [currentUserId, communityId],
  )
  assert(rowCount, 403, 'Eval scope unavailable')
}

export async function authorizeEvalSet(currentUserId: string, evalSetId: string) {
  const { rows } = await write<{ classifier_id: string; community_id: string | null }>(
    `/* authorizeEvalSet */
     SELECT classifier_id, community_id FROM eval_sets WHERE id = $1`,
    [evalSetId],
  )
  const set = rows[0]
  assert(set, 404, 'Eval set unavailable')
  await authorizeEvalScope(currentUserId, set.community_id)
  return set
}
