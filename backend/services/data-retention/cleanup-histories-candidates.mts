import {
  listRawMembershipLineageBindingCandidates,
  listRawMembershipRefundAttributionCandidates,
} from './cleanup-membership-lineage.mts'
import { listRawOperationalHistoryCandidates } from './cleanup-operational-history-candidates.mts'
import { listRawContentHistoryCandidates } from './cleanup-content-history-candidates.mts'
import type { TransactionQuery } from '@data-stores/psql'

export const HISTORY_KINDS = [
  'dynamic_configuration_revisions',
  'rss_feed_setting_changes',
  'fediverse_instance_integration_changes',
  'community_agent_prompt_revisions',
  'followed_user_import_requests',
  'pending_user_import_requests',
  'copyright_trusted_flagger_changes',
  'post_revisions',
  'topic_revisions',
  'post_clearance_changes',
  'community_post_review_changes',
  'ai_usage_records',
  'mcp_call_audit_events',
  'reporting_source_day_events',
  'session_referral_attributions',
  'membership_changes',
  'review_dispute_lifecycle_changes',
  'membership_refund_attributions',
  'membership_lineage_bindings',
] as const

export type HistoryKind = (typeof HISTORY_KINDS)[number]

export type HistoryCursor = { cursorId: string | null; releasedAt: string | null }

type HistoryCandidatePage = HistoryCursor & {
  query: TransactionQuery
  kind: HistoryKind
  cutoffId: string
  lowerBoundId: string | null
  upperBoundId: string | null
  limit: number
}

type Candidate = { id: string; released_at?: string }

/** Read at most limit candidates in the family’s indexed order. */
export async function listRawCandidates(page: HistoryCandidatePage): Promise<Candidate[]> {
  const { query, kind, cursorId, cutoffId, lowerBoundId, limit } = page
  const params = [cursorId, cutoffId, lowerBoundId, limit]
  switch (kind) {
    case 'dynamic_configuration_revisions': {
      const { rows } = await query<Candidate>(
        `/* listRawConfigHistoryCandidates */
         SELECT id FROM dynamic_configuration_revisions
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'rss_feed_setting_changes': {
      const { rows } = await query<Candidate>(
        `/* listRawRssSettingHistoryCandidates */
         SELECT id FROM rss_feed_setting_changes
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'fediverse_instance_integration_changes': {
      const { rows } = await query<Candidate>(
        `/* listRawFediverseHistoryCandidates */
         SELECT id FROM fediverse_instance_integration_changes
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'community_agent_prompt_revisions': {
      const { rows } = await query<Candidate>(
        `/* listRawPromptHistoryCandidates */
         SELECT id FROM community_agent_prompt_revisions
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'followed_user_import_requests': {
      const { rows } = await query<Candidate>(
        `/* listRawImportHistoryCandidates */
         SELECT id FROM user_import_requests
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'pending_user_import_requests': {
      const { rows } = await query<Candidate>(
        `/* listRawPendingImportHistoryCandidates */
         SELECT id FROM user_import_requests
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid AND followed_at IS NULL
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'post_revisions':
    case 'topic_revisions':
    case 'post_clearance_changes':
    case 'community_post_review_changes':
      return listRawContentHistoryCandidates(query, kind, params)
    case 'ai_usage_records':
    case 'mcp_call_audit_events':
    case 'reporting_source_day_events':
    case 'session_referral_attributions':
      return listRawOperationalHistoryCandidates(query, kind, params)
    case 'membership_changes': {
      const { rows } = await query<Candidate>(
        `/* listRawMembershipChangeCandidates */
         SELECT id FROM membership_changes
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'review_dispute_lifecycle_changes': {
      const { rows } = await query<Candidate>(
        `/* listRawReviewDisputeChangeCandidates */
         SELECT id FROM review_dispute_lifecycle_changes
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'membership_refund_attributions':
      return listRawMembershipRefundAttributionCandidates(query, params)
    case 'membership_lineage_bindings':
      return listRawMembershipLineageBindingCandidates(query, [
        ...params,
        page.releasedAt,
        page.upperBoundId,
      ])
    case 'copyright_trusted_flagger_changes': {
      const { rows } = await query<Candidate>(
        `/* listRawTrustedFlaggerHistoryCandidates */
         SELECT id FROM copyright_trusted_flagger_changes
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
  }
}

/** One unresolved row behind the checkpoint catches late commits without rereading cleared rows. */
export async function listResidualCandidate(
  query: TransactionQuery,
  kind: HistoryKind,
  cursorId: string,
  cutoffId: string,
  lowerBoundId: string | null,
): Promise<Candidate[]> {
  const params = [cursorId, cutoffId, lowerBoundId]
  if (kind === 'pending_user_import_requests') {
    const { rows } = await query<Candidate>(
      `/* listResidualPendingImportHistoryCandidate */
         SELECT id FROM user_import_requests WHERE id < $1::uuid AND id < $2::uuid
           AND id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND followed_at IS NULL ORDER BY id LIMIT 1`,
      params,
    )
    return rows
  }
  return []
}
