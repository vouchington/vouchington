import { write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

type ChallengeOptions = { query?: QueryExecutor }

/**
 * Issues a challenge, replacing an earlier one for the same key. The replacement takes a new id,
 * because retention deletes by the age of the id.
 */
export async function putAuthenticationChallenge(
  key: string,
  value: string,
  ttlSeconds: number,
  { query = write }: ChallengeOptions = {},
): Promise<void> {
  await query(sql`/* putAuthenticationChallenge */
    INSERT INTO authentication_challenges (challenge_key, challenge_value, expires_at)
    VALUES (${key}, ${value}, CURRENT_TIMESTAMP + make_interval(secs => ${ttlSeconds}))
    ON CONFLICT (challenge_key) DO UPDATE SET
      id = EXCLUDED.id,
      challenge_value = EXCLUDED.challenge_value,
      expires_at = EXCLUDED.expires_at`)
}

/** Issues a challenge only when the key has none, and reports whether it did. */
export async function addAuthenticationChallenge(
  key: string,
  value: string,
  ttlSeconds: number,
  { query = write }: ChallengeOptions = {},
): Promise<boolean> {
  const { rowCount } = await query(sql`/* addAuthenticationChallenge */
    INSERT INTO authentication_challenges (challenge_key, challenge_value, expires_at)
    VALUES (${key}, ${value}, CURRENT_TIMESTAMP + make_interval(secs => ${ttlSeconds}))
    ON CONFLICT (challenge_key) DO NOTHING`)
  return rowCount === 1
}

/** Reads the primary, because a challenge is often checked moments after it is issued. */
export async function readAuthenticationChallenge(
  key: string,
  { query = write }: ChallengeOptions = {},
): Promise<string | null> {
  if (cannotBeStored(key)) return null
  const { rows } = await query<{ challenge_value: string }>(sql`/* readAuthenticationChallenge */
    SELECT challenge_value FROM authentication_challenges
    WHERE challenge_key = ${key} AND expires_at > clock_timestamp()`)
  return rows[0]?.challenge_value ?? null
}

/**
 * Uses up a challenge. Pass the transaction of the change it protects: a concurrent use waits for
 * that transaction, finds nothing once it commits, and can try again if it rolls back.
 */
export async function consumeAuthenticationChallenge(
  key: string,
  { query = write }: ChallengeOptions = {},
): Promise<string | null> {
  if (cannotBeStored(key)) return null
  const { rows } = await query<{ challenge_value: string }>(sql`/* consumeAuthenticationChallenge */
    DELETE FROM authentication_challenges
    WHERE challenge_key = ${key} AND expires_at > clock_timestamp()
    RETURNING challenge_value`)
  return rows[0]?.challenge_value ?? null
}

/** A caller may supply part of a key, and PostgreSQL rejects NUL in text instead of not matching. */
function cannotBeStored(key: string): boolean {
  return key.includes('\0')
}
