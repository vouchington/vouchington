import { read } from '@data-stores/psql'
import { buildPageInfo, decodeScopedUuidCursor } from '@modules/pagination'
import { clampLimit } from '@services/pagination'
import sql from 'sql-template-strings'
import type { OfficialReferralLink } from './types.mts'
import { officialReferralLinkColumns } from './columns.mts'

export async function getOfficialReferralLink(
  linkId: string,
): Promise<OfficialReferralLink | null> {
  const { rows } = await read<OfficialReferralLink>(
    sql`/* getOfficialReferralLink */
    SELECT `
      .append(officialReferralLinkColumns('l'))
      .append(
        sql`, u.url
    FROM user_referral_program_links l
    JOIN urls u ON u.id = l.url_id
    JOIN users usr ON usr.id = l.user_id
    WHERE l.id = ${linkId}
      AND l.deleted_at IS NULL
      AND usr.username = 'voucha'
  `,
      ),
  )
  return rows[0] ?? null
}

export async function getOfficialReferralLinks(
  referralProgramId: string,
  page: { limit: number; after?: string },
) {
  const limit = clampLimit(page.limit, 50)
  const scope = `official-links:${referralProgramId}`
  const after = page.after
    ? decodeScopedUuidCursor(page.after, scope, 'Invalid official link cursor').id
    : undefined
  const statement = sql`/* getOfficialReferralLinks */
    SELECT `
    .append(officialReferralLinkColumns('l'))
    .append(
      sql`, u.url
    FROM user_referral_program_links l
    JOIN urls u ON u.id = l.url_id
    JOIN users usr ON usr.id = l.user_id
    WHERE l.referral_program_topic_id = ${referralProgramId}
      AND l.deleted_at IS NULL
      AND l.activated_at IS NOT NULL
      AND l.deactivated_at IS NULL
      AND usr.username = 'voucha'
  `,
    )
  if (after) statement.append(sql` AND l.id < ${after}::uuid`)
  statement.append(sql` ORDER BY l.id DESC LIMIT ${limit + 1}`)
  const { rows } = await read<OfficialReferralLink>(statement)
  const links = rows.slice(0, limit)
  return {
    official_referral_links: links,
    page_info: buildPageInfo(links, {
      hasNextPage: rows.length > limit,
      getCursor: link => ({ id: link.id, scope }),
    }),
  }
}
