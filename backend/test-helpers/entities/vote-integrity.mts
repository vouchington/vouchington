import { read, write, type QueryOptions, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type TestVoteWeightPenalty = {
  id: string
  user_id: string
  penalty_multiplier: number
  reason: string
  created_by_id: string
  revoked_at: Date | null
  source_hostname_id?: string | null
  source_hostname_block_id?: string | null
}

export async function getTestPenaltiesByFlagId(flagId: string): Promise<TestVoteWeightPenalty[]> {
  const { rows } = await read(sql`/* getTestPenaltiesByFlagId */
    SELECT id, user_id, penalty_multiplier, reason, created_by_id, revoked_at
    FROM vote_weight_penalties
    WHERE source_flag_id = ${flagId}
  `)
  return rows as TestVoteWeightPenalty[]
}

export async function getTestPenaltiesByHostnameId(
  hostnameId: string,
): Promise<TestVoteWeightPenalty[]> {
  const { rows } = await read(sql`/* getTestPenaltiesByHostnameId */
    SELECT id, user_id, penalty_multiplier, reason, created_by_id, revoked_at,
      source_hostname_id, source_hostname_block_id
    FROM vote_weight_penalties
    WHERE source_hostname_id = ${hostnameId}
  `)
  return rows as TestVoteWeightPenalty[]
}

export async function getTestPenaltiesByPostId(
  postId: string,
  userId?: string,
): Promise<TestVoteWeightPenalty[]> {
  if (userId) {
    const { rows } = await read(sql`/* getTestPenaltiesByPostId */
      SELECT id, user_id, penalty_multiplier, reason, created_by_id, revoked_at
      FROM vote_weight_penalties
      WHERE source_post_id = ${postId}
        AND user_id = ${userId}
    `)
    return rows as TestVoteWeightPenalty[]
  }
  const { rows } = await read(sql`/* getTestPenaltiesByPostId */
    SELECT id, user_id, penalty_multiplier, reason, created_by_id, revoked_at
    FROM vote_weight_penalties
    WHERE source_post_id = ${postId}
  `)
  return rows as TestVoteWeightPenalty[]
}

export async function getTestPenaltiesByUserId(userId: string): Promise<TestVoteWeightPenalty[]> {
  const { rows } = await read(sql`/* getTestPenaltiesByUserId */
    SELECT id, user_id, penalty_multiplier, reason, created_by_id, revoked_at
    FROM vote_weight_penalties
    WHERE user_id = ${userId}
    ORDER BY id DESC
  `)
  return rows as TestVoteWeightPenalty[]
}

/**
 * Inserts a vote event directly into post_votes for testing detection services.
 * Uses a real postId (with FK constraint) and arbitrary ip/device/session values.
 */
export async function insertTestPostVote(
  postId: string,
  userId: string,
  ipAddress: string,
  score: number | null,
  id?: string,
  query?: TransactionQuery,
): Promise<void> {
  await write(
    sql`/* insertTestPostVote */
    INSERT INTO post_votes (id, post_id, user_id, score, score_is_neutral, ip_address)
    VALUES (COALESCE(${id}::uuid, uuidv7()), ${postId}, ${userId}, ${score}, ${score === 0}, ${ipAddress}::inet)
  `,
    { query },
  )
}

export async function getTestVoteIntegrityFlagTypesByPostId(postId: string): Promise<string[]> {
  const { rows } = await write<{
    flag_type: string
  }>(sql`/* getTestVoteIntegrityFlagTypesByPostId */
    SELECT flag_type FROM vote_integrity_flags WHERE post_id = ${postId}
  `)
  return rows.map(row => row.flag_type)
}

export async function insertTestVoteWeightPenalty(
  userId: string,
  createdById: string,
  penaltyMultiplier = 0.2,
): Promise<string> {
  return insertTestVoteWeightPenaltyRecord({ userId, createdById, penaltyMultiplier })
}

export async function insertTestVoteWeightPenaltyRecord(options: {
  userId: string
  createdById: string
  penaltyMultiplier?: number
  reason?: string
  sourceFlagId?: string
  revokedAt?: Date
  revokedById?: string
}): Promise<string> {
  const { rows } = await write(sql`/* insertTestVoteWeightPenalty */
    INSERT INTO vote_weight_penalties
      (user_id, penalty_multiplier, reason, source_flag_id, created_by_id, revoked_at, revoked_by_id)
    VALUES (
      ${options.userId},
      ${options.penaltyMultiplier ?? 0.2},
      ${options.reason ?? 'voting_ring'},
      ${options.sourceFlagId ?? null}::uuid,
      ${options.createdById},
      ${options.revokedAt ?? null},
      ${options.revokedById ?? null}::uuid
    )
    RETURNING id
  `)
  return (rows[0] as { id: string }).id
}

export async function setTestVoteWeightPenaltyReviewDueAt(
  id: string,
  dueAt: Date | string,
  options: QueryOptions = {},
): Promise<void> {
  await write(
    sql`/* setTestVoteWeightPenaltyReviewDueAt */
    UPDATE vote_weight_penalties SET review_due_at = ${dueAt} WHERE id = ${id}::uuid
  `,
    options,
  )
}

export async function insertTestVoteIntegrityFlag(params: {
  postId?: string
  topicId?: string
  hostnameId?: string
  flagType?: 'velocity_spike' | 'ip_correlation'
  id?: string
  details?: Record<string, unknown>
}): Promise<string> {
  const { rows } = await write(sql`/* insertTestVoteIntegrityFlag */
    INSERT INTO vote_integrity_flags (id, post_id, topic_id, hostname_id, flag_type, details)
    VALUES (COALESCE(${params.id}::uuid, uuidv7()), ${params.postId ?? null}::uuid,
      ${params.topicId ?? null}::uuid, ${params.hostnameId ?? null}::uuid, ${params.flagType ?? 'velocity_spike'},
      ${JSON.stringify(params.details ?? {})}::jsonb)
    RETURNING id
  `)
  return (rows[0] as { id: string }).id
}

export async function resolveTestVoteIntegrityFlag(flagId: string, resolverId: string) {
  await write(sql`/* resolveTestVoteIntegrityFlag */
    UPDATE vote_integrity_flags SET resolved_at = now(), resolved_by_id = ${resolverId}
    WHERE id = ${flagId}`)
}

export async function deleteTestVoteIntegrityFlagResolver(
  query: TransactionQuery,
  resolverId: string,
) {
  await query(sql`/* deleteTestVoteIntegrityFlagResolver */
    DELETE FROM users WHERE id = ${resolverId}`)
}

export async function getTestVoteIntegrityFlagResolver(flagId: string): Promise<string | null> {
  const { rows } = await read<{ resolved_by_id: string | null }>(sql`
    /* getTestVoteIntegrityFlagResolver */
    SELECT resolved_by_id FROM vote_integrity_flags WHERE id = ${flagId}`)
  return rows[0]!.resolved_by_id
}
