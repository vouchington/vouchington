import { write } from '@data-stores/psql'
import type { MembershipPlanSlug } from '@services/memberships/types'
import sql from 'sql-template-strings'
import { CONTRIBUTION_ADMISSION_REPLAY_RETENTION_MINUTES } from './admission-replay-retention.mts'
import { createContributionLimitExceededError } from './limits-helpers.mts'

const limits = { free: 10, plus: 50, pro: 100 }

export async function getVoteRelationQuota(
  actorId: string,
  isAdmin: boolean,
  plan: MembershipPlanSlug | null,
): Promise<{ used: number; limit: number }> {
  const { rows } = await write<{ used: number }>(sql`/* getVoteRelationQuota */
    SELECT count(*)::integer AS used
    FROM post_admission_quota_consumptions
    WHERE actor_user_id = ${actorId} AND source = 'vote_or_relation'
      AND committed_at > NOW() - INTERVAL '24 hours'`)
  const usage = rows[0]
  if (!usage) throw new Error('Vote and relation usage was not returned')
  return { used: usage.used, limit: isAdmin ? -1 : limits[plan ?? 'free'] }
}

// Internal admissions have no client replay key. Charge before the domain write, as for
// other best-effort limits. Concurrent statements can both observe the last slot.
export async function consumeVoteRelationQuota(
  actorId: string,
  isAdmin: boolean,
  plan: MembershipPlanSlug | null,
): Promise<void> {
  if (isAdmin) return
  const limit = limits[plan ?? 'free']
  const { rows } = await write<{ retry_seconds: number | null }>(sql`/* consumeVoteRelationQuota */
    WITH latest AS (
      SELECT committed_at
      FROM post_admission_quota_consumptions
      WHERE actor_user_id = ${actorId} AND source = 'vote_or_relation'
        AND committed_at > NOW() - INTERVAL '24 hours'
      ORDER BY committed_at DESC, reservation_id DESC
      LIMIT ${limit}
    ), full_window AS (
      SELECT CEIL(EXTRACT(EPOCH FROM MIN(committed_at) + INTERVAL '24 hours' - NOW()))::integer AS retry_seconds
      FROM latest HAVING COUNT(*) >= ${limit}
    ), reservation AS (
      INSERT INTO post_admission_reservations (
        actor_user_id, idempotency_key, intent_sha256, route, scope, committed_at,
        response, replay_metadata, committed_status, expires_at, retention_expires_at
      )
      SELECT ${actorId}, uuidv7(), encode(sha256('vote_or_relation'::bytea), 'hex'),
        'internal', 'internal', NOW(), '{}', '{"finalization":"complete"}', 'created',
        deadline, deadline
      FROM (SELECT NOW() + ${CONTRIBUTION_ADMISSION_REPLAY_RETENTION_MINUTES} * INTERVAL '1 minute' AS deadline) retention
      WHERE NOT EXISTS (SELECT 1 FROM full_window)
      RETURNING id, actor_user_id, committed_at
    ), charged AS (
      INSERT INTO post_admission_quota_consumptions (
        reservation_id, actor_user_id, source, committed_at, consumption_mode
      )
      SELECT id, actor_user_id, 'vote_or_relation', committed_at, 'daily_only' FROM reservation
      RETURNING reservation_id
    )
    SELECT retry_seconds FROM full_window
    UNION ALL SELECT NULL FROM charged`)
  const result = rows[0]
  if (!result) throw new Error('Vote and relation admission result was not returned')
  if (result.retry_seconds !== null)
    throw createContributionLimitExceededError(result.retry_seconds)
}
