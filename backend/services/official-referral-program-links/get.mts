import { read } from '@data-stores/psql'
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
): Promise<OfficialReferralLink[]> {
  // no-mistakes-disable-next-line postgres-bounded-statements -- Only staff create official links, but nothing caps them per program yet (#10166).
  const { rows } = await read<OfficialReferralLink>(
    sql`/* getOfficialReferralLinks */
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
    ORDER BY l.id DESC
  `,
      ),
  )
  return rows
}
