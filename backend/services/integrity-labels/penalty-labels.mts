import { read, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { attachIntegrityLabelRows } from './attach-label-rows.mts'

type PenaltyIdentity = { id: string }

export type IntegrityPenaltyLabels = {
  user_username: string | null
  user_display_name: string | null
  user_is_deleted: boolean | null
  creator_username: string | null
  creator_display_name: string | null
  creator_is_deleted: boolean | null
  revoker_username: string | null
  revoker_display_name: string | null
  revoker_is_deleted: boolean | null
  source_flag_type: string | null
}

type PenaltyLabelRow = { id: string } & IntegrityPenaltyLabels

export function attachIntegrityPenaltyLabels<T extends PenaltyIdentity>(
  penalties: T[],
  query: QueryExecutor = read,
): Promise<Array<T & IntegrityPenaltyLabels>> {
  return attachIntegrityLabelRows<T, PenaltyLabelRow, IntegrityPenaltyLabels>(
    penalties,
    ids => sql`/* attachIntegrityPenaltyLabels */
        SELECT p.id,
          target_profile.username AS user_username,
          target_profile.verified_display_name AS user_display_name,
          CASE WHEN p.user_id IS NULL THEN NULL ELSE target_profile.id IS NULL END AS user_is_deleted,
          creator_profile.username AS creator_username,
          creator_profile.verified_display_name AS creator_display_name,
          CASE WHEN p.created_by_id IS NULL THEN NULL ELSE creator_profile.id IS NULL END AS creator_is_deleted,
          revoker_profile.username AS revoker_username,
          revoker_profile.verified_display_name AS revoker_display_name,
          CASE WHEN p.revoked_by_id IS NULL THEN NULL ELSE revoker_profile.id IS NULL END AS revoker_is_deleted,
          flag.flag_type::text AS source_flag_type
        FROM report_abuse_penalties p
        LEFT JOIN view_users_public target_profile ON target_profile.id = p.user_id
        LEFT JOIN view_users_public creator_profile ON creator_profile.id = p.created_by_id
        LEFT JOIN view_users_public revoker_profile ON revoker_profile.id = p.revoked_by_id
        LEFT JOIN report_integrity_flags flag ON flag.id = p.source_flag_id
        WHERE p.id = ANY(${ids}::uuid[])
      `,
    fact => ({
      user_username: fact?.user_username ?? null,
      user_display_name: fact?.user_display_name ?? null,
      user_is_deleted: fact?.user_is_deleted ?? null,
      creator_username: fact?.creator_username ?? null,
      creator_display_name: fact?.creator_display_name ?? null,
      creator_is_deleted: fact?.creator_is_deleted ?? null,
      revoker_username: fact?.revoker_username ?? null,
      revoker_display_name: fact?.revoker_display_name ?? null,
      revoker_is_deleted: fact?.revoker_is_deleted ?? null,
      source_flag_type: fact?.source_flag_type ?? null,
    }),
    query,
  )
}
