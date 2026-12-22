import type { CursoredOperationalTombstoneFamily } from '../services/data-retention/cleanup-operational-tombstone-candidates.mts'
import type { TransactionQuery } from '@data-stores/psql'
import type { OperationalTombstonePageResult } from '../services/data-retention/cleanup-operational-tombstone-types.mts'
import { cleanupOperationalTombstonePage } from '../services/data-retention/cleanup-operational-tombstones.mts'
import type { Family } from '../services/data-retention/cleanup-operational-tombstone-plans.mts'

/** Add only an exact owned-ID predicate before the real bounded physical candidate SELECT. */
export function scopeOperationalRetentionQuery(
  query: TransactionQuery,
  family: Family,
  ids: readonly string[],
) {
  const conversation = family === 'deleted_conversations'
  const marker = conversation
    ? 'listDeletedConversationRetentionCandidate'
    : 'listOperationalTombstoneCandidates'
  const from = conversation
    ? 'FROM conversations conversation'
    : `FROM ${operationalTombstoneTable(family)} source`
  const alias = conversation ? 'conversation' : 'source'
  return new Proxy(query, {
    apply(target, thisArgument, args: Parameters<TransactionQuery>) {
      const [statement, values] = args
      if (typeof statement === 'string' && statement.includes(`/* ${marker} */`)) {
        if (
          !statement.includes(from) ||
          !statement.includes(' ORDER BY') ||
          !statement.includes('LIMIT ')
        ) {
          throw new Error('Operational candidate selector lost its reviewed source/order/limit')
        }
        const parameters = [...(values ?? []), ids]
        return Reflect.apply(target, thisArgument, [
          statement.replace(
            ' ORDER BY',
            ` AND ${alias}.id = ANY($${parameters.length}::uuid[]) ORDER BY`,
          ),
          parameters,
        ])
      }
      // Mutations use only capped candidate IDs or the fixed cursor row; the caller owns commit or rollback.
      return Reflect.apply(target, thisArgument, args)
    },
  })
}

/** Fixture orchestration owns its rollback transaction; every count/result comes from the real SQL page. */
export async function cleanupOperationalTombstonesForTest(
  family: Family,
  options: {
    borrowedQuery: TransactionQuery
    ids: readonly string[]
    batchSize: number
    maxBatches: number
    now?: Date
  },
) {
  const query = scopeOperationalRetentionQuery(options.borrowedQuery, family, options.ids)
  let deleted = 0
  let last: OperationalTombstonePageResult = {
    deleted: 0,
    hasMore: false,
    continuation: null,
    stalled: false,
  }
  for (let batch = 0; batch < options.maxBatches; batch += 1) {
    last = await cleanupOperationalTombstonePage(query, family, options.batchSize, {
      now: options.now,
    })
    deleted += last.deleted
    if (!last.hasMore || last.stalled) break
  }
  return { deleted, hasMore: last.hasMore, continuation: last.continuation }
}

/** One same-service page for independent-connection row-lock regressions. */
export function cleanupOperationalTombstonePageForTest(
  family: Family,
  options: {
    borrowedQuery: TransactionQuery
    ids: readonly string[]
    batchSize: number
    now?: Date
  },
) {
  return cleanupOperationalTombstonePage(
    scopeOperationalRetentionQuery(options.borrowedQuery, family, options.ids),
    family,
    options.batchSize,
    { now: options.now },
  )
}

function operationalTombstoneTable(family: Exclude<Family, 'deleted_conversations'>) {
  return family === 'feed_hostname_blocks' || family === 'other_hostname_blocks'
    ? 'url_hostname_blocks'
    : family
}

const normalize = (sql: string) => sql.replace(/\s+/gu, ' ').trim()

export function expectedDirectTombstonePage(
  family: 'activitypub_post_likes' | 'app_attestation_keys',
  cutoff: Date,
) {
  const likes = family === 'activitypub_post_likes'
  const position = likes
    ? 'source.deleted_at'
    : 'COALESCE(source.last_used_at, uuid_extract_timestamp(source.id))'
  const predicate = likes ? 'source.deleted_at IS NOT NULL' : 'TRUE'
  return [
    [
      normalize(`/* deleteUnreferencedTombstonePage */
        WITH deleted AS (
          DELETE FROM ${family} source WHERE source.id = ANY(ARRAY(
            /* listOperationalTombstoneCandidates */
            SELECT source.id FROM ${family} source WHERE ${position} < $1::timestamptz
            AND ${predicate} ORDER BY ${position}, source.id LIMIT $2 ))
          AND ${position} < $1::timestamptz AND ${predicate}
          RETURNING source.id, ${position} AS position_at )
        SELECT deleted.id, deleted.position_at::text AS position_at
        FROM deleted ORDER BY deleted.position_at, deleted.id`),
      [cutoff, 7],
    ],
  ]
}

export function expectedCursoredTombstonePage(
  family: CursoredOperationalTombstoneFamily,
  cutoff: Date,
  at: string,
  id: string,
) {
  const actor = family === 'remote_actors'
  const table = operationalTombstoneTable(family)
  const position = actor ? 'source.fetched_at' : 'source.lifted_at'
  const predicate = actor
    ? 'source.deleted_at IS NULL'
    : `source.lifted_at IS NOT NULL AND source.domain_blocklist_source_id IS ${family === 'feed_hostname_blocks' ? 'NOT NULL' : 'NULL'}`
  const guard = actor
    ? ` AND NOT EXISTS (SELECT 1 FROM relation__remote_actor__follow__user relation WHERE relation.subject_id = source.id)
         AND NOT EXISTS (SELECT 1 FROM activitypub_post_likes like_row WHERE like_row.remote_actor_id = source.id)`
    : ''
  const limit = actor ? 7 : 1
  const scan = (continued: boolean) =>
    normalize(`/* listOperationalTombstoneCandidates */
      SELECT source.id, ${position}::text AS position_at FROM ${table} source
      WHERE ${position} < $1::timestamptz AND ${predicate}
      ${continued ? `AND (${position}, source.id) > ($2::timestamptz, $3::uuid)` : ''}
      ORDER BY ${position}, source.id LIMIT ${continued ? '$4' : '$2'}
      FOR UPDATE OF source SKIP LOCKED`)
  return [
    [scan(false), [cutoff, limit]],
    [scan(true), [cutoff, at, id, limit]],
    [
      normalize(`/* deleteOperationalTombstonePage */ DELETE FROM ${table} source
       WHERE source.id = ANY($1::uuid[]) AND ${position} < $2::timestamptz AND ${predicate}${guard}`),
      [[id], cutoff],
    ],
  ]
}
