import { beginTransaction } from '@data-stores/psql'
import { upsertUserAgentString } from '@data-stores/psql/upsert-user-agent-string'
import { seedUuid } from './common.mts'

export const SESSION_LIMIT_USER_ID = seedUuid(19_999, '01')
export const SESSION_LIMIT_ACTIVE_COUNT = 1_000
export const SESSION_LIMIT_EXPIRED_COUNT = 3_900
export const SESSION_LIMIT_REVOKED_COUNT = 100
const SESSION_STRIDE = 20

/** Keep a full active page and retained history without concentrating the first expiries on one user. */
export async function seedSessionLimits(): Promise<void> {
  await using transaction = await beginTransaction()
  const userAgentId = await upsertUserAgentString('Explain session limits', { query: transaction })
  // One session per group belongs to the probe user, including the existing session at id 0.
  const activeEnd = SESSION_LIMIT_ACTIVE_COUNT * SESSION_STRIDE
  const expiredEnd = activeEnd + SESSION_LIMIT_EXPIRED_COUNT * SESSION_STRIDE
  const count = expiredEnd + SESSION_LIMIT_REVOKED_COUNT * SESSION_STRIDE
  // A coprime step modulo a prime above the row count permutes expiry order within two days.
  await transaction(
    `/* seedSessionLimits */ INSERT INTO user_sessions
       (id, user_id, device_id, authentication_origin, user_agent_string_id, expires_at, revoked_at)
     SELECT id, user_id, id, 'web', $3::uuid,
       CASE WHEN user_id = $6 AND ordinal > $4 AND ordinal <= $5
         THEN CURRENT_TIMESTAMP - INTERVAL '2 days' ELSE CURRENT_TIMESTAMP + INTERVAL '30 days' END
         + (ordinal * 997 % 100003) * INTERVAL '1 second',
       CASE WHEN user_id = $6 AND ordinal > $5
         THEN CURRENT_TIMESTAMP ELSE NULL END
     FROM unnest($1::uuid[], $2::uuid[]) WITH ORDINALITY AS input(id, user_id, ordinal)
     ON CONFLICT (id) DO NOTHING`,
    [
      Array.from({ length: count }, (_, index) => seedUuid(index, 'fd')),
      Array.from({ length: count }, (_, index) =>
        index % SESSION_STRIDE === 0 ? SESSION_LIMIT_USER_ID : seedUuid(index % 101, '01'),
      ),
      userAgentId,
      activeEnd,
      expiredEnd,
      SESSION_LIMIT_USER_ID,
    ],
  )
  await transaction('/* seedSessionLimits:analyze */ ANALYZE user_sessions')
  await transaction.commit()
}
