import { write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { containsReferralLinks } from './contains-referral-links.mts'

/**
 * Throws 422 if any of the given URL IDs resolve to a URL that matches an
 * active referral-program rule. Used by `upsertEntityRelation` to keep
 * referral URLs out of related-link surfaces (post → related → url,
 * topic → related → url, etc.).
 *
 * Referral-program rules are streamed from PostgreSQL via
 * `containsReferralLinks` (cursor-based, batchSize 500) so the full rule set
 * is never loaded into memory.
 */
export async function assertUrlsAreNotReferralLinks(
  urlIds: string[],
  options?: QueryOptions,
): Promise<void> {
  if (urlIds.length === 0) return

  // Stay on the writer because this runs in relation write paths and must observe
  // newly created URLs before accepting a related-link write.
  const { rows } = await write<{ url: string }>(
    sql`/* assertUrlsAreNotReferralLinks */
    SELECT url
    FROM urls
    WHERE id = ANY(${urlIds}::uuid[])
  `,
    undefined,
    options,
  )

  if (rows.length === 0) return

  const { has_referral_links } = await containsReferralLinks(
    rows.map(r => r.url),
    { ...options, readOnly: false },
  )

  assert(!has_referral_links, 422, 'URL is a referral link and cannot be added as a related link')
}
