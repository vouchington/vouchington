import { randomBytes, randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { createTestSku } from '@voucha/test-helpers'
import sql from 'sql-template-strings'
import { describe, expect, it } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'

const now = new Date('2034-01-01T00:00:00.000Z')
const yearBoundary = new Date('2027-01-01T00:00:00.000Z')
const oldReceipt = new Date('2026-12-31T23:59:59.999Z')
const limits = { batchSize: 10, maxBatches: 1 }

async function createContext() {
  const { rows } = await write<{ id: string }>(sql`/* createProviderEvidenceRetentionTestContext */
    SELECT fn_upsert_membership_provider_context_id('apple_app_store', 'test', ${randomUUID()}) AS id`)
  return rows[0]!.id
}

async function insertEvidence({
  contextId,
  lineageId = null,
  receivedAt = oldReceipt,
  rejectedAt = null,
  eventId = randomUUID(),
  lookup = randomBytes(32).toString('hex'),
}: {
  contextId: string
  lineageId?: string | null
  receivedAt?: Date
  rejectedAt?: Date | null
  eventId?: string
  lookup?: string
}) {
  const { rows } = await write<{ id: string }>(sql`/* insertProviderEvidenceRetentionTestRecord */
    INSERT INTO membership_provider_evidence_records (
      membership_provider_context_id, membership_provider_lineage_id, provider_event_id,
      evidence_lookup_sha256, encrypted_evidence, received_at, verified_at, rejected_at
    ) VALUES (
      ${contextId}, ${lineageId}, ${eventId}, ${lookup}, ${Buffer.from('fixture')}, ${receivedAt},
      ${rejectedAt ? null : receivedAt}, ${rejectedAt}
    ) RETURNING id`)
  return { id: rows[0]!.id, eventId, lookup }
}

async function readEvidenceIds(ids: string[]) {
  const { rows } = await write<{ id: string }>(sql`/* readProviderEvidenceRetentionTestIds */
    SELECT id FROM membership_provider_evidence_records WHERE id = ANY(${ids}::uuid[]) ORDER BY id`)
  return rows.map(row => row.id)
}

describe('membership provider evidence retention', () => {
  it('deletes rejected evidence only after 30 days and keeps evidence referenced by a verification', async () => {
    const contextId = await createContext()
    const expiredAt = new Date('2033-12-01T00:00:00.000Z')
    const { id: expired } = await insertEvidence({ contextId, rejectedAt: expiredAt })
    const { id: held } = await insertEvidence({ contextId, rejectedAt: expiredAt })
    const { id: recent } = await insertEvidence({
      contextId,
      rejectedAt: new Date('2033-12-03T00:00:00.001Z'),
    })
    await write(sql`/* attachProviderEvidenceRetentionTestVerification */
      INSERT INTO membership_verifications (
        idempotency_key, request_fingerprint, membership_provider_evidence_record_id,
        membership_provider_context_id, rejected_at, result_code
      ) VALUES (${randomUUID()}, ${'a'.repeat(64)}, ${held}, ${contextId},
        ${expiredAt}, 'invalid_evidence')`)
    const recordIds = [expired, recent, held]
    const result = await runDataRetentionCleanup(limits, {
      membershipProviderEvidence: { kind: 'rejected', now, recordIds },
    })
    expect(result).toEqual({ scanned: 2, deleted: 1, next: null, deferred: false })
    expect(await readEvidenceIds(recordIds)).toEqual([held, recent].toSorted())
  })

  it('keeps the UTC boundary year and its provider event ID and lookup replay keys', async () => {
    const contextId = await createContext()
    const { id, eventId, lookup } = await insertEvidence({
      contextId,
      receivedAt: yearBoundary,
    })
    const { id: expired } = await insertEvidence({ contextId })
    const recordIds = [id, expired]
    const page = await runDataRetentionCleanup(limits, {
      membershipProviderEvidence: { kind: 'verified', now, recordIds },
    })

    expect(page.deleted).toBe(1)
    expect(await readEvidenceIds(recordIds)).toEqual([id])
    await expect(insertEvidence({ contextId, eventId })).rejects.toMatchObject({
      code: '23505',
      constraint: 'idx_membership_provider_evidence_records__context_event',
    })
    await expect(insertEvidence({ contextId, lookup })).rejects.toMatchObject({
      code: '23505',
      constraint: 'idx_membership_provider_evidence_records__context_lookup',
    })
  })

  it('keeps both current direct and family observations and retires an unreferenced observation', async () => {
    const contextId = await createContext()
    const { id: productId } = await createTestSku({ plan: 'plus' })
    const {
      rows: [fixture],
    } = await write<{
      lineage_id: string
      mapping_id: string
    }>(sql`/* createProviderEvidenceRetentionTestLineage */
      WITH lineage AS (
        INSERT INTO membership_provider_lineages (membership_provider_context_id, provider_lineage_id)
        VALUES (${contextId}, ${randomUUID()}) RETURNING id
      ), mapping AS (
        INSERT INTO membership_provider_products (
          membership_provider_context_id, membership_product_id, provider_product_id
        ) VALUES (${contextId}, ${productId}, ${randomUUID()}) RETURNING id
      )
      SELECT lineage.id AS lineage_id, mapping.id AS mapping_id FROM lineage CROSS JOIN mapping`)
    expect(fixture).toBeDefined()
    const { lineage_id: lineageId, mapping_id: mappingId } = fixture!
    const { id: direct } = await insertEvidence({
      contextId,
      lineageId,
      receivedAt: new Date(oldReceipt.getTime() - 2),
    })
    const { id: family } = await insertEvidence({
      contextId,
      lineageId,
      receivedAt: new Date(oldReceipt.getTime() - 1),
    })
    const { id: expired } = await insertEvidence({ contextId, lineageId })
    const { rows: expiredObservations } = await write<{
      id: string
    }>(sql`/* createProviderEvidenceRetentionTestSourceStates */
      WITH observations AS (
        INSERT INTO membership_provider_observations (
          membership_provider_context_id, membership_provider_evidence_record_id,
          membership_provider_lineage_id, membership_provider_product_id, membership_product_id,
          provider_revision, provider_order, source_kind, effective_at
        )
        SELECT ${contextId}, evidence_id, ${lineageId}, ${mappingId}, ${productId},
          evidence_id::text, 0, source_kind, ${oldReceipt}
        FROM (VALUES
          (${direct}::uuid, 'direct'::membership_source_kinds),
          (${family}::uuid, 'family'::membership_source_kinds),
          (${expired}::uuid, 'direct'::membership_source_kinds)
        ) AS fixtures(evidence_id, source_kind)
        RETURNING id, source_kind, membership_provider_evidence_record_id
      ), sources AS (
        INSERT INTO membership_sources (source_kind, membership_provider_lineage_id)
        SELECT source_kind, ${lineageId}::uuid FROM observations
        WHERE membership_provider_evidence_record_id <> ${expired}
        RETURNING id, source_kind
      ), states AS (
        INSERT INTO membership_source_states (
          membership_source_id, source_kind, membership_provider_lineage_id,
          membership_provider_observation_id, membership_product_id, effective_at
        )
        SELECT sources.id, sources.source_kind, ${lineageId}, observations.id, ${productId}, ${oldReceipt}
        FROM sources JOIN observations USING (source_kind)
        WHERE observations.membership_provider_evidence_record_id <> ${expired}
      )
      SELECT id FROM observations WHERE membership_provider_evidence_record_id = ${expired}`)
    const expiredObservation = expiredObservations[0]!.id
    const recordIds = [direct, family, expired]

    const first = await runDataRetentionCleanup(
      { ...limits, batchSize: 2 },
      {
        membershipProviderEvidence: { kind: 'verified', now, recordIds },
      },
    )
    expect(first).toMatchObject({ scanned: 2, deleted: 0, deferred: false })
    expect(first.next?.id).toBe(family)
    const second = await runDataRetentionCleanup(limits, {
      membershipProviderEvidence: { kind: 'verified', now, recordIds, after: first.next! },
    })
    expect(second).toEqual({ scanned: 1, deleted: 1, next: null, deferred: false })
    expect(await readEvidenceIds(recordIds)).toEqual([direct, family].toSorted())
    const { rowCount } = await write(sql`/* readProviderEvidenceRetentionTestObservation */
      SELECT id FROM membership_provider_observations WHERE id = ${expiredObservation}`)
    expect(rowCount).toBe(0)
  })
})
