import { write, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import { withoutMfaRequiredRoles } from '@modules/utils/mfa-required-roles'
import type { PrivateUser } from '@voucha/types/entities/user'
import { getEvalConfig } from './config.mts'
import type { EvalJob } from './job-store.mts'

/**
 * Who is acting. The administrator role comes from the caller's session roles, which drop
 * `administrator` without a second factor, never from `user_roles`. Background jobs have no
 * session; they load the actor with `loadEvalJobActor`, which carries admission's decision.
 */
export type EvalActor = Pick<PrivateUser, 'id' | 'roles'>

/**
 * The actor for a queued job. No session exists there, so a staff role counts only when
 * admission used it (`administratorAdmitted`, written by the server) and the requester still
 * holds it.
 */
export async function loadEvalJobActor(
  job: Pick<EvalJob, 'requested_by_id' | 'progress'>,
  query: QueryExecutor = write,
) {
  const { rows } = await query<{ roles: string[] }>(
    `/* loadEvalJobActor */
     SELECT COALESCE(array_agg(rt.slug), '{}') AS roles FROM user_roles ur
     JOIN user_role_types rt ON rt.id = ur.role_type_id WHERE ur.user_id = $1`,
    [job.requested_by_id],
  )
  const stored = rows[0]?.roles ?? []
  const roles = job.progress.administratorAdmitted ? stored : withoutMfaRequiredRoles(stored)
  return { id: job.requested_by_id, roles } satisfies EvalActor
}

export async function authorizeEvalScope(
  actor: EvalActor,
  communityId: string | null,
  query: QueryExecutor = write,
  denial: 403 | 404 = 403,
  { allowDisabled = false }: { allowDisabled?: boolean } = {},
) {
  const { globalEnabled, moderatorEnabled } = getEvalConfig()
  assert(
    allowDisabled || (communityId === null ? globalEnabled : moderatorEnabled),
    404,
    denial === 404 ? 'Eval set unavailable' : 'Evals disabled',
  )
  const { rows } = await query<{ moderator: boolean }>(
    `/* authorizeEvalScope */
     SELECT EXISTS (
         SELECT 1 FROM community_members member
         WHERE member.community_id = $2 AND member.user_id = actor.id
           AND member.removed_at IS NULL AND member.role IN ('owner', 'moderator')
       ) AS moderator FROM users actor
     WHERE actor.id = $1 AND actor.deleted_at IS NULL
       AND ($2::uuid IS NULL OR EXISTS (
         SELECT 1 FROM communities WHERE id = $2 AND deleted_at IS NULL AND archived_at IS NULL
       ))`,
    [actor.id, communityId],
  )
  assert(
    communityId === null ? rows[0] && actor.roles?.includes('administrator') : rows[0]?.moderator,
    denial,
    denial === 404 ? 'Eval set unavailable' : 'Eval scope unavailable',
  )
  return communityId === null
}

export async function authorizeEvalSet(
  actor: EvalActor,
  evalSetId: string,
  { query = write }: { query?: QueryExecutor } = {},
) {
  const { rows } = await query<{
    id: string
    classifier_id: string
    classifier_primitive: 'noul' | 'choice' | 'score'
    community_id: string | null
    precision_floor: number
    grader_kind: string
    archived_at: Date | null
  }>(
    `/* authorizeEvalSet */
     SELECT e.id, e.classifier_id, c.primitive AS classifier_primitive, e.community_id,
       e.precision_floor, e.grader_kind, e.archived_at
     FROM eval_sets e JOIN classifiers c ON c.id = e.classifier_id
     WHERE e.id = $1 AND e.calibration_field IS NULL`,
    [evalSetId],
  )
  const set = rows[0]
  assert(set, 404, 'Eval set unavailable')
  const administrator = await authorizeEvalScope(actor, set.community_id, query, 404)
  return { ...set, administrator }
}

export type AuthorizedEvalSet = Awaited<ReturnType<typeof authorizeEvalSet>>

export function assertGlobalAdminEvalSet(scope: {
  administrator: boolean
  community_id: string | null
  archived_at: Date | null
}) {
  assert(
    scope.administrator && !scope.community_id && !scope.archived_at,
    403,
    'Administrator required',
  )
}
