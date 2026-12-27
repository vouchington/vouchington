import type { QueryOptions } from '@data-stores/psql'
import {
  listModerationReports,
  type ListModerationReportsOptions,
  type RedactedModerationReport,
} from './get.mts'
import { toPublicPostModerationContext } from './post-moderation-context-attach.mts'
import { redactModerationReportRows } from './redaction-rows.mts'

export { applyDeletedTargetLabel } from './deleted-target-label.mts'

/**
 * Redacted list for signed-in non-staff viewers. Omits reporter identity, note,
 * resolved_by_id, admin_action_path, and the AI judgement (its public_response is
 * LLM-generated from reporter notes, so it can paraphrase hidden note content — keep it
 * staff-only). Masks target metadata for private-community / non-public posts/comments.
 */
export async function listRedactedModerationReports(
  options: ListModerationReportsOptions,
  queryOptions?: QueryOptions,
): Promise<{
  reports: RedactedModerationReport[]
  hasNextPage: boolean
  hasPreviousPage: boolean
}> {
  const { reports, hasNextPage, hasPreviousPage } = await listModerationReports(
    {
      ...options,
      includePreview: false,
      excludeSystemGenerated: true,
      allowUnpublishedCommunityPosts: true,
    },
    queryOptions,
  )
  // Strip staff-tier fields; downgrade post_moderation_context to public tier in memory
  // (no extra DB queries — listModerationReports already loaded the staff context).
  // System-generated reports (ban-evasion detector) are staff-only — exclude them to avoid
  // leaking pending ban-evasion flag presence to non-staff viewers.
  const redacted = redactModerationReportRows(reports, {
    reporterUserId: options.reporterUserId,
    downgradePostModerationContext: toPublicPostModerationContext,
  })
  return { reports: redacted, hasNextPage, hasPreviousPage }
}
