import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

// Replay-dedup ledger for inbound ActivityPub activities. `activity_identifier` carries a unique
// constraint, so a duplicate delivery (the same remote server retrying, or a hostile replay of a
// captured request) is absorbed here rather than dispatched twice. Returns `true` when this call is
// the first time the activity id was seen (caller should proceed to dispatch), `false` when it is a
// replay (caller should short-circuit with an idempotent response). Cleanup deletes old rows, so an
// inbound caller must also check the replay floor, after this insert and in the same transaction.
export async function recordInboxActivity(
  activityId: string,
  activityType: string,
  actorUri: string,
  options: QueryOptions = {},
): Promise<boolean> {
  const run = options.query ?? write
  const { rows } = await run<{ id: string }>(sql`/* recordInboxActivity */
    INSERT INTO activitypub_inbox_activities (activity_identifier, activity_type, actor_uri)
    VALUES (${activityId}, ${activityType}, ${actorUri})
    ON CONFLICT (activity_identifier) DO NOTHING
    RETURNING id
  `)
  return rows.length > 0
}
