import type { OwnedTransaction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import onError from '@modules/on-error'
import { enqueueBulkStaydownHashes } from '@queues/content-analysis/enqueues/image-jobs'
import { enqueueReconcileCopyrightActionStage } from '@queues/notifications/enqueues'
import sql from 'sql-template-strings'
import { isCopyrightStaydownMatchingEnabled } from './config.mts'
import { syncCopyrightRepeatInfringerIncidents } from './repeat-infringer-incidents.mts'
import {
  anyReversalSourceSql,
  statutoryRestorationSourceSql,
} from './restriction-reversal-sources-sql.mts'

export type StaydownRegistration = { image_id: string | null; media_upload_id: string | null }

/**
 * Registers the assets of a case's moderator-confirmed, still-active restrictions for staydown and
 * returns the assets newly registered. A restriction counts only when a moderator confirmed it
 * (accepting the notice, completing mandatory review, or confirming on appeal) and nobody
 * reversed it; an automated provisional withholding is never registered. Runs regardless of
 * `copyright.staydownMatching` so exact-copy alerts always fire; perceptual hashing stays behind
 * that switch. The caller triggers `enqueueCopyrightStaydownMatching` after its commit.
 */
async function registerCopyrightStaydownEntriesInTransaction(
  noticeId: string,
  query: TransactionQuery,
): Promise<StaydownRegistration[]> {
  const { rows } = await query<StaydownRegistration>(
    sql`/* registerCopyrightStaydownEntries */
    INSERT INTO copyright_staydown_entries (copyright_restriction_id, image_id, media_upload_id, sha_256)
    SELECT restriction.id, target_image.image_id, target_image.media_upload_id,
      COALESCE(image.sha_256, upload.sha256)
    FROM copyright_notice_targets target
    JOIN copyright_restrictions restriction ON restriction.copyright_notice_target_id = target.id
    JOIN copyright_notice_target_images target_image ON target_image.copyright_notice_target_id = target.id
    LEFT JOIN images image ON image.id = target_image.image_id
    LEFT JOIN media_uploads upload ON upload.id = target_image.media_upload_id
    WHERE target.copyright_notice_id = ${noticeId}
      AND restriction.lifted_at IS NULL
      AND COALESCE(image.sha_256, upload.sha256) IS NOT NULL
      AND (
        restriction.human_review_action = 'confirm'
        OR EXISTS (
          SELECT 1 FROM copyright_notice_appeal_reviews review
          WHERE review.copyright_restriction_id = restriction.id AND review.action = 'confirm'
        )
      )
      AND NOT `
      .append(anyReversalSourceSql())
      .append(sql`
      AND NOT `)
      .append(statutoryRestorationSourceSql()).append(sql`
    ORDER BY restriction.id ASC NULLS LAST
    ON CONFLICT (copyright_restriction_id) DO NOTHING
    RETURNING image_id, media_upload_id
  `),
  )
  return rows
}

/**
 * What a moderator's confirmation changes on the case besides the restriction itself: repeat-infringer
 * incidents and the staydown registry. Returns the assets newly registered for staydown.
 */
export async function applyCopyrightConfirmationConsequencesInTransaction(
  noticeId: string,
  transaction: OwnedTransaction,
): Promise<StaydownRegistration[]> {
  await syncCopyrightRepeatInfringerIncidents(noticeId, transaction)
  return registerCopyrightStaydownEntriesInTransaction(noticeId, transaction)
}

/**
 * Triggers post-commit work for newly registered staydown entries: always queues the exact-copy
 * backfill stage, and queues perceptual-hash fills only while `copyright.staydownMatching` is on.
 */
export function enqueueCopyrightStaydownMatching(entries: StaydownRegistration[]): void {
  if (!entries.length) return
  void enqueueReconcileCopyrightActionStage('staydown')
  const imageIds = entries.flatMap(entry => (entry.image_id ? [entry.image_id] : []))
  if (!imageIds.length) return
  void enqueuePerceptualHashesIfEnabled(imageIds).catch((err: unknown) =>
    onError(err instanceof Error ? err : new Error(String(err))),
  )
}

async function enqueuePerceptualHashesIfEnabled(imageIds: string[]): Promise<void> {
  if (await isCopyrightStaydownMatchingEnabled()) {
    await enqueueBulkStaydownHashes(imageIds, 'registration')
  }
}

/** Lifting a restriction for any reason removes its entry and, by cascade, its pending matches. */
export async function removeCopyrightStaydownEntryInTransaction(
  restrictionId: string,
  query: TransactionQuery,
): Promise<void> {
  await query(sql`/* removeCopyrightStaydownEntry */
    DELETE FROM copyright_staydown_entries WHERE copyright_restriction_id = ${restrictionId}
  `)
}
