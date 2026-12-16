import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { runDataRetentionCleanup } from '@services/data-retention/cleanup'
import { listRawCandidates } from '@services/data-retention/cleanup-histories-candidates'
import { mutatePage } from '@services/data-retention/cleanup-histories-queries'
import { historyRunCutoff } from '@services/data-retention/cleanup-history-run'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const kind = 'mcp_call_audit_events'
const batchSize = 500
const actorCount = 100
const expiredPerActor = 100
const expiredCount = actorCount * expiredPerActor
const lowerBoundDate = new Date('2085-01-01T00:00:00Z')
const now = new Date('2086-01-01T00:00:00Z')

export async function runMcpAuditRetentionCapacityScenario(): Promise<void> {
  const scenario = 'mcp-audit-retention-held-actors'
  const queries = [
    'listRawMcpCallAuditEventsCandidates',
    'lockRetentionPreservationAccounts',
    'deleteExpiredMcpCallAuditEvents',
  ]
  const cutoff = await historyRunCutoff(kind, now)
  await seedAuditPass(cutoff.date)
  registerScenarioContract(scenario, {
    allowEmptyResult: true, // The DELETE has no RETURNING clause.
    seededRows: { [kind]: expiredCount * 2, user_legal_preservation_holds: 1 },
    expectations: [],
  })

  // Every page contains five events from the held actor. Capture the first page's
  // read, account fence and delete, then measure a complete pass with committed deletes.
  await runAndCapture(
    scenario,
    async () => {
      await using query = await beginTransaction()
      await query(`/* enableMcpAuditRetentionCapture */
        SELECT set_config('app.history_retention_cleanup', 'on', true)`)
      const candidates = await listRawCandidates({
        query,
        kind,
        cursorId: null,
        releasedAt: null,
        cutoffId: getMinUuidv7ForDate(cutoff.date),
        lowerBoundId: getMinUuidv7ForDate(lowerBoundDate),
        upperBoundId: null,
        limit: batchSize + 1,
      })
      assert.equal(candidates.length, batchSize + 1)
      const ids = candidates.slice(0, batchSize).map(row => row.id)
      assert.equal(await mutatePage(query, kind, ids, cutoff), batchSize - batchSize / actorCount)
      await query.rollback()
    },
    undefined,
    queries,
    {
      exactCapturedNames: ['enableMcpAuditRetentionCapture', ...queries],
      localSettings: { 'app.history_retention_cleanup': 'on' },
    },
  )

  const runPass = () =>
    runDataRetentionCleanup(
      { batchSize, maxBatches: expiredCount / batchSize },
      { families: ['histories'], histories: { kinds: [kind], now, lowerBoundDate } },
    )
  assert.deepEqual((await runPass()).histories[kind], {
    scanned: expiredCount,
    changed: expiredCount - expiredPerActor,
    hasMore: false,
  })
  assert.deepEqual((await runPass()).histories[kind], {
    scanned: expiredPerActor,
    changed: 0,
    hasMore: false,
  })
}

async function seedAuditPass(cutoff: Date): Promise<void> {
  await using query = await beginTransaction()
  const { rows: actors } = await query<{ user_id: string; id: string }>(sql`
    /* seedMcpAuditRetentionActors */
    WITH actors AS (
      INSERT INTO users (username)
      SELECT 'explain-mcp-retention-' || n FROM generate_series(1, ${actorCount}::int) n
      RETURNING id
    )
    INSERT INTO api_keys (user_id, prefix, key_hash, type)
    SELECT id, 'explain-mcp', sha256(id::text::bytea), 'mcp' FROM actors
    RETURNING user_id, id
  `)
  await query(sql`
    /* seedMcpAuditRetentionHold */
    INSERT INTO user_legal_preservation_holds (account_user_id, placed_by_id, reference_ciphertext)
    VALUES (${actors[0]!.user_id}, ${seedUser.id}, 'explain-mcp-retention')
  `)
  const ids = Array.from({ length: expiredCount * 2 }, (_, i) => {
    const start = i < expiredCount ? lowerBoundDate : cutoff
    return seedUuidAtTimestamp(start.getTime() + i, i)
  })
  await query(sql`
    /* seedMcpAuditRetentionEvents */
    INSERT INTO mcp_call_audit_events
      (id, audience, correlation_id, actor_user_id, api_key_id, resource, outcome)
    SELECT event.id, 'user', event.id, actor.user_id, actor.key_id, 'explain-mcp-retention', 'accepted'
    FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS event(id, n)
    JOIN unnest(${actors.map(actor => actor.user_id)}::uuid[], ${actors.map(actor => actor.id)}::uuid[])
      WITH ORDINALITY AS actor(user_id, key_id, n) ON actor.n = (event.n - 1) % ${actorCount} + 1
    ORDER BY event.id
  `)
  await query.commit()
  await write(
    '/* analyzeMcpAuditRetention */ ANALYZE mcp_call_audit_events, user_legal_preservation_holds, users',
  )
}
