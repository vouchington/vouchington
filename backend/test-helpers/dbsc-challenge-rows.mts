import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getDbscChallengeKey } from '../services/jwt-session/dbsc-state.mts'

/** Seconds the stored challenge stays acceptable, or null once it is used up. */
export async function readTestDbscChallengeSecondsLeft(
  sid: string,
  nonce: string,
): Promise<number | null> {
  const { rows } = await read<{ seconds_left: number }>(
    sql`/* readTestDbscChallengeSecondsLeft */
    SELECT EXTRACT(EPOCH FROM expires_at - clock_timestamp())::float8 AS seconds_left
    FROM authentication_challenges WHERE challenge_key = ${getDbscChallengeKey(sid, nonce)}`,
  )
  return rows[0]?.seconds_left ?? null
}

/** Moves one issued challenge past its expiry, as waiting out its lifetime would. */
export async function expireTestDbscChallenge(sid: string, nonce: string): Promise<void> {
  await write(sql`/* expireTestDbscChallenge */
    UPDATE authentication_challenges SET expires_at = clock_timestamp() - INTERVAL '1 second'
    WHERE challenge_key = ${getDbscChallengeKey(sid, nonce)}`)
}
