import type { TransactionQuery } from '@data-stores/psql'
import { resolveFriendReferencePage } from '@services/oauth-accounts/resolve-friend-reference-page'
import { captureEmptyPage } from '@voucha/test-helpers/query-routing'
import { describe, expect, it, vi } from 'vitest'
import { eraseUnlinkedFriendEdges, providers } from '../cleanup-unlinked-friend-edges.mts'
import { RETENTION } from '../cleanup-operational-tombstone-plans.mts'
import {
  deleteOperationalTombstonePage,
  deleteUnreferencedTombstonePage,
  listCandidates,
} from '../cleanup-operational-tombstone-candidates.mts'

describe('cleanup table routing', () => {
  it.each(providers)('resolves pending references for %s', async provider => {
    const { query, statements } = captureEmptyPage()
    await resolveFriendReferencePage(query, provider, crypto.randomUUID(), 1)
    expect(statements()).toEqual([
      expect.stringContaining(`UPDATE ${provider}_friends target`),
      expect.stringContaining(`FROM ${provider}_accounts account`),
    ])
  })

  it.each(providers)('erases both edge directions and completes cleanup for %s', async provider => {
    const { query, statements } = captureEmptyPage()
    await eraseUnlinkedFriendEdges(
      query,
      provider,
      { id: crypto.randomUUID(), cutoff: new Date().toISOString() },
      1,
    )
    expect(statements()).toEqual([
      expect.stringContaining(`DELETE FROM ${provider}_friends `),
      expect.stringContaining(`DELETE FROM ${provider}_friends `),
      expect.stringContaining(`FROM ${provider}_friends `),
      expect.stringContaining(`UPDATE ${provider}_accounts`),
    ])
  })

  const families = Object.keys(RETENTION) as (keyof typeof RETENTION)[]
  const cutoff = new Date('2025-03-01T00:00:00Z')
  const at = '2024-12-01 00:00:00.123456+00'
  const id = crypto.randomUUID()
  const normalize = (sql: string) => sql.replace(/\s+/gu, ' ').trim()

  const direct = (family: keyof typeof RETENTION) =>
    family === 'activitypub_post_likes' || family === 'app_attestation_keys'

  function capturePage() {
    const record = vi.fn<(sql: string, values: unknown[]) => Promise<unknown>>(async () => {
      return { rows: [], rowCount: 0 }
    })
    const query = record as unknown as TransactionQuery
    const calls = () =>
      record.mock.calls.map(([sql, values]) => [
        normalize(sql).replace(/^\/\* no-mistakes: .*?\*\/ /u, ''),
        values,
      ])
    return { query, calls }
  }

  it.each(families.filter(direct))('binds the direct tombstone delete for %s', async family => {
    const { query, calls } = capturePage()
    const likes = family === 'activitypub_post_likes'
    const position = likes
      ? 'source.deleted_at'
      : 'COALESCE(source.last_used_at, uuid_extract_timestamp(source.id))'
    const predicate = likes ? 'source.deleted_at IS NOT NULL' : 'TRUE'
    await deleteUnreferencedTombstonePage(query, family, cutoff, 7)
    expect(calls()).toEqual([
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
    ])
  })

  it.each(families.filter(family => !direct(family)))(
    'binds both scans and the guarded delete for %s',
    async family => {
      const { query, calls } = capturePage()
      const actor = family === 'remote_actors'
      const table = actor ? 'remote_actors' : 'url_hostname_blocks'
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
      await listCandidates(query, family, cutoff, limit, {
        cursor_at: null,
        cursor_record_id: null,
        sweep_cutoff_at: null,
      })
      await listCandidates(query, family, cutoff, limit, {
        cursor_at: at,
        cursor_record_id: id,
        sweep_cutoff_at: cutoff,
      })
      await deleteOperationalTombstonePage(query, family, [id], cutoff)
      expect(calls()).toEqual([
        [scan(false), [cutoff, limit]],
        [scan(true), [cutoff, at, id, limit]],
        [
          normalize(`/* deleteOperationalTombstonePage */ DELETE FROM ${table} source
       WHERE source.id = ANY($1::uuid[]) AND ${position} < $2::timestamptz AND ${predicate}${guard}`),
          [[id], cutoff],
        ],
      ])
    },
  )
})
