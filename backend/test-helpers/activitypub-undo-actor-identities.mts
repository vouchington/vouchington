import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getActorUri } from '../modules/activitypub-uris/index.mts'
import { createFederatedUser } from './ap-inbox-activity-fixtures.mts'

export type UndoActorIdentityFact = {
  id: string
  actorId: string
  targetId: string
  confirmedAt: string | null
  terminalAt: string | null
}

/** Read retained activity identities without treating them as live authorization. */
export async function readUndoActorIdentityFactsForTest(
  query: TransactionQuery,
  activityUri: string,
  actorIds: readonly string[],
): Promise<UndoActorIdentityFact[]> {
  const { rows } = await query<UndoActorIdentityFact>(
    `/* readUndoActorIdentityFactsForTest */
     SELECT id, remote_actor_identity_id AS "actorId", target_user_id AS "targetId",
            confirmed_at::text AS "confirmedAt", undone_at::text AS "terminalAt"
     FROM activitypub_remote_follow_activities
     WHERE activity_id = $1::text AND remote_actor_identity_id = ANY($2::uuid[])
     ORDER BY remote_actor_identity_id, id LIMIT 10`,
    [activityUri, actorIds],
  )
  return rows
}

/** Read only the exact actor/target edge created by this regression's public dispatch. */
export async function hasActiveUndoActorEdgeForTest(
  query: TransactionQuery,
  actorId: string,
  targetId: string,
): Promise<boolean> {
  const { rows } = await query<{ active: boolean }>(
    `/* hasActiveUndoActorFollowForTest */
     SELECT EXISTS (
       SELECT 1 FROM relation__remote_actor__follow__user
       WHERE subject_id = $1::uuid AND object_id = $2::uuid AND deleted_at IS NULL
     ) AS active`,
    [actorId, targetId],
  )
  return rows[0]?.active ?? false
}

export async function createUndoActorTargetForTest() {
  const user = await createFederatedUser()
  return { id: user.id, uri: getActorUri(user.id) }
}

/** Observe the contender's Follow identity insert. */
export function observeUndoActorIdentityAttemptForTest(
  query: TransactionQuery,
  activityUri: string,
  attempted: () => void,
): TransactionQuery {
  return new Proxy(query, {
    apply(target, thisArgument, args: Parameters<TransactionQuery>) {
      const [statement, values] = args
      const text = typeof statement === 'string' ? statement : statement.text
      const parameters = values ?? (typeof statement === 'string' ? [] : statement.values)
      if (text.includes('/* reserveRemoteFollowCycle */') && parameters?.includes(activityUri))
        attempted()
      return Reflect.apply(target, thisArgument, args)
    },
  })
}

/** Erase only this committed race's exact URI, actor IDs, and target IDs after both writers close. */
export async function deleteUndoActorRaceFactsForTest(
  activityUri: string,
  owners: readonly { actorId: string; targetId: string }[],
): Promise<void> {
  const actorIds = owners.map(owner => owner.actorId)
  const targetIds = owners.map(owner => owner.targetId)
  await using query = await beginTransaction()
  await query(
    `/* deleteUndoActorRaceFollowEdgesForTest */
       DELETE FROM relation__remote_actor__follow__user relation
       WHERE relation.subject_id = ANY($2::uuid[]) AND relation.object_id = ANY($3::uuid[])
         AND relation.inbound_follow_activity_row_id IN (
           SELECT id FROM activitypub_remote_follow_activities
           WHERE activity_id = $1::text AND remote_actor_identity_id = ANY($2::uuid[])
             AND target_user_id = ANY($3::uuid[])
         )`,
    [activityUri, actorIds, targetIds],
  )
  await query(
    `/* deleteUndoActorRaceIdentitiesForTest */
     DELETE FROM activitypub_remote_follow_activities
     WHERE activity_id = $1::text AND remote_actor_identity_id = ANY($2::uuid[])
       AND target_user_id = ANY($3::uuid[])`,
    [activityUri, actorIds, targetIds],
  )
  await query.commit()
}
