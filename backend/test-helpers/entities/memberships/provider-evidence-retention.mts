import { randomBytes, randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createTestSku } from '../memberships.mts'

export async function createEvidenceRetentionContext() {
  const { rows } = await write<{ id: string }>(sql`/* createProviderEvidenceRetentionTestContext */
    SELECT fn_upsert_membership_provider_context_id('apple_app_store', 'test', ${randomUUID()}) AS id`)
  return rows[0]!.id
}

export async function insertRetentionEvidence({
  contextId,
  lineageId = null,
  receivedAt,
  rejectedAt = null,
  eventId = randomUUID(),
  lookup = randomBytes(32).toString('hex'),
}: {
  contextId: string
  lineageId?: string | null
  receivedAt: Date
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

export async function readRetentionEvidenceIds(ids: string[]) {
  const { rows } = await write<{ id: string }>(sql`/* readProviderEvidenceRetentionTestIds */
    SELECT id FROM membership_provider_evidence_records WHERE id = ANY(${ids}::uuid[]) ORDER BY id`)
  return rows.map(row => row.id)
}

export async function addRejectedEvidenceVerification(
  contextId: string,
  evidenceId: string,
  expiredAt: Date,
): Promise<void> {
  await write(sql`/* attachProviderEvidenceRetentionTestVerification */
    INSERT INTO membership_verifications (
      idempotency_key, request_fingerprint, membership_provider_evidence_record_id,
      membership_provider_context_id, rejected_at, result_code
    ) VALUES (${randomUUID()}, ${'a'.repeat(64)}, ${evidenceId}, ${contextId},
      ${expiredAt}, 'invalid_evidence')`)
}

export async function createEvidenceRetentionSourceStates(oldReceipt: Date) {
  const contextId = await createEvidenceRetentionContext()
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
  const { lineage_id: lineageId, mapping_id: mappingId } = fixture!
  const { id: direct } = await insertRetentionEvidence({
    contextId,
    lineageId,
    receivedAt: new Date(oldReceipt.getTime() - 2),
  })
  const { id: family } = await insertRetentionEvidence({
    contextId,
    lineageId,
    receivedAt: new Date(oldReceipt.getTime() - 1),
  })
  const { id: expired } = await insertRetentionEvidence({
    contextId,
    lineageId,
    receivedAt: oldReceipt,
  })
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
  return { direct, family, expired, expiredObservation }
}
